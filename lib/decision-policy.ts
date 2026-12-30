import type {
  DecisionCategory,
  DecisionDomain,
  MemberGovernancePreference,
  PlanSummary,
  PlanVoteSummary,
  PublicMemberSummary,
  QuickDecisionItem,
} from "@/types/trip";

export const MICRO_COST_SINGLE_LIMIT_CENTS = 5000;
export const MICRO_COST_CUMULATIVE_FUSE_CENTS = 10000;

export type DecisionUrgencyStage = "pre_trip" | "L1" | "L2" | "L3" | "L4";

export function computeOptOutWindowMs(stage: DecisionUrgencyStage): number {
  switch (stage) {
    case "pre_trip":
      return 4 * 60 * 60 * 1000;
    case "L1":
      return 60 * 60 * 1000;
    case "L2":
      return 15 * 60 * 1000;
    case "L3":
    case "L4":
      return 0;
  }
}

export function resolveFourTierDecisionDomain(params: {
  category: DecisionCategory;
  estimatedDeltaCents?: number | null;
  involvesPrivacy?: boolean;
  urgencyStage?: DecisionUrgencyStage;
  memberBudgetHeadroomCents?: Array<{
    memberId: string;
    remainingCents: number | null;
  }>;
  cumulativeAutoApprovedCentsByMember?: Record<string, number>;
}): {
  domain: DecisionDomain;
  anonymouslyEscalated: boolean;
  escalationNotice: string | null;
  optOutWindowMs: number;
} {
  const stage = params.urgencyStage ?? "pre_trip";
  const delta = params.estimatedDeltaCents ?? 0;

  if (params.involvesPrivacy || params.category === "privacy") {
    return {
      domain: "sensitive",
      anonymouslyEscalated: false,
      escalationNotice: null,
      optOutWindowMs: 0,
    };
  }

  if (delta <= 0 && params.category !== "money") {
    return {
      domain: "casual",
      anonymouslyEscalated: false,
      escalationNotice: null,
      optOutWindowMs: 0,
    };
  }

  if (delta > 0 && delta <= MICRO_COST_SINGLE_LIMIT_CENTS) {
    const windowMs = computeOptOutWindowMs(stage);
    const hitsBudgetCeiling = (params.memberBudgetHeadroomCents ?? []).some(
      (entry) => entry.remainingCents !== null && delta > entry.remainingCents,
    );
    const cumulativeMap = params.cumulativeAutoApprovedCentsByMember ?? {};
    const hitsCumulativeFuse = Object.values(cumulativeMap).some(
      (used) => used + delta > MICRO_COST_CUMULATIVE_FUSE_CENTS,
    );
    const isImmediateStage = windowMs === 0;

    if (hitsBudgetCeiling || hitsCumulativeFuse || isImmediateStage) {
      return {
        domain: "sensitive",
        anonymouslyEscalated: true,
        escalationNotice: hitsBudgetCeiling
          ? "触发团队匿名预算保护红线，统一切换为全员本人确认"
          : hitsCumulativeFuse
            ? "触发微额累计熔断保护（> ¥100），统一切换为全员本人确认"
            : "当前处于临近/紧急阶段，停止异步等待并切换为显式确认",
        optOutWindowMs: 0,
      };
    }

    return {
      domain: "low_sensitive",
      anonymouslyEscalated: false,
      escalationNotice: null,
      optOutWindowMs: windowMs,
    };
  }

  return {
    domain: "sensitive",
    anonymouslyEscalated: false,
    escalationNotice: null,
    optOutWindowMs: 0,
  };
}

export function resolveDecisionDomain(input: {
  category: DecisionCategory;
  estimatedDeltaCents?: number | null;
  involvesPrivacy?: boolean;
}): DecisionDomain {
  if (
    input.category === "money" ||
    input.category === "privacy" ||
    (input.estimatedDeltaCents ?? 0) > 0 ||
    Boolean(input.involvesPrivacy)
  ) {
    return "sensitive";
  }
  return "casual";
}

export function getSilenceMeaning(
  domain: DecisionDomain,
): "must_confirm" | "follow_group" {
  return domain === "sensitive" ? "must_confirm" : "follow_group";
}

