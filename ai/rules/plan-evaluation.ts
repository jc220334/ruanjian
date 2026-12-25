import type {
  ConflictItem,
  CostItem,
  DataConfidence,
  DraftPlan,
  DraftPlanScore,
  HardConstraintStatus,
  Member,
  MemberPlanImpact,
  PlanType,
  SharedSegment,
  TransportSelection,
  TravelBranch,
  TripPlan,
  TripStatus,
  WorkspaceSignal,
} from "../schemas";
import { isConflictResolved, partitionMemberSignals } from "./consensus";
import { computeCostLedger } from "./cost-ledger";
import { detectDeterministicConflicts } from "./conflict-detection";

export type ThreePlanValidationResult = {
  valid: boolean;
  errors: string[];
};

const REQUIRED_PLAN_TYPES: readonly PlanType[] = [
  "safe",
  "experience",
  "budget",
];

/**
 * Validates that candidate plan generation outputs all 3 distinct archetypes
 * (`safe`, `experience`, `budget`), explicit tradeoffs/risks, and clear cost differentiation.
 */
export function validateThreePlanLineup(
  plans: DraftPlan[],
): ThreePlanValidationResult {
  const errors: string[] = [];

  if (plans.length !== 3) {
    errors.push(`候选方案必须固定为 3 套，当前为 ${plans.length} 套`);
  }

  const seenTypes = new Set(plans.map((p) => p.type));
  for (const requiredType of REQUIRED_PLAN_TYPES) {
    if (!seenTypes.has(requiredType)) {
      errors.push(`缺少必填方案类型: ${requiredType}`);
    }
  }

  for (const plan of plans) {
    if (plan.highlights.length === 0) {
      errors.push(`方案 ${plan.id} 必须至少包含一条 highlights`);
    }
    if (plan.tradeoffs.length === 0) {
      errors.push(`方案 ${plan.id} 必须明确说明 tradeoffs`);
    }
    if (plan.risks.length === 0) {
      errors.push(`方案 ${plan.id} 必须提示至少一条风险（risks）`);
    }
  }

  const safePlan = plans.find((p) => p.type === "safe");
  const experiencePlan = plans.find((p) => p.type === "experience");
  const budgetPlan = plans.find((p) => p.type === "budget");

  if (
    budgetPlan &&
    experiencePlan &&
    budgetPlan.estimatedTotalCostCents > experiencePlan.estimatedTotalCostCents
  ) {
    errors.push(
      `预算型方案预计总费用 (${budgetPlan.estimatedTotalCostCents}) 不应高于体验型方案 (${experiencePlan.estimatedTotalCostCents})`,
    );
  }

  if (
    budgetPlan &&
    safePlan &&
    budgetPlan.estimatedTotalCostCents > safePlan.estimatedTotalCostCents
  ) {
    errors.push(
      `预算型方案预计总费用 (${budgetPlan.estimatedTotalCostCents}) 不应高于稳妥型方案 (${safePlan.estimatedTotalCostCents})`,
    );
  }

  if (
    safePlan &&
    experiencePlan &&
    safePlan.destination === experiencePlan.destination &&
    safePlan.summary === experiencePlan.summary &&
    safePlan.estimatedTotalCostCents === experiencePlan.estimatedTotalCostCents
  ) {
    errors.push("稳妥型与体验型方案未体现明确取舍差异");
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function deriveHardConstraintStatus(
  conflicts: ConflictItem[],
  hasUnresolvableViolation: boolean,
): HardConstraintStatus {
  if (hasUnresolvableViolation) {
    return "failed";
  }
  const hasUnresolvedBlocking = conflicts.some(
    (conflict) =>
      conflict.severity === "blocking" && !isConflictResolved(conflict),
  );
  return hasUnresolvedBlocking ? "needs_confirmation" : "passed";
}

/**
 * Prevents non-live providers (mock adapters, heuristic estimates, chat/OCR text)
 * from claiming `"live"` data confidence.
 */
export function enforceQuoteConfidenceGuard(
  sourceKind:
    | "verified_live_api"
    | "provider_cache"
    | "weather_forecast"
    | "official_deeplink"
    | "screenshot_ocr"
    | "user_confirmed_screenshot"
    | "baidu_reference"
    | "user_oral"
    | "heuristic_estimate"
    | "mock_adapter"
    | "untrusted_text",
  claimedConfidence: DataConfidence,
): { allowed: boolean; reason?: string } {
  if (claimedConfidence === "live" && sourceKind !== "verified_live_api") {
    return {
      allowed: false,
      reason: `数据源类型为 ${sourceKind} 时禁止标注为 "live" 实时报价`,
    };
  }
  if (
    sourceKind === "user_confirmed_screenshot" &&
    claimedConfidence !== "user_confirmed_screenshot"
  ) {
    return {
      allowed: false,
      reason: `数据源类型为 user_confirmed_screenshot 时必须标注为 "user_confirmed_screenshot"，禁止标注为 "${claimedConfidence}"`,
    };
  }
  if (
    sourceKind === "baidu_reference" &&
    claimedConfidence !== "baidu_reference"
  ) {
    return {
      allowed: false,
      reason: `数据源类型为 baidu_reference 时必须标注为 "baidu_reference"，禁止标注为 "${claimedConfidence}"`,
    };
  }
  if (
    sourceKind === "mock_adapter" &&
    claimedConfidence !== "mock" &&
    claimedConfidence !== "estimated"
  ) {
    return {
      allowed: false,
      reason: `数据源类型为 mock_adapter 时只能标注为 "mock" 或 "estimated"，禁止标注为 "${claimedConfidence}"`,
    };
  }
  return { allowed: true };
}

export type PlanScoringContext = {
  members: Member[];
  confirmedSignals: WorkspaceSignal[];
  conflicts: ConflictItem[];
  memberCostEstimateCents?: Array<{ memberId: string; costCents: number }>;
};

/**
 * Deterministically scores a DraftPlan across hard constraint violations,
 * individual budget fit, positive preference satisfaction, minority objections, and risks.
 */
export function scoreDraftPlan(
  plan: DraftPlan,
  ctx: PlanScoringContext,
): {
  score: DraftPlanScore;
  memberImpacts: MemberPlanImpact[];
} {
  const partitioned = partitionMemberSignals(ctx.confirmedSignals);
  const estimateByMember = new Map(
    (ctx.memberCostEstimateCents ?? []).map((e) => [e.memberId, e.costCents]),
  );

  // Average midpoint fallback if explicit per-member cost estimate wasn't assembled yet
  const fallbackPerMember = Math.round(
    (plan.estimatedPerPersonRangeCents.min +
      plan.estimatedPerPersonRangeCents.max) /
      2,
  );

  let overBudgetCount = 0;
  let atRiskCount = 0;
  const memberImpacts: MemberPlanImpact[] = ctx.members.map((member) => {
    const costCents = estimateByMember.get(member.id) ?? fallbackPerMember;
    let budgetRiskStatus: MemberPlanImpact["budgetRiskStatus"] = "not_shared";
    if (member.maxBudgetCents !== null) {
      if (costCents > member.maxBudgetCents) {
        budgetRiskStatus = "over";
        overBudgetCount += 1;
      } else if (
        member.maxBudgetCents > 0 &&
        costCents >= Math.ceil(member.maxBudgetCents * 0.85)
      ) {
        budgetRiskStatus = "at_risk";
        atRiskCount += 1;
      } else {
        budgetRiskStatus = "within";
      }
    }

    const memberPositivePrefs = partitioned.confirmedSoftPreferences.filter(
      (s) => s.memberId === member.id && s.polarity !== "negative",
    ).length;

    const unmetHardCount =
      plan.hardConstraintStatus === "failed" &&
      partitioned.confirmedHardConstraints.some((s) => s.memberId === member.id)
        ? 1
        : 0;

    const requiresBranch = ctx.conflicts.some(
      (c) =>
        c.severity === "blocking" && c.memberIds.includes(member.id),
    );

    return {
      memberId: member.id,
      budgetRiskStatus,
      satisfiedPreferenceCount: memberPositivePrefs,
      unmetHardConstraintCount: unmetHardCount,
      requiresBranch,
    };
  });

  const unresolvedBlockingCount = ctx.conflicts.filter(
    (c) => c.severity === "blocking" && !isConflictResolved(c),
  ).length;
  const hardViolationPenalty =
    plan.hardConstraintStatus === "failed"
      ? 60
      : unresolvedBlockingCount * 20;

  const budgetFitScore = Math.max(
    0,
    Math.min(100, 100 - overBudgetCount * 35 - atRiskCount * 10),
  );

  const searchableText = [
    plan.destination,
    plan.summary,
    ...plan.highlights,
  ].join(" ");
  const positivePrefs = partitioned.confirmedSoftPreferences.filter(
    (s) => s.polarity !== "negative",
  );
  const matchedPrefs =
    positivePrefs.length === 0
      ? 1
      : positivePrefs.filter((s) =>
          searchableText.includes(s.content.slice(0, 2)),
        ).length;
  const preferenceFitScore =
    positivePrefs.length === 0
      ? 75
      : Math.round(
          Math.min(
            100,
            60 + (matchedPrefs / positivePrefs.length) * 40 +
              (plan.type === "experience" ? 10 : 0),
          ),
        );

  const minorityPenalty =
    partitioned.minorityObjections.length *
    (plan.tradeoffs.some((t) => /爬山|徒步|超支/.test(t)) ? 12 : 4);
  const riskPenalty = plan.risks.length * 5 + plan.unknowns.length * 6;

  const rawTotal =
    budgetFitScore * 0.45 +
    preferenceFitScore * 0.55 -
    hardViolationPenalty -
    minorityPenalty -
    riskPenalty;
  const totalScore = Math.max(0, Math.min(100, Math.round(rawTotal)));

  return {
    score: {
      hardViolationPenalty,
      budgetFitScore,
      preferenceFitScore,
      minorityPenalty,
      riskPenalty,
      totalScore,
    },
    memberImpacts,
  };
}

export function rankDraftPlans(
  plans: DraftPlan[],
  ctx: PlanScoringContext,
): DraftPlan[] {
  const scored = plans.map((plan) => {
    const res = scoreDraftPlan(plan, ctx);
    return {
      ...plan,
      score: res.score,
      memberImpacts: res.memberImpacts,
    };
  });

  const sorted = [...scored].sort(
    (a, b) => (b.score?.totalScore ?? 0) - (a.score?.totalScore ?? 0),
  );
  const rankById = new Map(sorted.map((p, idx) => [p.id, idx + 1]));

  return scored.map((p) => ({
    ...p,
    recommendationRank: rankById.get(p.id),
  }));
}

export type AssembledPlanResult = {
  plan: TripPlan;
  overBudgetMemberIds: string[];
  ruleConflicts: ConflictItem[];
};

/**
 * Deterministically builds a verified TripPlan skeleton from structured TransportSelections
 * and accommodation/activity CostItems, recomputing totals & budget conflicts cleanly.
 */
export function assemblePlanSkeleton(params: {
  tripId: string;
  planId: string;
  title: string;
  status: TripStatus;
  version?: number;
  isDemo?: boolean;
  dataConfidence: DataConfidence;
  members: Member[];
  sharedSegments: SharedSegment[];
  branches: TravelBranch[];
  transportSelections: TransportSelection[];
  otherCostItems: CostItem[];
  risks?: TripPlan["risks"];
  tasks?: TripPlan["tasks"];
  teamBudgetMaxCents?: number | null;
}): AssembledPlanResult {
  const transportCostItems: CostItem[] = params.transportSelections.map(
    (sel) => ({
      id: `cost-${sel.selectionId}`,
      title: sel.routeDescription,
      amountCents: sel.totalPriceCents,
      scope: sel.splitRule === "self" ? "personal" : sel.participantIds.length < params.members.length ? "branch" : "shared",
      participantIds: sel.participantIds,
      ...(sel.payerId ? { payerId: sel.payerId } : {}),
      source: sel.quoteSource,
    }),
  );

  const costItems = [...transportCostItems, ...params.otherCostItems];
  const ledger = computeCostLedger({
    members: params.members,
    costItems,
    teamBudgetMaxCents: params.teamBudgetMaxCents,
  });

  const ruleConflicts = detectDeterministicConflicts({
    members: params.members,
    costItems,
    teamBudgetMaxCents: params.teamBudgetMaxCents,
    returnBranches: params.branches,
  });

  const plan: TripPlan = {
    tripId: params.tripId,
    planId: params.planId,
    title: params.title,
    status: params.status,
    version: params.version ?? 1,
    isDemo: params.isDemo ?? true,
    dataConfidence: params.dataConfidence,
    sharedSegments: params.sharedSegments,
    branches: params.branches,
    costItems,
    totals: ledger.totals,
    risks: params.risks ?? [],
    tasks: params.tasks ?? [],
  };

  return {
    plan,
    overBudgetMemberIds: ledger.overBudgetMemberIds,
    ruleConflicts,
  };
}
