import {
  type ChangeEvent,
  type ConflictItem,
  type LiveChangeOption,
  type LiveChangeProposal,
  type Member,
  type TripPlan,
  type TripStatus,
  type UrgencyLevel,
} from "../schemas";
import { isConflictResolved } from "./consensus";
import { computeCostLedger, type CostLedgerResult } from "./cost-ledger";
import { validateRideCapacityAllocation } from "./tool-guardrails";

export type UrgencyResponsePolicy = {
  maxOptions: number;
  strategy:
    | "full_comparison"
    | "converge_fast_options"
    | "safety_and_meetup_first"
    | "emergency_contact_first";
  requiresSafetyBanner: boolean;
};

export function getUrgencyResponsePolicy(
  urgency: UrgencyLevel,
): UrgencyResponsePolicy {
  switch (urgency) {
    case "hours_away":
      return {
        maxOptions: 3,
        strategy: "full_comparison",
        requiresSafetyBanner: false,
      };
    case "within_2h":
      return {
        maxOptions: 3,
        strategy: "converge_fast_options",
        requiresSafetyBanner: false,
      };
    case "within_15m":
      return {
        maxOptions: 2,
        strategy: "safety_and_meetup_first",
        requiresSafetyBanner: true,
      };
    case "safety_critical":
      return {
        maxOptions: 2,
        strategy: "emergency_contact_first",
        requiresSafetyBanner: true,
      };
  }
}

export type LocalizedPatchValidationResult = {
  valid: boolean;
  errors: string[];
};

/**
 * Ensures an event-driven LivePlan change proposal only patches the affected segments,
 * keeps unaffected trunk segments and unrelated members untouched, allocates incidental
 * costs solely to affected/participating members, and enforces taxi capacity rules.
 */
