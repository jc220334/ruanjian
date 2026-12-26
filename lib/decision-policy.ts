import type {
  DecisionCategory,
  DecisionDomain,
  MemberGovernancePreference,
  PlanSummary,
  PlanVoteSummary,
  PublicMemberSummary,
  QuickDecisionItem,
} from "@/types/trip";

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
}) {
  const domain = resolveDecisionDomain({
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

  const silentFollowMemberIds =
    domain === "casual" ? [...silentMemberIds] : [];
  const awaitingExplicitMemberIds =
    domain === "sensitive" ? [...silentMemberIds] : [];
  const canProceed =
    vetoedMemberIds.length === 0 && awaitingExplicitMemberIds.length === 0;

  const silenceRuleLabel =
    domain === "sensitive"
      ? "涉及费用或个人信息 · 需本人确认"
      : "常规安排 · 随大家意见推进";

  let summaryText: string;
  if (vetoedMemberIds.length > 0) {
    summaryText = `有 ${vetoedMemberIds.length} 人建议调整方案`;
  } else if (awaitingExplicitMemberIds.length > 0) {
    summaryText = `还有 ${awaitingExplicitMemberIds.length} 人尚未本人确认，确认后即可采用`;
  } else if (silentFollowMemberIds.length > 0) {
    summaryText = `${adoptedMemberIds.length} 人赞成 · ${silentFollowMemberIds.length} 人随大家意见，可直接采用`;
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