export function canActAsProxy(params: {
  domain: DecisionDomain;
  actorMemberId: string;
  targetMemberId: string;
  memberPreferences: Record<string, MemberGovernancePreference>;
}): { allowed: boolean; reason?: string } {
  if (params.actorMemberId === params.targetMemberId) {
    return { allowed: true };
  }
  if (params.domain === "sensitive") {
    return {
      allowed: false,
      reason:
        "涉及费用或个人信息的决定需由本人亲自确认，暂不能由他人代为确认",
    };
  }
  if (params.domain === "low_sensitive") {
    return {
      allowed: false,
      reason: "微额增费提议采用超时默认通过机制，不支持他人代签",
    };
  }
  const pref = params.memberPreferences[params.targetMemberId];
  if (
    pref?.participationMode === "delegated" &&
    pref.proxyMemberId === params.actorMemberId
  ) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: "该成员尚未委托你代为确认常规行程安排",
  };
}

export function evaluateDecisionOutcome(params: {
  decision: QuickDecisionItem;
  members: Array<{ id: string; name: string }>;
  memberPreferences: Record<string, MemberGovernancePreference>;
  nowMs?: number;
}) {
  const domain: DecisionDomain =
    params.decision.domain === "low_sensitive" &&
    !params.decision.anonymouslyEscalated
      ? "low_sensitive"
      : resolveDecisionDomain({
          category: params.decision.category,
          estimatedDeltaCents: params.decision.estimatedDeltaCents,
          involvesPrivacy: params.decision.involvesPrivacy,
        });
  const silenceMeaning = getSilenceMeaning(domain);
  const memberIdSet = new Set(params.members.map((m) => m.id));
  const scopedMemberIds =
    params.decision.targetMemberIds.length > 0
      ? params.decision.targetMemberIds.filter((id) => memberIdSet.has(id))
      : params.members.map((m) => m.id);

  const responseByMember = new Map(
    params.decision.responses.map((r) => [r.memberId, r]),
  );

  const adoptedMemberIds: string[] = [];
  const proxyAdoptedMemberIds: string[] = [];
  const vetoedMemberIds: string[] = [];
  const silentMemberIds: string[] = [];

  for (const memberId of scopedMemberIds) {
    const response = responseByMember.get(memberId);
    if (!response) {
      silentMemberIds.push(memberId);
      continue;
    }
    if (response.stance === "veto") {
      vetoedMemberIds.push(memberId);
    } else {
      adoptedMemberIds.push(memberId);
      if (response.isProxy) {
        proxyAdoptedMemberIds.push(memberId);
      }
    }
  }

  const nowMs = params.nowMs ?? Date.now();
  const autoApproveMs = params.decision.autoApproveAt
    ? Date.parse(params.decision.autoApproveAt)
    : Number.NaN;
  const optOutElapsed =
    domain === "low_sensitive" &&
    Number.isFinite(autoApproveMs) &&
    nowMs >= autoApproveMs;

  const silentFollowMemberIds =
    domain === "casual" || optOutElapsed ? [...silentMemberIds] : [];
  const awaitingExplicitMemberIds =
    domain === "sensitive" || (domain === "low_sensitive" && !optOutElapsed)
      ? [...silentMemberIds]
      : [];
  const canProceed =
    vetoedMemberIds.length === 0 && awaitingExplicitMemberIds.length === 0;

  const silenceRuleLabel =
    domain === "sensitive"
      ? params.decision.anonymouslyEscalated
        ? (params.decision.escalationNotice ?? "触发匿名保护红线 · 需全员确认")
        : "涉及费用或个人信息 · 需本人确认"
      : domain === "low_sensitive"
        ? optOutElapsed
          ? "微额低敏 · 超时无异议已默认通过"
          : "微额低敏 · 倒计时结束后无异议默认通过"
        : "常规安排 · 随大家意见推进";

  let summaryText: string;
  if (vetoedMemberIds.length > 0) {
    summaryText = `有 ${vetoedMemberIds.length} 人建议调整方案`;
  } else if (awaitingExplicitMemberIds.length > 0) {
    summaryText =
      domain === "low_sensitive"
        ? `等待微额确认窗口结束（还有 ${awaitingExplicitMemberIds.length} 人未表态）`
        : `还有 ${awaitingExplicitMemberIds.length} 人尚未本人确认，确认后即可采用`;
  } else if (silentFollowMemberIds.length > 0) {
    summaryText =
      domain === "low_sensitive"
        ? `${adoptedMemberIds.length} 人已赞成 · ${silentFollowMemberIds.length} 人超时无异议默认通过`
        : `${adoptedMemberIds.length} 人赞成 · ${silentFollowMemberIds.length} 人随大家意见，可直接采用`;
  } else {
    summaryText = `${adoptedMemberIds.length} 人已全部确认赞成，可直接采用`;
  }

  return {
    domain,
    silenceMeaning,
    scopedMemberIds,
    adoptedMemberIds,
    proxyAdoptedMemberIds,
    vetoedMemberIds,
    silentMemberIds,
    silentFollowMemberIds,
    awaitingExplicitMemberIds,
    canProceed,
    silenceRuleLabel,
    summaryText,
  };
}

