import { createHash } from "node:crypto";

import type {
  ApiErrorCode,
  BudgetRiskStatus,
  ConflictItem,
  DraftPlan,
  HardConstraintStatus,
  Member,
  PlanVersionStore,
  TripPlan,
  TripStatus,
} from "../schemas";
import {
  HardConstraintEvaluationReportSchema,
  type HardConstraintCheckResult,
  type HardConstraintConfirmationRecord,
  type HardConstraintEvaluationReport,
  type HardConstraintViewerItem,
  type MinimalHardConstraint,
  type MinimalHardConstraintCategory,
} from "../schemas/minimal-hard-constraints";
import type { UserTransportEvidence } from "../schemas/transport-evidence";
import {
  createPublishedPlanStore,
  publishRevisedPlanVersion,
} from "./plan-versions";
import { evaluateHomeArrivalConstraint, parseZonedTimestamp } from "./time";
import {
  buildReferenceCostItemsFromSelectedTransport,
  buildTransportBranchesFromSelectedEvidence,
} from "./transport-evidence";

export const MINIMAL_HARD_CONSTRAINT_PLACEHOLDER =
  "例如：往返时间安排、住宿环境要求、交通方式选择、景点类型选择" as const;

export const MINIMAL_HARD_CONSTRAINT_CATEGORY_META: Record<
  MinimalHardConstraintCategory,
  {
    label: string;
    autoDeterminable: boolean;
    description: string;
  }
> = {
  round_trip_schedule: {
    label: "往返时间安排",
    autoDeterminable: true,
    description: "依据已挂载车次/航班起降时刻与到家缓冲时间自动计算是否满足",
  },
  accommodation_environment: {
    label: "住宿环境要求",
    autoDeterminable: false,
    description: "无法完全自动判断，至少标记为 needs_confirmation，须由提出成员本人确认",
  },
  transport_mode: {
    label: "交通方式选择",
    autoDeterminable: true,
    description: "依据已挂载远距离交通方式（高铁/动车/飞机）自动校验",
  },
  attraction_type: {
    label: "景点类型选择",
    autoDeterminable: false,
    description: "无法完全自动判断，至少标记为 needs_confirmation，须由提出成员本人确认",
  },
};

export const PUBLISH_STATUS_COPY = {
  publishable: "可以发布",
  blocked: "不能发布：存在未解决硬约束",
} as const;

/**
 * Computes a deterministic snapshot digest over mounted draft segments, accommodation/attraction
 * summaries, and plan version so any draft mutation automatically invalidates stale confirmations.
 */