export function validateLocalizedLiveChangePatch(params: {
  basePlan: TripPlan;
  event: ChangeEvent;
  option: LiveChangeOption;
}): LocalizedPatchValidationResult {
  const errors: string[] = [];

  if (!params.option.requiresUserConfirmation) {
    errors.push("行中变更方案必须经由用户确认后才可应用");
  }

  const allowedSegmentIds = new Set(params.event.impactedSegmentIds);
  const baseSegmentIds = new Set(
    params.basePlan.sharedSegments.map((segment) => segment.id),
  );

  for (const segmentId of params.option.impactedSegmentIds) {
    if (!baseSegmentIds.has(segmentId)) {
      errors.push(`变更引用的行程段 ${segmentId} 不存在于原方案中`);
    }
    if (!allowedSegmentIds.has(segmentId)) {
      errors.push(
        `局部修复禁止修改未受事件 ${params.event.id} 影响的行程段 ${segmentId}`,
      );
    }
  }

  for (const updatedSegment of params.option.updatedSegments) {
    if (!allowedSegmentIds.has(updatedSegment.id)) {
      errors.push(
        `updatedSegments 中的行程段 ${updatedSegment.id} 超出事件影响范围，禁止整份重写`,
      );
    }
  }

  const allowedBranchIds = new Set(params.event.impactedBranchIds);
  const baseBranchIds = new Set(params.basePlan.branches.map((b) => b.id));
  for (const updatedBranch of params.option.updatedBranches) {
    if (!baseBranchIds.has(updatedBranch.id)) {
      errors.push(
        `变更引用的个人分支 ${updatedBranch.id} 不存在于原方案中`,
      );
    }
    if (!allowedBranchIds.has(updatedBranch.id)) {
      errors.push(
        `updatedBranches 中的分支 ${updatedBranch.id} 超出事件影响范围，禁止修改未受影响成员分支`,
      );
    }
  }

  const allowedMemberIds = new Set(params.event.impactedMemberIds);
  for (const costItem of params.option.incrementalCostItems) {
    for (const participantId of costItem.participantIds) {
      if (!allowedMemberIds.has(participantId)) {
        errors.push(
          `临时增项费用 ${costItem.id} 不得摊入未受影响成员 ${participantId}`,
        );
      }
    }
  }

  for (const rideComp of params.option.rideComparisons) {
    const capCheck = validateRideCapacityAllocation({
      passengerIds: params.event.impactedMemberIds,
      optionType: rideComp.optionType,
      cars: rideComp.cars,
    });
    if (!capCheck.valid) {
      errors.push(...capCheck.errors);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateLiveChangeProposal(params: {
  basePlan: TripPlan;
  event: ChangeEvent;
  proposal: LiveChangeProposal;
}): LocalizedPatchValidationResult {
  const errors: string[] = [];
  const policy = getUrgencyResponsePolicy(params.event.urgency);

  if (params.proposal.proposedVersion !== params.basePlan.version + 1) {
    errors.push(
      `proposedVersion (${params.proposal.proposedVersion}) 必须紧邻当前版本 (${params.basePlan.version + 1})`,
    );
  }
  if (params.proposal.options.length > policy.maxOptions) {
    errors.push(
      `紧急程度 ${params.event.urgency} 最多允许提供 ${policy.maxOptions} 个快速选项，当前包含 ${params.proposal.options.length} 个`,
    );
  }
  if (
    policy.requiresSafetyBanner &&
    (!params.proposal.safetyNotice || !params.proposal.safetyNotice.trim())
  ) {
    errors.push(
      `紧急程度 ${params.event.urgency} 必须附带安全与集合提示横幅（safetyNotice）`,
    );
  }

  for (const option of params.proposal.options) {
    const patchCheck = validateLocalizedLiveChangePatch({
      basePlan: params.basePlan,
      event: params.event,
      option,
    });
    if (!patchCheck.valid) {
      errors.push(...patchCheck.errors);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export type BudgetGateScope = "impacted_only" | "whole_plan";

export type LiveChangeApplicationReport = {
  updatedPlan: TripPlan;
  ledger: CostLedgerResult;
  overBudgetMemberIds: string[];
  impactedOverBudgetMemberIds: string[];
  policy: UrgencyResponsePolicy;
};

/**
 * Applies a user-confirmed localized LiveChangeOption, producing a new immutable
 * TripPlan version with recomputed totals and budget verification.
 */
export function applyApprovedLiveChangeOptionWithReport(params: {
  basePlan: TripPlan;
  members: Member[];
  event: ChangeEvent;
  option: LiveChangeOption;
  userConfirmed: boolean;
  tripStatus?: TripStatus;
  nextStatus?: Exclude<TripStatus, "completed">;
  failOnBudgetOverrun?: boolean;
  budgetGateScope?: BudgetGateScope;
  activeConflicts?: ConflictItem[];
  teamBudgetMaxCents?: number | null;
}): LiveChangeApplicationReport {
  if (
    params.tripStatus === "completed" ||
    params.basePlan.status === "completed"
  ) {
    throw new Error("TRIP_COMPLETED_LOCKED: 旅行已完成锁定，禁止发布新版本");
  }
  if (!params.userConfirmed) {
    throw new Error("USER_CONFIRMATION_REQUIRED: 未经用户确认禁止生成新版本");
  }

  const unresolvedBlockingIds = (params.activeConflicts ?? [])
    .filter((conflict) => conflict.severity === "blocking" && !isConflictResolved(conflict))
    .map((conflict) => conflict.id);
  if (unresolvedBlockingIds.length > 0) {
    throw new Error(
      `UNRESOLVED_BLOCKING_CONFLICT: 仍有未解决的阻塞冲突 (${unresolvedBlockingIds.join(", ")})`,
    );
  }

  const policy = getUrgencyResponsePolicy(params.event.urgency);
  const validation = validateLocalizedLiveChangePatch({
    basePlan: params.basePlan,
    event: params.event,
    option: params.option,
  });
  if (!validation.valid) {
    throw new Error(`局部变更校验失败: ${validation.errors.join("; ")}`);
  }

  const updatedById = new Map(
    params.option.updatedSegments.map((segment) => [segment.id, segment]),
  );

  const nextSharedSegments = params.basePlan.sharedSegments.map((segment) => {
    return updatedById.get(segment.id) ?? segment;
  });

  const updatedBranchById = new Map(
    params.option.updatedBranches.map((branch) => [branch.id, branch]),
  );
  const nextBranches = params.basePlan.branches.map((branch) => {
    return updatedBranchById.get(branch.id) ?? branch;
  });

  const nextCostItems = [
    ...params.basePlan.costItems,
    ...params.option.incrementalCostItems,
  ];

  const ledger = computeCostLedger({
    members: params.members,
    costItems: nextCostItems,
    teamBudgetMaxCents: params.teamBudgetMaxCents,
  });

  const impactedSet = new Set(params.event.impactedMemberIds);
  const impactedOverBudgetMemberIds = ledger.overBudgetMemberIds.filter(
    (memberId) => impactedSet.has(memberId),
  );
  const scope = params.budgetGateScope ?? "whole_plan";
  const gatedOverBudgetIds =
    scope === "impacted_only"
      ? impactedOverBudgetMemberIds
      : ledger.overBudgetMemberIds;

  if (params.failOnBudgetOverrun && gatedOverBudgetIds.length > 0) {
    throw new Error(
      `INVALID_BUDGET: 局部变更导致成员超出个人预算上限 (${gatedOverBudgetIds.join(", ")})`,
    );
  }

  const updatedPlan: TripPlan = {
    ...params.basePlan,
    version: params.basePlan.version + 1,
    status: params.nextStatus ?? params.basePlan.status,
    sharedSegments: nextSharedSegments,
    branches: nextBranches,
    costItems: nextCostItems,
    totals: ledger.totals,
    tasks: [...params.basePlan.tasks, ...params.option.incrementalTasks],
  };

  return {
    updatedPlan,
    ledger,
    overBudgetMemberIds: ledger.overBudgetMemberIds,
    impactedOverBudgetMemberIds,
    policy,
  };
}

export function applyApprovedLiveChangeOption(params: {
  basePlan: TripPlan;
  members: Member[];
  event: ChangeEvent;
  option: LiveChangeOption;
  userConfirmed: boolean;
  tripStatus?: TripStatus;
  nextStatus?: Exclude<TripStatus, "completed">;
  failOnBudgetOverrun?: boolean;
  budgetGateScope?: BudgetGateScope;
  activeConflicts?: ConflictItem[];
  teamBudgetMaxCents?: number | null;
}): TripPlan {
  return applyApprovedLiveChangeOptionWithReport(params).updatedPlan;
}

export type ChangeConfirmationScope =
  | "all_members"
  | "impacted_members_only"
  | "organizer_emergency_with_notice";

export type ChangeImpactAnalysis = {
  impactedSegmentIds: string[];
  impactedBranchIds: string[];
  impactedMemberIds: string[];
  unaffectedSegmentIds: string[];
  unaffectedBranchIds: string[];
  unaffectedMemberIds: string[];
};

export function analyzeChangeImpact(params: {
  basePlan: TripPlan;
  members: Member[];
  impactedSegmentIds?: string[];
  impactedBranchIds?: string[];
  targetMemberIds?: string[];
}): ChangeImpactAnalysis {
  const segSet = new Set(params.impactedSegmentIds ?? []);
  const branchSet = new Set(params.impactedBranchIds ?? []);
  const impactedMembers = new Set(params.targetMemberIds ?? []);

  for (const seg of params.basePlan.sharedSegments) {
    if (segSet.has(seg.id)) {
      for (const pid of seg.participantIds) {
        impactedMembers.add(pid);
      }
    }
  }
  for (const branch of params.basePlan.branches) {
    if (branchSet.has(branch.id)) {
      for (const pid of branch.participantIds) {
        impactedMembers.add(pid);
      }
    }
  }

  return {
    impactedSegmentIds: Array.from(segSet),
    impactedBranchIds: Array.from(branchSet),
    impactedMemberIds: Array.from(impactedMembers),
    unaffectedSegmentIds: params.basePlan.sharedSegments
      .filter((s) => !segSet.has(s.id))
      .map((s) => s.id),
    unaffectedBranchIds: params.basePlan.branches
      .filter((b) => !branchSet.has(b.id))
      .map((b) => b.id),
    unaffectedMemberIds: params.members
      .filter((m) => !impactedMembers.has(m.id))
      .map((m) => m.id),
  };
}

export type ChangeConfirmationRequirement = {
  scope: ChangeConfirmationScope;
  requiredConfirmMemberIds: string[];
  notifyMemberIds: string[];
  reason: string;
};

/**
 * Determines who must confirm and who receives directed notifications (A2-04):
 * - `safety_critical` -> organizer + impacted members confirm, all members notified;
 * - changes touching shared segments/shared costs or causing budget/time spillover
 *   across all members -> `all_members` confirm & notified;
 * - localized branch/subset events -> `impacted_members_only` confirm & notified.
 */
export function determineChangeConfirmationScope(params: {
  basePlan: TripPlan;
  members: Member[];
  event: ChangeEvent;
  option: LiveChangeOption;
  teamBudgetMaxCents?: number | null;
}): ChangeConfirmationRequirement {
  const allMemberIds = params.members.map((m) => m.id);
  const impactedSet = new Set(params.event.impactedMemberIds);

  if (params.event.urgency === "safety_critical") {
    const organizerIds = params.members
      .filter((m) => m.role === "organizer")
      .map((m) => m.id);
    return {
      scope: "organizer_emergency_with_notice",
      requiredConfirmMemberIds: Array.from(
        new Set([...organizerIds, ...params.event.impactedMemberIds]),
      ),
      notifyMemberIds: allMemberIds,
      reason: "安全紧急事件由发起人与受影响成员快速确认，并同步全员",
    };
  }

  const coversAllMembers =
    allMemberIds.length > 0 &&
    allMemberIds.every((id) => impactedSet.has(id));
  const touchesSharedCost = params.option.incrementalCostItems.some(
    (item) =>
      item.scope === "shared" ||
      item.participantIds.some((pid) => !impactedSet.has(pid)),
  );
  const touchesAllMemberSegment = params.option.updatedSegments.some(
    (seg) =>
      seg.participantIds.length >= allMemberIds.length ||
      seg.participantIds.some((pid) => !impactedSet.has(pid)),
  );

  if (coversAllMembers || touchesSharedCost || touchesAllMemberSegment) {
    return {
      scope: "all_members",
      requiredConfirmMemberIds: allMemberIds,
      notifyMemberIds: allMemberIds,
      reason: "变更涉及共同行程段或全员共同费用，需全体成员确认并通知",
    };
  }

  return {
    scope: "impacted_members_only",
    requiredConfirmMemberIds: [...params.event.impactedMemberIds],
    notifyMemberIds: [...params.event.impactedMemberIds],
    reason: "局部变更仅影响部分成员个人分支，只由受影响成员确认并定向通知",
  };
}

export type PreservedOrderRecord = {
  orderId: string;
  title: string;
  ownerMemberIds: string[];
  originalAmountCents: number;
  statusBeforeChange: "draft" | "confirmed" | "booked";
  preservationStatus:
    | "untouched"
    | "preserved_pending_user_action"
    | "refund_pending_user_verification";
  autoCanceled: false;
  note: string;
};

export type Task2LiveChangeApplicationResult = LiveChangeApplicationReport & {
  supersededVersion: number;
  newVersion: number;
  confirmationRequirement: ChangeConfirmationRequirement;
  preservedOrders: PreservedOrderRecord[];
  directedNotifyMemberIds: string[];
};

/**
 * Applies a Task 2 real change event with strict scope confirmation check,
 * version supersession (`supersededVersion` -> `newVersion`), directed notifications,
 * and non-destructive preservation of original orders & ledger costs (A2-04).
 */
export function applyTask2LiveChangeWithPreservation(params: {
  basePlan: TripPlan;
  members: Member[];
  event: ChangeEvent;
  option: LiveChangeOption;
  confirmedMemberIds: string[];
  existingOrders?: Array<{
    orderId: string;
    title: string;
    linkedSegmentId?: string;
    linkedBranchId?: string;
    ownerMemberIds: string[];
    originalAmountCents: number;
    status: "draft" | "confirmed" | "booked";
  }>;
  tripStatus?: TripStatus;
  nextStatus?: Exclude<TripStatus, "completed">;
  failOnBudgetOverrun?: boolean;
  budgetGateScope?: BudgetGateScope;
  activeConflicts?: ConflictItem[];
  teamBudgetMaxCents?: number | null;
}): Task2LiveChangeApplicationResult {
  const confirmationRequirement = determineChangeConfirmationScope({
    basePlan: params.basePlan,
    members: params.members,
    event: params.event,
    option: params.option,
    teamBudgetMaxCents: params.teamBudgetMaxCents,
  });

  const confirmedSet = new Set(params.confirmedMemberIds);
  const missingConfirmations =
    confirmationRequirement.requiredConfirmMemberIds.filter(
      (id) => !confirmedSet.has(id),
    );
  if (missingConfirmations.length > 0) {
    throw new Error(
      `CHANGE_CONFIRMATION_SCOPE_UNMET: 仍缺少必需成员确认 (${missingConfirmations.join(", ")})`,
    );
  }

  const report = applyApprovedLiveChangeOptionWithReport({
    basePlan: params.basePlan,
    members: params.members,
    event: params.event,
    option: params.option,
    userConfirmed: true,
    tripStatus: params.tripStatus,
    nextStatus: params.nextStatus,
    failOnBudgetOverrun: params.failOnBudgetOverrun,
    budgetGateScope: params.budgetGateScope,
    activeConflicts: params.activeConflicts,
    teamBudgetMaxCents: params.teamBudgetMaxCents,
  });

  const impactedSegSet = new Set(params.event.impactedSegmentIds);
  const impactedBranchSet = new Set(params.event.impactedBranchIds);
  const preservedOrders: PreservedOrderRecord[] = (
    params.existingOrders ?? []
  ).map((order) => {
    const isImpacted =
      (order.linkedSegmentId && impactedSegSet.has(order.linkedSegmentId)) ||
      (order.linkedBranchId && impactedBranchSet.has(order.linkedBranchId));

    if (!isImpacted) {
      return {
        orderId: order.orderId,
        title: order.title,
        ownerMemberIds: order.ownerMemberIds,
        originalAmountCents: order.originalAmountCents,
        statusBeforeChange: order.status,
        preservationStatus: "untouched",
        autoCanceled: false,
        note: "未受本轮变更影响，原预订记录完整保留。",
      };
    }

    return {
      orderId: order.orderId,
      title: order.title,
      ownerMemberIds: order.ownerMemberIds,
      originalAmountCents: order.originalAmountCents,
      statusBeforeChange: order.status,
      preservationStatus:
        params.event.type === "booking_canceled"
          ? "refund_pending_user_verification"
          : "preserved_pending_user_action",
      autoCanceled: false,
      note:
        params.event.type === "booking_canceled"
          ? "原订单标记为待用户核对退款，历史金额与凭据保留可查，未自动取消或扣款。"
          : "原订单草稿/预订保留作为溯源对照，需用户前往官方平台手动改签或取消。",
    };
  });

  return {
    ...report,
    supersededVersion: params.basePlan.version,
    newVersion: report.updatedPlan.version,
    confirmationRequirement,
    preservedOrders,
    directedNotifyMemberIds: confirmationRequirement.notifyMemberIds,
  };
}
