import type {
  ConflictItem,
  DataConfidence,
  DraftPlan,
  HardConstraintStatus,
  PlanType,
} from "../schemas";
import { isConflictResolved } from "./consensus";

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
 * (`safe`, `experience`, `budget`) with explicit tradeoffs, risks, and honest confidence tags.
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

  const budgetPlan = plans.find((p) => p.type === "budget");
  const experiencePlan = plans.find((p) => p.type === "experience");
  if (
    budgetPlan &&
    experiencePlan &&
    budgetPlan.estimatedTotalCostCents > experiencePlan.estimatedTotalCostCents
  ) {
    errors.push(
      `预算型方案预计总费用 (${budgetPlan.estimatedTotalCostCents}) 不应高于体验型方案 (${experiencePlan.estimatedTotalCostCents})`,
    );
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
  sourceKind: "verified_live_api" | "provider_cache" | "heuristic_estimate" | "mock_adapter" | "untrusted_text",
  claimedConfidence: DataConfidence,
): { allowed: boolean; reason?: string } {
  if (claimedConfidence === "live" && sourceKind !== "verified_live_api") {
    return {
      allowed: false,
      reason: `数据源类型为 ${sourceKind} 时禁止标注为 "live" 实时报价`,
    };
  }
  return { allowed: true };
}
