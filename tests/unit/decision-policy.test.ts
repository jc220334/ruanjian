import { describe, expect, it } from "vitest";

import {
  canActAsProxy,
  canProxyPlanVote,
  evaluateDecisionOutcome,
  evaluatePlanSilenceSummary,
  getSilenceMeaning,
  resolveDecisionDomain,
} from "@/lib/decision-policy";
import type {
  MemberGovernancePreference,
  PlanSummary,
  QuickDecisionItem,
} from "@/types/trip";

const members = [
  { id: "m-org", name: "发起人" },
  { id: "m-follow", name: "小王" },
  { id: "m-delegated", name: "小李" },
];

const prefs: Record<string, MemberGovernancePreference> = {
  "m-follow": {
    memberId: "m-follow",
    participationMode: "follow_group",
    proxyMemberId: null,
    updatedAt: "2026-12-20T10:00:00+08:00",
  },
  "m-delegated": {
    memberId: "m-delegated",
    participationMode: "delegated",
    proxyMemberId: "m-org",
    updatedAt: "2026-12-20T10:00:00+08:00",
  },
};

function makeDecision(
  overrides: Partial<QuickDecisionItem>,
): QuickDecisionItem {
  return {
    id: "qd-1",
    title: "测试决议",
    proposal: "默认提议",
    category: "dining",
    domain: "casual",
    estimatedDeltaCents: null,
    involvesPrivacy: false,
    createdByMemberId: "m-org",
    targetMemberIds: [],
    status: "open",
    responses: [
      {
        memberId: "m-org",
        stance: "adopt",
        reason: null,
        actedByMemberId: "m-org",
        isProxy: false,
        updatedAt: "2026-12-20T10:00:00+08:00",
      },
    ],
    createdAt: "2026-12-20T10:00:00+08:00",
    updatedAt: "2026-12-20T10:00:00+08:00",
    ...overrides,
  };
}

describe("decision & silence policy", () => {
  it("classifies dining/seating as casual and money/privacy/extra-cost as sensitive", () => {
    expect(resolveDecisionDomain({ category: "dining" })).toBe("casual");
    expect(resolveDecisionDomain({ category: "seating" })).toBe("casual");
    expect(getSilenceMeaning("casual")).toBe("follow_group");

    expect(resolveDecisionDomain({ category: "money" })).toBe("sensitive");
    expect(resolveDecisionDomain({ category: "privacy" })).toBe("sensitive");
    expect(
      resolveDecisionDomain({
        category: "dining",
        estimatedDeltaCents: 5000,
      }),
    ).toBe("sensitive");
    expect(
      resolveDecisionDomain({
        category: "seating",
        involvesPrivacy: true,
      }),
    ).toBe("sensitive");
    expect(getSilenceMeaning("sensitive")).toBe("must_confirm");
  });

  it("allows proxy only for delegated casual decisions and blocks sensitive or unauthorized proxy", () => {
    expect(
      canActAsProxy({
        domain: "casual",
        actorMemberId: "m-org",
        targetMemberId: "m-delegated",
        memberPreferences: prefs,
      }).allowed,
    ).toBe(true);

    expect(
      canActAsProxy({
        domain: "sensitive",
        actorMemberId: "m-org",
        targetMemberId: "m-delegated",
        memberPreferences: prefs,
      }).allowed,
    ).toBe(false);

    expect(
      canActAsProxy({
        domain: "casual",
        actorMemberId: "m-org",
        targetMemberId: "m-follow",
        memberPreferences: prefs,
      }).allowed,
    ).toBe(false);
  });

  it("treats silence as follow-group for casual dining and blocks sensitive upgrade until confirmed", () => {
    const diningOutcome = evaluateDecisionOutcome({
      decision: makeDecision({ category: "dining", domain: "casual" }),
      members,
      memberPreferences: prefs,
    });
    expect(diningOutcome.canProceed).toBe(true);
    expect(diningOutcome.silentFollowMemberIds).toEqual([
      "m-follow",
      "m-delegated",
    ]);
    expect(diningOutcome.awaitingExplicitMemberIds).toEqual([]);

    const upgradeOutcome = evaluateDecisionOutcome({
      decision: makeDecision({
        category: "money",
        domain: "sensitive",
        estimatedDeltaCents: 15000,
      }),
      members,
      memberPreferences: prefs,
    });
    expect(upgradeOutcome.canProceed).toBe(false);
    expect(upgradeOutcome.awaitingExplicitMemberIds).toEqual([
      "m-follow",
      "m-delegated",
    ]);
    expect(upgradeOutcome.silentFollowMemberIds).toEqual([]);
  });

  it("blocks plan-vote proxy when plan risks member budget or has blocking conflicts", () => {
    const basePlan: PlanSummary = {
      id: "plan-1",
      type: "experience",
      title: "体验方案",
      destination: "青岛",
      summary: "摘要",
      estimatedTotalCostCents: 180000,
      estimatedPerPersonRangeCents: { min: 50000, max: 70000 },
      memberCosts: [
        { memberId: "m-org", estimatedCostCents: 60000, budgetStatus: "within" },
        { memberId: "m-follow", estimatedCostCents: 60000, budgetStatus: "within" },
        { memberId: "m-delegated", estimatedCostCents: 60000, budgetStatus: "within" },
      ],
      durationText: "2天1晚",
      hardConstraintStatus: "passed",
      blockingConflictIds: [],
      dataConfidence: "estimated",
      highlights: [],
      tradeoffs: [],
      risks: [],
      unknowns: [],
    };

    expect(
      canProxyPlanVote({
        plan: basePlan,
        actorMemberId: "m-org",
        targetMemberId: "m-delegated",
        memberPreferences: prefs,
      }).allowed,
    ).toBe(true);

    const overBudgetPlan: PlanSummary = {
      ...basePlan,
      memberCosts: basePlan.memberCosts.map((c) =>
        c.memberId === "m-delegated"
          ? { ...c, budgetStatus: "over" as const }
          : c,
      ),
    };
    const blocked = canProxyPlanVote({
      plan: overBudgetPlan,
      actorMemberId: "m-org",
      targetMemberId: "m-delegated",
      memberPreferences: prefs,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.sensitiveBlocked).toBe(true);

    const summary = evaluatePlanSilenceSummary({
      plan: overBudgetPlan,
      voteSummary: undefined,
      members: members.map((m) => ({
        id: m.id,
        name: m.name,
        role: m.id === "m-org" ? "organizer" : "member",
        budgetStatus: "within",
      })),
      memberPreferences: prefs,
    });
    expect(summary.awaitingSensitiveConsentMemberIds).toEqual(["m-delegated"]);
    expect(summary.silentFollowMemberIds).toEqual(["m-org", "m-follow"]);
  });
});
