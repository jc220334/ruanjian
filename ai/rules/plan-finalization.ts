import {
  FinalizePlanInputSchema,
  FinalizePlanResultSchema,
  TripPlanSchema,
  type ApiErrorCode,
  type ConflictItem,
  type CostItem,
  type DataConfidence,
  type DraftPlan,
  type FinalizePlanInput,
  type FinalizePlanResult,
  type FinalPlanPublishConfirmationSummary,
  type Member,
  type SharedSegment,
  type TaskItem,
  type TravelBranch,
  type TripPlan,
  type TripStatus,
} from "../schemas";
import { isConflictResolved } from "./consensus";
import { computeCostLedger } from "./cost-ledger";
import {
  formatDataProvenanceDisplay,
  validateDataProvenance,
} from "./data-provenance";
import { parseZonedTimestamp } from "./time";

export type CanFinalizePlanResult =
  | {
      allowed: true;
      publishable: boolean;
      unresolvedBlockingConflicts: ConflictItem[];
      unresolvedWarningConflicts: ConflictItem[];
      blockingReasons: string[];
    }
  | {
      allowed: false;
      code: ApiErrorCode;
      message: string;
      errors: string[];
      expiredQuoteIds: string[];
      retryable: boolean;
    };

/**
 * Evaluates whether a candidate DraftPlan may be converted into a FinalPlan preview (A2-03):
 * - Blocks `completed` trips, `hardConstraintStatus === "failed"`, invalid date/members,
 *   and expired/invalid live-or-cached quotes (`QUOTE_EXPIRED` / `FINALIZATION_FAILED`).
 * - Allows preview generation (`allowed: true, publishable: false`) when only unresolved
 *   blocking conflicts exist so C2-05 can display the itinerary & jump-back CTA while strictly
 *   preventing publishing until affected members confirm.
 */