export function computeDraftSnapshotHash(params: {
  planId: string;
  baseVersion: number;
  selectedTransportEvidences: UserTransportEvidence[];
  accommodationSummary?: string;
  attractionSummary?: string;
}): string {
  const canonical = {
    planId: params.planId,
    baseVersion: params.baseVersion,
    transports: params.selectedTransportEvidences
      .filter((e) => e.selectionStatus === "organizer_selected")
      .map((e) => ({
        id: e.id,
        direction: e.direction,
        scope: e.scope,
        applicableMemberIds: [...e.applicableMemberIds].sort(),
        category: e.category,
        serviceNumber: e.serviceNumber,
        departAt: e.departAt,
        arriveAt: e.arriveAt,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    accommodationSummary: params.accommodationSummary ?? "",
    attractionSummary: params.attractionSummary ?? "",
  };
  return createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex")
    .slice(0, 24);
}

function summarizeParticipatingTransports(
  evidences: UserTransportEvidence[],
): string {
  if (evidences.length === 0) {
    return "尚未挂载适用的远距离交通方案";
  }
  return evidences
    .map(
      (e) =>
        `${e.direction === "outbound" ? "去程" : e.direction === "return" ? "返程" : "中转"} ${e.serviceNumber} (${e.category}, ${e.departAt} -> ${e.arriveAt})`,
    )
    .join("；");
}

function evaluateSingleConstraintBase(params: {
  constraint: MinimalHardConstraint;
  participatingTransports: UserTransportEvidence[];
  accommodationSummary?: string;
  attractionSummary?: string;
}): {
  status: HardConstraintStatus;
  autoEvaluated: boolean;
  reason: string;
  currentPlanSummary: string;
} {
  const { constraint, participatingTransports } = params;

  if (constraint.hardness === "unknown") {
    return {
      status: "needs_confirmation",
      autoEvaluated: false,
      reason: "该要求目前标记为待确认（unknown），需由提出成员本人补充或确认。",
      currentPlanSummary:
        constraint.category === "accommodation_environment"
          ? (params.accommodationSummary ?? "待核对住宿环境安排")
          : constraint.category === "attraction_type"
            ? (params.attractionSummary ?? "待核对景点类型安排")
            : summarizeParticipatingTransports(participatingTransports),
    };
  }

  if (constraint.category === "round_trip_schedule") {
    const planSummary = summarizeParticipatingTransports(participatingTransports);
    const rule = constraint.scheduleRule;
    if (!rule || participatingTransports.length === 0) {
      return {
        status: "needs_confirmation",
        autoEvaluated: false,
        reason:
          participatingTransports.length === 0
            ? "尚未挂载适用的往返交通方案，暂无法自动计算时间约束。"
            : "缺少结构化时间规则字段，需由提出成员本人核对往返时刻。",
        currentPlanSummary: planSummary,
      };
    }

    const outboundSegs = participatingTransports.filter(
      (e) => e.direction === "outbound",
    );
    const returnSegs = participatingTransports.filter(
      (e) => e.direction === "return",
    );

    const violations: string[] = [];
    let evaluatedAtLeastOne = false;

    if (rule.earliestOutboundDepartAt && outboundSegs.length > 0) {
      evaluatedAtLeastOne = true;
      const minDepMs = parseZonedTimestamp(rule.earliestOutboundDepartAt).epochMs;
      for (const seg of outboundSegs) {
        if (parseZonedTimestamp(seg.departAt).epochMs < minDepMs) {
          violations.push(
            `去程 ${seg.serviceNumber} 出发时间 ${seg.departAt} 早于允许的最早出发时间 ${rule.earliestOutboundDepartAt}`,
          );
        }
      }
    }

    if (rule.latestOutboundArriveAt && outboundSegs.length > 0) {
      evaluatedAtLeastOne = true;
      const maxArrMs = parseZonedTimestamp(rule.latestOutboundArriveAt).epochMs;
      for (const seg of outboundSegs) {
        if (parseZonedTimestamp(seg.arriveAt).epochMs > maxArrMs) {
          violations.push(
            `去程 ${seg.serviceNumber} 到达时间 ${seg.arriveAt} 晚于最晚到达要求 ${rule.latestOutboundArriveAt}`,
          );
        }
      }
    }

    if (rule.earliestReturnDepartAt && returnSegs.length > 0) {
      evaluatedAtLeastOne = true;
      const minRetMs = parseZonedTimestamp(rule.earliestReturnDepartAt).epochMs;
      for (const seg of returnSegs) {
        if (parseZonedTimestamp(seg.departAt).epochMs < minRetMs) {
          violations.push(
            `返程 ${seg.serviceNumber} 出发时间 ${seg.departAt} 早于允许的最早返程时间 ${rule.earliestReturnDepartAt}`,
          );
        }
      }
    }

    if (rule.latestReturnArriveAt && returnSegs.length > 0) {
      evaluatedAtLeastOne = true;
      const maxRetArrMs = parseZonedTimestamp(rule.latestReturnArriveAt).epochMs;
      for (const seg of returnSegs) {
        if (parseZonedTimestamp(seg.arriveAt).epochMs > maxRetArrMs) {
          violations.push(
            `返程 ${seg.serviceNumber} 到站时间 ${seg.arriveAt} 晚于截止要求 ${rule.latestReturnArriveAt}`,
          );
        }
      }
    }

    if (rule.latestHomeArriveAt && returnSegs.length > 0) {
      evaluatedAtLeastOne = true;
      for (const seg of returnSegs) {
        const homeEval = evaluateHomeArrivalConstraint({
          stationArriveAt: seg.arriveAt,
          transferAndHomeMinutes: rule.transferAndHomeMinutes ?? 25,
          homeDeadlineAt: rule.latestHomeArriveAt,
        });
        if (!homeEval.met) {
          violations.push(
            `返程 ${seg.serviceNumber} 到站后预计 ${homeEval.estimatedHomeArrivalAt} 到家，超出硬约束截止时间 ${homeEval.deadlineAt}（超时 ${Math.abs(homeEval.marginMinutes)} 分钟）`,
          );
        }
      }
    }

    if (!evaluatedAtLeastOne) {
      return {
        status: "needs_confirmation",
        autoEvaluated: false,
        reason: "当前草稿缺少对应去程或返程交通段，暂无法自动判定往返时间约束。",
        currentPlanSummary: planSummary,
      };
    }

    if (violations.length > 0) {
      return {
        status: "failed",
        autoEvaluated: true,
        reason: violations.join("；"),
        currentPlanSummary: planSummary,
      };
    }

    return {
      status: "passed",
      autoEvaluated: true,
      reason: "成员实际参与的共同交通及个人分支往返时间均满足约束。",
      currentPlanSummary: planSummary,
    };
  }

  if (constraint.category === "transport_mode") {
    const planSummary = summarizeParticipatingTransports(participatingTransports);
    const rule = constraint.transportModeRule;
    if (!rule || participatingTransports.length === 0) {
      return {
        status: "needs_confirmation",
        autoEvaluated: false,
        reason:
          participatingTransports.length === 0
            ? "尚未挂载适用的交通方案，暂无法自动判定交通方式约束。"
            : "缺少结构化交通方式规则，需由成员本人确认。",
        currentPlanSummary: planSummary,
      };
    }

    const badModes: string[] = [];
    for (const seg of participatingTransports) {
      if (
        rule.allowedModes &&
        rule.allowedModes.length > 0 &&
        !rule.allowedModes.includes(seg.category)
      ) {
        badModes.push(
          `${seg.serviceNumber} 为 ${seg.category}，不在允许方式 [${rule.allowedModes.join(", ")}] 内`,
        );
      }
      if (
        rule.disallowedModes &&
        rule.disallowedModes.includes(seg.category)
      ) {
        badModes.push(
          `${seg.serviceNumber} 为禁用交通方式 ${seg.category}`,
        );
      }
    }

    if (badModes.length > 0) {
      return {
        status: "failed",
        autoEvaluated: true,
        reason: badModes.join("；"),
        currentPlanSummary: planSummary,
      };
    }

    return {
      status: "passed",
      autoEvaluated: true,
      reason: "成员参与的所有远距离交通方式均符合要求。",
      currentPlanSummary: planSummary,
    };
  }

  if (constraint.category === "accommodation_environment") {
    return {
      status: "needs_confirmation",
      autoEvaluated: false,
      reason:
        "住宿环境要求无法由系统完全自动判断，必须由提出该约束的成员本人确认满足后才可解锁。",
      currentPlanSummary:
        params.accommodationSummary ?? "待由提出成员核对住宿环境描述",
    };
  }

  // attraction_type
  return {
    status: "needs_confirmation",
    autoEvaluated: false,
    reason:
      "景点类型选择无法由系统完全自动判断，必须由提出该约束的成员本人确认满足后才可解锁。",
    currentPlanSummary:
      params.attractionSummary ?? "待由提出成员核对景点类型清单",
  };
}

/**
 * Evaluates the 4 minimal hard constraints (Task 3 Sec 4) against the current mounted draft.
 * - Split-branch members are evaluated ONLY against segments they participate in.
 * - Budget overruns are NEVER merged into hard-constraint publish blocking (returned as `budgetWarnings`).
 * - Any draft mutation (`draftSnapshotHash` change) invalidates prior confirmations automatically.
 */
export function evaluateMinimalHardConstraints(params: {
  tripId: string;
  planId: string;
  baseVersion: number;
  constraints: MinimalHardConstraint[];
  selectedTransportEvidences: UserTransportEvidence[];
  confirmations?: HardConstraintConfirmationRecord[];
  accommodationSummary?: string;
  attractionSummary?: string;
  memberBudgets?: Array<{ memberId: string; budgetStatus: BudgetRiskStatus }>;
  aiExplanationsByCheckId?: Record<string, string>;
}): HardConstraintEvaluationReport {
  const mountedTransports = params.selectedTransportEvidences.filter(
    (e) => e.selectionStatus === "organizer_selected",
  );
  const draftSnapshotHash = computeDraftSnapshotHash({
    planId: params.planId,
    baseVersion: params.baseVersion,
    selectedTransportEvidences: mountedTransports,
    accommodationSummary: params.accommodationSummary,
    attractionSummary: params.attractionSummary,
  });

  const confirmations = params.confirmations ?? [];
  const checks: HardConstraintCheckResult[] = [];
  const blockingCheckIds: string[] = [];

  for (const constraint of params.constraints) {
    const checkId = `hc-check-${constraint.id}`;
    const participatingTransports = mountedTransports.filter((ev) =>
      ev.applicableMemberIds.includes(constraint.memberId),
    );

    const baseEval = evaluateSingleConstraintBase({
      constraint,
      participatingTransports,
      accommodationSummary: params.accommodationSummary,
      attractionSummary: params.attractionSummary,
    });

    const isHardOrUnknown =
      constraint.hardness === "hard" || constraint.hardness === "unknown";

    let status: HardConstraintStatus = baseEval.status;
    let reason = baseEval.reason;
    let confirmationStatus: HardConstraintCheckResult["confirmationStatus"] =
      "none";

    const matchingConfirmations = confirmations.filter(
      (c) =>
        (c.checkId === checkId || c.constraintId === constraint.id) &&
        c.memberId === constraint.memberId &&
        c.actorType === "member",
    );
    const latestConfirmation =
      matchingConfirmations[matchingConfirmations.length - 1];

    if (latestConfirmation) {
      if (latestConfirmation.draftSnapshotHash !== draftSnapshotHash) {
        confirmationStatus = "invalidated_by_draft_change";
        if (baseEval.status === "needs_confirmation") {
          reason = `${baseEval.reason}（方案或交通草稿已变更，原确认记录已自动失效，请重新确认）`;
        }
      } else if (latestConfirmation.decision === "decline") {
        confirmationStatus = "declined";
        if (status === "passed") {
          status = "needs_confirmation";
        }
      } else if (latestConfirmation.decision === "accept") {
        const canUnlockFailed =
          baseEval.status !== "failed" ||
          latestConfirmation.waiverAccepted === true;
        if (canUnlockFailed) {
          status = "passed";
          confirmationStatus = "confirmed";
          reason =
            baseEval.status === "failed"
              ? `受影响成员已显式确认妥协或变更接受当前方案（确认时间：${latestConfirmation.confirmedAt}）。`
              : `提出成员已本人确认满足要求（确认时间：${latestConfirmation.confirmedAt}）。`;
        }
      }
    }

    const blocksPublish =
      isHardOrUnknown &&
      (status === "failed" || status === "needs_confirmation");

    if (blocksPublish) {
      blockingCheckIds.push(checkId);
    }

    const aiNote = params.aiExplanationsByCheckId?.[checkId];

    checks.push({
      checkId,
      constraintId: constraint.id,
      category: constraint.category,
      ownerMemberId: constraint.memberId,
      affectedMemberIds: [constraint.memberId],
      hardness: constraint.hardness,
      status,
      autoEvaluated: baseEval.autoEvaluated,
      blocksPublish,
      reason,
      currentPlanSummary: baseEval.currentPlanSummary,
      draftSnapshotHash,
      requiresMemberSelfConfirmation:
        isHardOrUnknown && status !== "passed",
      confirmationStatus,
      ...(aiNote ? { aiExplanation: aiNote } : {}),
    });
  }

  let overallStatus: HardConstraintStatus = "passed";
  if (
    checks.some(
      (c) =>
        (c.hardness === "hard" || c.hardness === "unknown") &&
        c.status === "failed",
    )
  ) {
    overallStatus = "failed";
  } else if (
    checks.some(
      (c) =>
        (c.hardness === "hard" || c.hardness === "unknown") &&
        c.status === "needs_confirmation",
    )
  ) {
    overallStatus = "needs_confirmation";
  }

  const publishable = blockingCheckIds.length === 0;
  const budgetWarnings = (params.memberBudgets ?? []).filter(
    (b) => b.budgetStatus === "at_risk" || b.budgetStatus === "over",
  );

  return HardConstraintEvaluationReportSchema.parse({
    tripId: params.tripId,
    planId: params.planId,
    baseVersion: params.baseVersion,
    draftSnapshotHash,
    overallStatus,
    publishable,
    publishLabel: publishable
      ? PUBLISH_STATUS_COPY.publishable
      : PUBLISH_STATUS_COPY.blocked,
    checks,
    blockingCheckIds,
    budgetWarnings,
  });
}

/**
 * Enforces member-only confirmation/unlock of `needs_confirmation` and `failed` hard constraints.
 * AI and trip organizers are strictly forbidden from confirming on another member's behalf.
 */
export function confirmMinimalHardConstraintCheck(params: {
  tripId: string;
  confirmationId: string;
  actorType: "member" | "ai";
  actorMember?: Pick<Member, "id" | "role">;
  check: HardConstraintCheckResult;
  decision: "accept" | "decline";
  comment?: string;
  waiverAccepted?: boolean;
  nowIso: string;
}):
  | { ok: true; confirmation: HardConstraintConfirmationRecord }
  | { ok: false; code: ApiErrorCode; message: string } {
  if (params.actorType === "ai") {
    return {
      ok: false,
      code: "AI_CONFIRMATION_FORBIDDEN",
      message: "AI 可以解释冲突，但不能代替成员确认或解除硬约束",
    };
  }

  if (!params.actorMember || params.actorMember.id !== params.check.ownerMemberId) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "仅提出或受影响的成员本人可以确认或解除该硬约束，创建人不得代确认",
    };
  }

  if (
    params.check.status === "failed" &&
    params.decision === "accept" &&
    !params.waiverAccepted
  ) {
    return {
      ok: false,
      code: "USER_CONFIRMATION_REQUIRED",
      message:
        "确定性冲突（failed）须调整方案或由受影响成员显式提交妥协确认（waiverAccepted=true）后才可解除",
    };
  }

  return {
    ok: true,
    confirmation: {
      id: params.confirmationId,
      tripId: params.tripId,
      checkId: params.check.checkId,
      constraintId: params.check.constraintId,
      memberId: params.actorMember.id,
      decision: params.decision,
      ...(params.comment ? { comment: params.comment } : {}),
      draftSnapshotHash: params.check.draftSnapshotHash,
      confirmedAt: params.nowIso,
      actorType: "member",
      ...(params.waiverAccepted !== undefined
        ? { waiverAccepted: params.waiverAccepted }
        : {}),
    },
  };
}

/**
 * Projects minimal hard constraint checks for a specific viewer according to Task 3 Sec 4.1:
 * - Self sees full summary, privateReason, and `canConfirmSelf` actionability.
 * - Organizer sees condition summary unless `status_only` is enabled, and NEVER sees `privateReason`.
 * - Other members cannot see privateReason or status_only summaries, and `canConfirmSelf` is always false.
 */
export function buildHardConstraintVisibilityView(params: {
  constraints: MinimalHardConstraint[];
  report: HardConstraintEvaluationReport;
  viewerMember: Pick<Member, "id" | "role">;
}): HardConstraintViewerItem[] {
  const constraintById = new Map(params.constraints.map((c) => [c.id, c]));

  return params.report.checks.map((check) => {
    const constraint = constraintById.get(check.constraintId);
    const isSelf = params.viewerMember.id === check.ownerMemberId;
    const isStatusOnly = constraint?.visibilityMode === "status_only";
    const meta = MINIMAL_HARD_CONSTRAINT_CATEGORY_META[check.category];

    const hideSummary = !isSelf && isStatusOnly;
    const requirementDisplay = hideSummary
      ? "成员已设置仅告知冲突状态"
      : (constraint?.summary ?? meta.label);

    const hasPrivateReason = Boolean(constraint?.privateReason);
    const privateReason = isSelf ? (constraint?.privateReason ?? null) : null;

    return {
      checkId: check.checkId,
      constraintId: check.constraintId,
      category: check.category,
      categoryLabel: meta.label,
      ownerMemberId: check.ownerMemberId,
      affectedMemberIds: check.affectedMemberIds,
      hardness: check.hardness,
      status: check.status,
      requirementDisplay,
      privateReason,
      isRequirementRedacted: hideSummary,
      isPrivateReasonRedacted: !isSelf && hasPrivateReason,
      currentPlanSummary: check.currentPlanSummary,
      canConfirmSelf:
        isSelf &&
        check.requiresMemberSelfConfirmation &&
        check.status !== "passed",
      confirmationStatus: check.confirmationStatus,
      reason: hideSummary
        ? `当前状态：${check.status}（具体原因已按成员设置脱敏隐藏）`
        : check.reason,
    };
  });
}

export type Task3PublishGateResult =
  | {
      allowed: true;
      budgetWarnings: HardConstraintEvaluationReport["budgetWarnings"];
    }
  | {
      allowed: false;
      code: ApiErrorCode;
      message: string;
      blockingCheckIds: string[];
    };

/**
 * Validates organizer atomic publication using Task 3's minimal hard constraint gate.
 * Budget overruns (`budgetWarnings`) emit reminders via BudgetStatus and DO NOT block publishing.
 */
export function canPublishTask3DraftPlan(params: {
  actorMember: Pick<Member, "id" | "role">;
  userConfirmed: boolean;
  tripStatus: TripStatus;
  evaluationReport: HardConstraintEvaluationReport;
  baseVersion: number;
  expectedBaseVersion: number;
}): Task3PublishGateResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止再次发布新版本",
      blockingCheckIds: [],
    };
  }
  if (!params.userConfirmed) {
    return {
      allowed: false,
      code: "USER_CONFIRMATION_REQUIRED",
      message: "发布新版本前必须经过创建人明确确认",
      blockingCheckIds: [],
    };
  }
  if (params.actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "仅创建人（organizer）有权发布新版本",
      blockingCheckIds: [],
    };
  }
  if (params.baseVersion !== params.expectedBaseVersion) {
    return {
      allowed: false,
      code: "VERSION_CONFLICT",
      message: `版本冲突：期望基线版本 v${params.expectedBaseVersion}，当前版本 v${params.baseVersion}`,
      blockingCheckIds: [],
    };
  }
  if (!params.evaluationReport.publishable) {
    return {
      allowed: false,
      code: "UNRESOLVED_HARD_CONSTRAINT",
      message: PUBLISH_STATUS_COPY.blocked,
      blockingCheckIds: params.evaluationReport.blockingCheckIds,
    };
  }

  return {
    allowed: true,
    budgetWarnings: params.evaluationReport.budgetWarnings,
  };
}