export function hasSensitiveRiskForMember(
  plan: PlanSummary,
  memberId: string,
): boolean {
  if (plan.blockingConflictIds.length > 0) {
    return true;
  }
  const memberCost = plan.memberCosts.find((c) => c.memberId === memberId);
  return (
    memberCost?.budgetStatus === "over" ||
    memberCost?.budgetStatus === "at_risk"
  );
}

export function canProxyPlanVote(params: {
  plan: PlanSummary;
  actorMemberId: string;
  targetMemberId: string;
  memberPreferences: Record<string, MemberGovernancePreference>;
}): { allowed: boolean; sensitiveBlocked: boolean; reason?: string } {
  if (params.actorMemberId === params.targetMemberId) {
    return { allowed: true, sensitiveBlocked: false };
  }
  const isSensitive = hasSensitiveRiskForMember(
    params.plan,
    params.targetMemberId,
  );
  if (isSensitive) {
    return {
      allowed: false,
      sensitiveBlocked: true,
      reason:
        "该方案涉及该成员的预算或行程冲突，需由本人亲自确认",
    };
  }
  const proxyCheck = canActAsProxy({
    domain: "casual",
    actorMemberId: params.actorMemberId,
    targetMemberId: params.targetMemberId,
    memberPreferences: params.memberPreferences,
  });
  return {
    allowed: proxyCheck.allowed,
    sensitiveBlocked: false,
    reason: proxyCheck.reason,
  };
}

export function evaluatePlanSilenceSummary(params: {
  plan: PlanSummary;
  voteSummary?: PlanVoteSummary;
  members: PublicMemberSummary[];
  memberPreferences: Record<string, MemberGovernancePreference>;
}) {
  const votes = params.voteSummary?.votes ?? [];
  const votedIds = new Set(votes.map((v) => v.memberId));
  const adoptedCount = votes.filter(
    (v) => v.stance === "love" || v.stance === "acceptable",
  ).length;
  const reluctantCount = votes.filter((v) => v.stance === "reluctant").length;
  const vetoCount = votes.filter((v) => v.stance === "reject").length;
  const proxyCount = votes.filter((v) => v.isProxy).length;

  const silentMemberIds: string[] = [];
  const awaitingSensitiveConsentMemberIds: string[] = [];
  const silentFollowMemberIds: string[] = [];

  for (const member of params.members) {
    if (votedIds.has(member.id)) continue;
    silentMemberIds.push(member.id);
    if (hasSensitiveRiskForMember(params.plan, member.id)) {
      awaitingSensitiveConsentMemberIds.push(member.id);
    } else {
      silentFollowMemberIds.push(member.id);
    }
  }

  return {
    votedCount: votes.length,
    adoptedCount,
    reluctantCount,
    vetoCount,
    proxyCount,
    silentMemberIds,
    awaitingSensitiveConsentMemberIds,
    silentFollowMemberIds,
    memberPreferences: params.memberPreferences,
  };
}