export function canFinalizeCandidatePlan(params: {
  candidatePlan: DraftPlan;
  members: Member[];
  startAt: string;
  endAt: string;
  conflicts: ConflictItem[];
  quoteReferences?: FinalizePlanInput["quoteReferences"];
  tripStatus?: TripStatus;
  nowIso?: string;
}): CanFinalizePlanResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止再基于候选方案生成最终行程",
      errors: ["TRIP_COMPLETED_LOCKED"],
      expiredQuoteIds: [],
      retryable: false,
    };
  }

  if (params.members.length === 0) {
    return {
      allowed: false,
      code: "INVALID_REQUEST",
      message: "旅行至少需要 1 名真实成员才能生成最终行程",
      errors: ["members 不能为空"],
      expiredQuoteIds: [],
      retryable: false,
    };
  }

  const startMs = parseZonedTimestamp(params.startAt).epochMs;
  const endMs = parseZonedTimestamp(params.endAt).epochMs;
  if (endMs <= startMs) {
    return {
      allowed: false,
      code: "INVALID_DATE_RANGE",
      message: "旅行结束时间必须晚于出发时间",
      errors: ["endAt 必须晚于 startAt"],
      expiredQuoteIds: [],
      retryable: false,
    };
  }

  if (params.candidatePlan.hardConstraintStatus === "failed") {
    return {
      allowed: false,
      code: "UNRESOLVED_HARD_CONSTRAINT",
      message: "该候选方案违反已确认硬约束（failed），禁止生成最终行程",
      errors: ["candidatePlan.hardConstraintStatus === 'failed'"],
      expiredQuoteIds: [],
      retryable: false,
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const expiredQuoteIds: string[] = [];
  const provenanceErrors: string[] = [];

  for (const ref of params.quoteReferences ?? []) {
    const check = validateDataProvenance(ref.provenance, { nowIso });
    if (check.expired) {
      expiredQuoteIds.push(ref.quoteId);
    } else if (!check.valid) {
      provenanceErrors.push(`${ref.quoteId}: ${check.errors.join("; ")}`);
    }
  }

  if (expiredQuoteIds.length > 0) {
    return {
      allowed: false,
      code: "QUOTE_EXPIRED",
      message: `报价 [${expiredQuoteIds.join(", ")}] 已过期，请刷新实时/官方核价后再生成最终行程`,
      errors: expiredQuoteIds.map((id) => `报价 ${id} 已过期`),
      expiredQuoteIds,
      retryable: true,
    };
  }

  if (provenanceErrors.length > 0) {
    return {
      allowed: false,
      code: "FINALIZATION_FAILED",
      message: "候选方案引用的数据来源可信度校验失败，无法生成最终行程",
      errors: provenanceErrors,
      expiredQuoteIds: [],
      retryable: true,
    };
  }

  const unresolvedBlockingConflicts = params.conflicts.filter(
    (c) => c.severity === "blocking" && !isConflictResolved(c),
  );
  const unresolvedWarningConflicts = params.conflicts.filter(
    (c) => c.severity === "warning" && !isConflictResolved(c),
  );

  const blockingReasons = unresolvedBlockingConflicts.map(
    (c) => `阻塞冲突未解决：${c.title}`,
  );
  if (
    params.candidatePlan.hardConstraintStatus === "needs_confirmation" &&
    unresolvedBlockingConflicts.length === 0 &&
    !params.conflicts.some(
      (c) => c.severity === "blocking" && isConflictResolved(c),
    )
  ) {
    blockingReasons.push("候选方案仍处于待成员确认状态（needs_confirmation）");
  }

  return {
    allowed: true,
    publishable: blockingReasons.length === 0,
    unresolvedBlockingConflicts,
    unresolvedWarningConflicts,
    blockingReasons,
  };
}

export type MinimumFieldsValidationResult = {
  valid: boolean;
  errors: string[];
};

/**
 * Verifies all mandatory minimum fields required on an executable FinalTripPlan (A2-03):
 * sharedSegments >= 1, valid branches, costItems >= 1 with real trip members only,
 * risks >= 1, tasks >= 1 with valid owners, and exact-cent team/member sum conservation.
 */
export function validateFinalPlanMinimumFields(
  plan: TripPlan,
  members: Member[],
): MinimumFieldsValidationResult {
  const errors: string[] = [];
  const memberIds = new Set(members.map((m) => m.id));

  const schemaCheck = TripPlanSchema.safeParse(plan);
  if (!schemaCheck.success) {
    for (const issue of schemaCheck.error.issues) {
      errors.push(`${issue.path.join(".") || "plan"}: ${issue.message}`);
    }
  }

  if (plan.sharedSegments.length === 0) {
    errors.push("最终行程至少需要 1 个共同行程段（sharedSegments）");
  }
  for (const seg of plan.sharedSegments) {
    for (const pid of seg.participantIds) {
      if (!memberIds.has(pid)) {
        errors.push(`共同行程段 ${seg.id} 引用了非当前旅行成员 ${pid}`);
      }
    }
  }

  for (const branch of plan.branches) {
    for (const pid of branch.participantIds) {
      if (!memberIds.has(pid)) {
        errors.push(`个人分支 ${branch.id} 引用了非当前旅行成员 ${pid}`);
      }
    }
  }

  if (plan.costItems.length === 0) {
    errors.push("最终行程至少需要 1 条可追溯费用条目（costItems）");
  }
  for (const cost of plan.costItems) {
    for (const pid of cost.participantIds) {
      if (!memberIds.has(pid)) {
        errors.push(`费用条目 ${cost.id} 引用了非当前旅行成员 ${pid}`);
      }
    }
    if (cost.provenance) {
      const provCheck = validateDataProvenance(cost.provenance);
      if (!provCheck.valid) {
        errors.push(
          `费用条目 ${cost.id} 来源校验失败: ${provCheck.errors.join("; ")}`,
        );
      }
    }
  }

  if (plan.risks.length === 0) {
    errors.push("最终行程至少需要 1 条风险提示（risks）");
  }

  if (plan.tasks.length === 0) {
    errors.push("最终行程至少需要 1 条待办确认任务（tasks）");
  }
  for (const task of plan.tasks) {
    if (!memberIds.has(task.ownerMemberId)) {
      errors.push(`待办任务 ${task.id} 的负责人 ${task.ownerMemberId} 不属于当前旅行`);
    }
  }

  const memberSum = plan.totals.memberTotals.reduce(
    (sum, item) => sum + item.costCents,
    0,
  );
  if (memberSum !== plan.totals.teamTotalCents) {
    errors.push(
      `团队总费用 (${plan.totals.teamTotalCents}) 与个人费用之和 (${memberSum}) 不相等`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function buildDefaultSharedSegments(input: FinalizePlanInput): SharedSegment[] {
  const memberIds = input.members.map((m) => m.id);
  const startMs = parseZonedTimestamp(input.startAt).epochMs;
  const endMs = parseZonedTimestamp(input.endAt).epochMs;
  const midIso = new Date(
    Math.floor((startMs + endMs) / 2),
  ).toISOString();

  return [
    {
      id: `seg-${input.candidatePlan.id}-outbound`,
      startAt: input.startAt,
      endAt: midIso,
      title: `${input.candidatePlan.destination} · 集合与主要行程`,
      location: input.candidatePlan.destination,
      participantIds: memberIds,
      status: "planned",
    },
    {
      id: `seg-${input.candidatePlan.id}-return`,
      startAt: midIso,
      endAt: input.endAt,
      title: `${input.candidatePlan.destination} · 行程收尾与返程`,
      location: input.candidatePlan.destination,
      participantIds: memberIds,
      status: "planned",
    },
  ];
}

function defaultSourceKindForConfidence(
  confidence: DataConfidence,
):
  | "mock_adapter"
  | "heuristic_estimate"
  | "provider_cache"
  | "verified_live_api"
  | "user_confirmed_screenshot"
  | "baidu_reference" {
  switch (confidence) {
    case "mock":
      return "mock_adapter";
    case "cached":
      return "provider_cache";
    case "live":
      return "verified_live_api";
    case "user_confirmed_screenshot":
      return "user_confirmed_screenshot";
    case "baidu_reference":
      return "baidu_reference";
    case "estimated":
      return "heuristic_estimate";
  }
}

function buildDefaultCostItems(
  input: FinalizePlanInput,
  nowIso: string,
): CostItem[] {
  const memberIds = input.members.map((m) => m.id);
  const confidence = input.candidatePlan.dataConfidence;
  const sourceKind = defaultSourceKindForConfidence(confidence);
  const isMock = confidence === "mock";

  // Preserve member-specific estimates if provided for real members, otherwise split candidate total cleanly
  const memberCostMap = new Map(
    (input.candidatePlan.memberCosts ?? [])
      .filter((mc) => memberIds.includes(mc.memberId))
      .map((mc) => [mc.memberId, mc.estimatedCostCents]),
  );

  if (memberCostMap.size === memberIds.length && memberIds.length > 0) {
    const memberCostsArray = memberIds.map((id) => memberCostMap.get(id)!);
    const minShare = Math.min(...memberCostsArray);
    const sharedTotal = minShare * memberIds.length;
    const items: CostItem[] = [];

    if (sharedTotal > 0 || memberCostsArray.every((v) => v === 0)) {
      items.push({
        id: `cost-${input.candidatePlan.id}-shared`,
        title: `${input.candidatePlan.title} · 共同基础行程费用（${isMock ? "演示估算" : "参考估算"}）`,
        amountCents: sharedTotal,
        scope: "shared",
        participantIds: memberIds,
        source: confidence,
        quotedAt: nowIso,
        provenance: {
          sourceKind,
          provider: isMock ? "mock-plan-estimator" : "ai-plan-estimator",
          confidence,
          observedAt: nowIso,
          requiresUserRecheck: sourceKind !== "verified_live_api",
          recheckReason: isMock
            ? "当前为演示估算（Mock），发布或预订前请在官方渠道核对真实价格。"
            : "来自候选方案估算拆分，发布前请与成员及官方页面核对价格。",
          isRealTimeInventory: false,
        },
      });
    }

    for (const memberId of memberIds) {
      const diff = memberCostMap.get(memberId)! - minShare;
      if (diff > 0) {
        items.push({
          id: `cost-${input.candidatePlan.id}-branch-${memberId}`,
          title: `${input.candidatePlan.title} · 个人差异/分支费用`,
          amountCents: diff,
          scope: "branch",
          participantIds: [memberId],
          source: confidence,
          quotedAt: nowIso,
          provenance: {
            sourceKind,
            provider: isMock ? "mock-plan-estimator" : "ai-plan-estimator",
            confidence,
            observedAt: nowIso,
            requiresUserRecheck: sourceKind !== "verified_live_api",
            recheckReason: "个人分支差价估算，请以实际车次或房型选择为准。",
            isRealTimeInventory: false,
          },
        });
      }
    }

    if (items.length > 0) {
      return items;
    }
  }

  return [
    {
      id: `cost-${input.candidatePlan.id}-shared`,
      title: `${input.candidatePlan.title} · 团队预计总费用（${isMock ? "演示数据" : "待核价"}）`,
      amountCents: input.candidatePlan.estimatedTotalCostCents,
      scope: "shared",
      participantIds: memberIds,
      source: confidence,
      quotedAt: nowIso,
      provenance: {
        sourceKind,
        provider: isMock ? "mock-plan-estimator" : "ai-plan-estimator",
        confidence,
        observedAt: nowIso,
        requiresUserRecheck: sourceKind !== "verified_live_api",
        recheckReason: isMock
          ? "演示数据（Mock），切勿作为真实下单依据。"
          : "AI 估算总价，发布前请通过官方渠道核对实价。",
        isRealTimeInventory: false,
      },
    },
  ];
}

function buildDefaultRisks(input: FinalizePlanInput): TripPlan["risks"] {
  if (input.candidatePlan.risks.length > 0) {
    return input.candidatePlan.risks.map((riskText, idx) => ({
      id: `risk-${input.candidatePlan.id}-${idx + 1}`,
      severity:
        input.candidatePlan.hardConstraintStatus === "needs_confirmation"
          ? "high"
          : "medium",
      title: riskText.slice(0, 28),
      description: riskText,
    }));
  }
  return [
    {
      id: `risk-${input.candidatePlan.id}-recheck`,
      severity: "medium",
      title: "外部价格与天气需出发前复核",
      description:
        "车次余票、酒店房态与周末气象预报可能变化，确认预订前请前往官方页面核对。",
    },
  ];
}

function buildDefaultTasks(
  input: FinalizePlanInput,
  branches: TravelBranch[],
): TaskItem[] {
  const organizer =
    input.members.find((m) => m.role === "organizer") ?? input.members[0];
  const tasks: TaskItem[] = [
    {
      id: `task-${input.candidatePlan.id}-verify-quotes`,
      title: "核对交通与住宿官方价格及预订链接后确认发布",
      ownerMemberId: organizer.id,
      dueAt: input.startAt,
      status: "todo",
    },
  ];

  for (const branch of branches) {
    for (const memberId of branch.participantIds) {
      tasks.push({
        id: `task-${input.candidatePlan.id}-branch-${branch.id}-${memberId}`,
        title: `确认个人分支：${branch.title}`,
        ownerMemberId: memberId,
        dueAt: branch.startAt,
        status: "todo",
      });
    }
  }

  return tasks;
}

/**
 * Converts a candidate DraftPlan into a validated executable FinalTripPlan (`autoPublished: false`)
 * with exact-cent ledger conservation, per-member budget check, and pre-publish confirmation summary.
 */
export function finalizeCandidatePlan(
  rawInput: FinalizePlanInput,
): FinalizePlanResult {
  const parsedInput = FinalizePlanInputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const errors = parsedInput.error.issues.map(
      (issue) => `${issue.path.join(".") || "input"}: ${issue.message}`,
    );
    return FinalizePlanResultSchema.parse({
      ok: false,
      code: "INVALID_REQUEST",
      message: errors[0] ?? "最终行程生成参数不合法",
      errors,
      expiredQuoteIds: [],
      retryable: false,
    });
  }

  const input = parsedInput.data;
  const nowIso = input.nowIso ?? new Date().toISOString();
  const gate = canFinalizeCandidatePlan({
    candidatePlan: input.candidatePlan,
    members: input.members,
    startAt: input.startAt,
    endAt: input.endAt,
    conflicts: input.conflicts,
    quoteReferences: input.quoteReferences,
    tripStatus: input.tripStatus,
    nowIso,
  });

  if (!gate.allowed) {
    return FinalizePlanResultSchema.parse({
      ok: false,
      code: gate.code,
      message: gate.message,
      errors: gate.errors,
      expiredQuoteIds: gate.expiredQuoteIds,
      retryable: gate.retryable,
    });
  }

  const sharedSegments =
    input.sharedSegments && input.sharedSegments.length > 0
      ? input.sharedSegments
      : buildDefaultSharedSegments(input);
  const branches = input.branches ?? [];

  const baseCostItems: CostItem[] =
    input.quoteReferences && input.quoteReferences.length > 0
      ? input.quoteReferences.map((ref) => ({
          id: `cost-${ref.quoteId}`,
          title: ref.title,
          amountCents: ref.amountCents,
          scope: ref.scope,
          participantIds: ref.participantIds,
          ...(ref.payerId ? { payerId: ref.payerId } : {}),
          source: ref.provenance.confidence,
          quotedAt: ref.provenance.observedAt,
          provenance: ref.provenance,
          ...(ref.provenance.deepLinkUrl
            ? { bookingUrl: ref.provenance.deepLinkUrl }
            : {}),
        }))
      : buildDefaultCostItems(input, nowIso);
  const costItems: CostItem[] = [
    ...baseCostItems,
    ...(input.additionalCostItems ?? []),
  ];

  let ledger;
  try {
    ledger = computeCostLedger({
      members: input.members,
      costItems,
      teamBudgetMaxCents: input.teamBudgetMaxCents,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "最终行程费用归属校验失败";
    return FinalizePlanResultSchema.parse({
      ok: false,
      code: "FINALIZATION_FAILED",
      message,
      errors: [message],
      expiredQuoteIds: [],
      retryable: false,
    });
  }

  const risks =
    input.risks && input.risks.length > 0
      ? input.risks
      : buildDefaultRisks(input);
  const tasks =
    input.tasks && input.tasks.length > 0
      ? input.tasks
      : buildDefaultTasks(input, branches);

  const nextVersion = input.currentVersion + 1;
  const finalPlan: TripPlan = {
    tripId: input.tripId,
    planId: input.candidatePlan.id,
    title: input.candidatePlan.title,
    status: input.tripStatus === "draft" ? "planning" : input.tripStatus,
    version: nextVersion,
    isDemo: input.isDemo,
    dataConfidence: input.candidatePlan.dataConfidence,
    sharedSegments,
    branches,
    costItems,
    totals: ledger.totals,
    risks,
    tasks,
  };

  const minCheck = validateFinalPlanMinimumFields(finalPlan, input.members);
  if (!minCheck.valid) {
    return FinalizePlanResultSchema.parse({
      ok: false,
      code: "FINALIZATION_FAILED",
      message: minCheck.errors[0] ?? "最终行程未满足最低字段要求",
      errors: minCheck.errors,
      expiredQuoteIds: [],
      retryable: false,
    });
  }

  const blockingReasons = [...gate.blockingReasons];
  if (ledger.overBudgetMemberIds.length > 0) {
    blockingReasons.push(
      `存在超出个人预算上限的成员 (${ledger.overBudgetMemberIds.join(", ")})`,
    );
  }
  if (!ledger.withinTeamBudget) {
    blockingReasons.push("团队总费用超出团队预算上限");
  }

  const itemsRequiringOfficialRecheck = costItems
    .filter(
      (item) =>
        item.provenance?.requiresUserRecheck || item.source !== "live",
    )
    .map((item) => {
      const display = item.provenance
        ? formatDataProvenanceDisplay(item.provenance, nowIso)
        : null;
      return {
        costItemId: item.id,
        title: item.title,
        sourceKind: item.provenance?.sourceKind ?? item.source,
        recheckReason:
          display?.recheckBanner ??
          "非实时官方直连报价，发布或预订前请自行核对最新价格。",
        ...(item.bookingUrl || item.provenance?.deepLinkUrl
          ? { deepLinkUrl: item.bookingUrl ?? item.provenance?.deepLinkUrl }
          : {}),
      };
    });

  const viewerTotal = input.viewerMemberId
    ? (ledger.totals.memberTotals.find(
        (item) => item.memberId === input.viewerMemberId,
      )?.costCents ?? null)
    : null;

  const confirmationSummary: FinalPlanPublishConfirmationSummary = {
    tripId: input.tripId,
    planId: finalPlan.planId,
    planTitle: finalPlan.title,
    destination: input.candidatePlan.destination,
    startAt: input.startAt,
    endAt: input.endAt,
    nextVersion,
    teamTotalCents: ledger.totals.teamTotalCents,
    viewerMemberCostCents: viewerTotal,
    overBudgetMemberIds: ledger.overBudgetMemberIds,
    unresolvedBlockingConflictIds: gate.unresolvedBlockingConflicts.map(
      (c) => c.id,
    ),
    unresolvedWarningConflictIds: gate.unresolvedWarningConflicts.map(
      (c) => c.id,
    ),
    confirmedBranchesSummary: branches.map(
      (b) => `${b.title} (${b.participantIds.join(",")})`,
    ),
    itemsRequiringOfficialRecheck,
    publishable: blockingReasons.length === 0,
    blockingReasons,
    ledgerSyncOnPublish: true,
    noAutoChargeNotice:
      "发布仅锁定当前方案版本并将费用明细同步至账本，不会自动购票、派车或扣款。",
  };

  return FinalizePlanResultSchema.parse({
    ok: true,
    finalPlan,
    publishable: confirmationSummary.publishable,
    blockingConflictIds: confirmationSummary.unresolvedBlockingConflictIds,
    confirmationSummary,
    autoPublished: false,
  });
}

export function canPublishFinalizedPlan(params: {
  actorMember: Pick<Member, "id" | "role">;
  userConfirmed: boolean;
  tripStatus: TripStatus;
  confirmationSummary: FinalPlanPublishConfirmationSummary;
  conflicts: ConflictItem[];
}):
  | { allowed: true }
  | { allowed: false; code: ApiErrorCode; message: string } {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止再次发布新版本",
    };
  }
  if (!params.userConfirmed) {
    return {
      allowed: false,
      code: "USER_CONFIRMATION_REQUIRED",
      message: "发布最终行程前必须经过发起人明确二次确认",
    };
  }
  if (params.actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "只有发起人（organizer）有权发布最终行程版本",
    };
  }

  const unresolvedBlocking = params.conflicts.filter(
    (c) => c.severity === "blocking" && !isConflictResolved(c),
  );
  if (
    unresolvedBlocking.length > 0 ||
    params.confirmationSummary.unresolvedBlockingConflictIds.length > 0
  ) {
    return {
      allowed: false,
      code: "UNRESOLVED_BLOCKING_CONFLICT",
      message: "存在未解决的阻塞冲突，请先返回共识板由受影响成员确认后再发布",
    };
  }

  if (params.confirmationSummary.overBudgetMemberIds.length > 0) {
    return {
      allowed: false,
      code: "INVALID_BUDGET",
      message: `存在超出个人预算上限的成员 (${params.confirmationSummary.overBudgetMemberIds.join(", ")})，需先调整分支或预算`,
    };
  }

  if (!params.confirmationSummary.publishable) {
    return {
      allowed: false,
      code: "PLAN_NOT_SELECTABLE",
      message:
        params.confirmationSummary.blockingReasons[0] ??
        "当前最终行程尚不满足发布条件",
    };
  }

  return { allowed: true };
}