/**
 * Atomically mounts organizer-selected transport segments + split branches + reference CostItems
 * and publishes a single new PlanVersion via existing `PlanVersion` store semantics.
 */
export function publishTask3DraftAtomically(params: {
  store?: PlanVersionStore;
  tripId: string;
  tripStatus: TripStatus;
  actorMember: Member;
  members: Member[];
  draftPlan: DraftPlan;
  basePlan: TripPlan;
  selectedEvidences: UserTransportEvidence[];
  evaluationReport: HardConstraintEvaluationReport;
  conflicts: ConflictItem[];
  userConfirmed: boolean;
  baseVersion: number;
  expectedBaseVersion: number;
  publishedAt: string;
  changeSummary: string;
}):
  | {
      ok: true;
      store: PlanVersionStore;
      publishedPlan: TripPlan;
      syncedReferenceCostItems: TripPlan["costItems"];
      budgetWarnings: HardConstraintEvaluationReport["budgetWarnings"];
    }
  | { ok: false; code: ApiErrorCode; message: string } {
  const gate = canPublishTask3DraftPlan({
    actorMember: params.actorMember,
    userConfirmed: params.userConfirmed,
    tripStatus: params.tripStatus,
    evaluationReport: params.evaluationReport,
    baseVersion: params.baseVersion,
    expectedBaseVersion: params.expectedBaseVersion,
  });

  if (!gate.allowed) {
    return { ok: false, code: gate.code, message: gate.message };
  }

  const mountedBranches = buildTransportBranchesFromSelectedEvidence({
    selectedEvidences: params.selectedEvidences,
    allMemberIds: params.members.map((m) => m.id),
  });
  const syncedReferenceCostItems = buildReferenceCostItemsFromSelectedTransport({
    selectedEvidences: params.selectedEvidences,
    members: params.members,
    nowIso: params.publishedAt,
  });

  const nonTransportCosts = params.basePlan.costItems.filter(
    (c) => !c.id.startsWith("cost-transport-"),
  );
  const mergedCostItems = [...nonTransportCosts, ...syncedReferenceCostItems];

  const memberTotalsMap = new Map<string, number>();
  for (const m of params.members) {
    memberTotalsMap.set(m.id, 0);
  }
  for (const item of mergedCostItems) {
    const count = item.participantIds.length;
    const base = Math.floor(item.amountCents / count);
    const rem = item.amountCents % count;
    item.participantIds.forEach((pid, idx) => {
      memberTotalsMap.set(
        pid,
        (memberTotalsMap.get(pid) ?? 0) + base + (idx < rem ? 1 : 0),
      );
    });
  }
  const memberTotals = params.members.map((m) => ({
    memberId: m.id,
    costCents: memberTotalsMap.get(m.id) ?? 0,
  }));
  const teamTotalCents = memberTotals.reduce((sum, m) => sum + m.costCents, 0);

  const nonTransportBranches = params.basePlan.branches.filter(
    (b) => !b.id.startsWith("branch-transport-"),
  );
  const nextDraftPlan: DraftPlan = {
    ...params.draftPlan,
    hardConstraintStatus: "passed",
  };
  const nextTripPlan: TripPlan = {
    ...params.basePlan,
    tripId: params.tripId,
    branches: [...nonTransportBranches, ...mountedBranches],
    costItems: mergedCostItems,
    totals: {
      teamTotalCents,
      memberTotals,
    },
  };

  const nextStore = params.store
    ? publishRevisedPlanVersion({
        store: params.store,
        actorMember: params.actorMember,
        draftPlan: nextDraftPlan,
        revisedPlan: nextTripPlan,
        conflicts: params.conflicts,
        userConfirmed: params.userConfirmed,
        publishedAt: params.publishedAt,
        changeSummary: params.changeSummary,
      })
    : createPublishedPlanStore({
        tripId: params.tripId,
        tripStatus: params.tripStatus,
        actorMember: params.actorMember,
        draftPlan: nextDraftPlan,
        initialPlan: nextTripPlan,
        conflicts: params.conflicts,
        userConfirmed: params.userConfirmed,
        publishedAt: params.publishedAt,
        changeSummary: params.changeSummary,
      });

  const currentRecord = nextStore.versions.find(
    (v) => v.version === nextStore.currentVersion,
  )!;

  return {
    ok: true,
    store: nextStore,
    publishedPlan: currentRecord.plan,
    syncedReferenceCostItems,
    budgetWarnings: gate.budgetWarnings,
  };
}
