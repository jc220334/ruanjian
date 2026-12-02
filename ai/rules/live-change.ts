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
