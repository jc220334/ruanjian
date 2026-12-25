import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as createDecisionRoute } from "@/app/api/trips/[tripId]/governance/decisions/route";
import { PATCH as updateDecisionStatusRoute } from "@/app/api/trips/[tripId]/governance/decisions/[decisionId]/route";
import {
  DELETE as revokeDecisionRoute,
  POST as respondDecisionRoute,
} from "@/app/api/trips/[tripId]/governance/decisions/[decisionId]/respond/route";
import { PUT as setRecommendedPlanRoute } from "@/app/api/trips/[tripId]/governance/recommended-plan/route";
import {
  DELETE as revokeVoteRoute,
  POST as votePlanRoute,
} from "@/app/api/trips/[tripId]/plans/[planId]/vote/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  createMemberSession,
  removeOrLeaveDatabaseMember,
} from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  getDatabaseWorkspace,
} from "@/lib/db-services/trip-service";
import type { PlanSummary } from "@/types/trip";

const createdTripIds: string[] = [];

function req(
  url: string,
  token: string,
  method: string,
  body?: unknown,
): Request {
  return new Request(url, {
    method,
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "Content-Type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("governance, silence semantics, proxy & revoke", () => {
  it("supports 30s join with whisper budget/delegation, casual vs sensitive silence rules, proxy voting, and revocation", async () => {
    const created = await createTripInDatabase({
      title: "低参与治理测试",
      origin: "北京",
      destinationPreference: "青岛",
      expectedMemberCount: 3,
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-20T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 100000, age: 30 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: false,
    });
    createdTripIds.push(created.tripId);

    const delegated = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "小李",
      maxBudgetCents: 50000,
      participationMode: "delegated",
    });
    const follow = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "小王",
      participationMode: "follow_group",
    });

    const workspace = await getDatabaseWorkspace(
      req(
        `http://localhost/api/trips/${created.tripId}/workspace`,
        created.sessionToken,
        "GET",
      ),
      created.tripId,
    );
    expect(workspace.governance?.memberPreferences[delegated.member.memberId]).toMatchObject({
      participationMode: "delegated",
      proxyMemberId: created.memberId,
    });
    expect(workspace.governance?.memberPreferences[follow.member.memberId]).toMatchObject({
      participationMode: "follow_group",
      proxyMemberId: null,
    });

    // 1. Casual dining decision: silence = follow_group, proxy allowed, revoke allowed
    const diningRes = await createDecisionRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions`,
        created.sessionToken,
        "POST",
        {
          title: "周六晚餐",
          proposal: "船歌鱼水饺",
          category: "dining",
        },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(diningRes.status).toBe(201);
    const diningData = (await diningRes.json()) as {
      data: { decision: { id: string; domain: string } };
    };
    expect(diningData.data.decision.domain).toBe("casual");

    const proxyDining = await respondDecisionRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions/${diningData.data.decision.id}/respond`,
        created.sessionToken,
        "POST",
        {
          stance: "adopt",
          onBehalfOfMemberId: delegated.member.memberId,
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          decisionId: diningData.data.decision.id,
        }),
      },
    );
    expect(proxyDining.status).toBe(200);

    // Delegated member can revoke proxy response
    const revokeDining = await revokeDecisionRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions/${diningData.data.decision.id}/respond`,
        delegated.token,
        "DELETE",
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          decisionId: diningData.data.decision.id,
        }),
      },
    );
    expect(revokeDining.status).toBe(200);

    // Casual decision can still be adopted despite silence
    const adoptDining = await updateDecisionStatusRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions/${diningData.data.decision.id}`,
        created.sessionToken,
        "PATCH",
        { status: "adopted" },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          decisionId: diningData.data.decision.id,
        }),
      },
    );
    expect(adoptDining.status).toBe(200);

    // 2. Sensitive money decision: silence != consent & proxy blocked
    const moneyRes = await createDecisionRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions`,
        created.sessionToken,
        "POST",
        {
          title: "升级海景房",
          proposal: "人均加 150 元",
          category: "money",
          estimatedDeltaCents: 15000,
        },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(moneyRes.status).toBe(201);
    const moneyData = (await moneyRes.json()) as {
      data: { decision: { id: string; domain: string } };
    };
    expect(moneyData.data.decision.domain).toBe("sensitive");

    const blockedProxy = await respondDecisionRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions/${moneyData.data.decision.id}/respond`,
        created.sessionToken,
        "POST",
        {
          stance: "adopt",
          onBehalfOfMemberId: delegated.member.memberId,
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          decisionId: moneyData.data.decision.id,
        }),
      },
    );
    expect(blockedProxy.status).toBe(403);

    const blockedAdopt = await updateDecisionStatusRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions/${moneyData.data.decision.id}`,
        created.sessionToken,
        "PATCH",
        { status: "adopted" },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          decisionId: moneyData.data.decision.id,
        }),
      },
    );
    expect(blockedAdopt.status).toBe(409);

    // Both silent members explicitly confirm -> now adopt succeeds
    for (const tok of [delegated.token, follow.token]) {
      const ok = await respondDecisionRoute(
        req(
          `http://localhost/api/trips/${created.tripId}/governance/decisions/${moneyData.data.decision.id}/respond`,
          tok,
          "POST",
          { stance: "adopt" },
        ),
        {
          params: Promise.resolve({
            tripId: created.tripId,
            decisionId: moneyData.data.decision.id,
          }),
        },
      );
      expect(ok.status).toBe(200);
    }

    const adoptedMoney = await updateDecisionStatusRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/decisions/${moneyData.data.decision.id}`,
        created.sessionToken,
        "PATCH",
        { status: "adopted" },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          decisionId: moneyData.data.decision.id,
        }),
      },
    );
    expect(adoptedMoney.status).toBe(200);

    // 3. Plan recommendation, proxy vote (allowed vs budget-blocked), and DELETE revoke
    const safePlanId = `plan-safe-${created.tripId}`;
    const priceyPlanId = `plan-pricey-${created.tripId}`;
    const safePlan: PlanSummary = {
      id: safePlanId,
      type: "safe",
      title: "预算内方案",
      destination: "青岛",
      summary: "预算友好",
      estimatedTotalCostCents: 120000,
      estimatedPerPersonRangeCents: { min: 35000, max: 45000 },
      memberCosts: [
        { memberId: created.memberId, estimatedCostCents: 40000, budgetStatus: "within" },
        { memberId: delegated.member.memberId, estimatedCostCents: 40000, budgetStatus: "within" },
        { memberId: follow.member.memberId, estimatedCostCents: 40000, budgetStatus: "not_shared" },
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
    const priceyPlan: PlanSummary = {
      ...safePlan,
      id: priceyPlanId,
      title: "超底线方案",
      memberCosts: safePlan.memberCosts.map((c) =>
        c.memberId === delegated.member.memberId
          ? { ...c, estimatedCostCents: 75000, budgetStatus: "over" }
          : c,
      ),
    };
    await prisma.plan.createMany({
      data: [
        {
          id: safePlanId,
          tripId: created.tripId,
          type: "safe",
          title: safePlan.title,
          payloadJson: JSON.stringify(safePlan),
        },
        {
          id: priceyPlanId,
          tripId: created.tripId,
          type: "experience",
          title: priceyPlan.title,
          payloadJson: JSON.stringify(priceyPlan),
        },
      ],
    });

    const recRes = await setRecommendedPlanRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/governance/recommended-plan`,
        created.sessionToken,
        "PUT",
        { planId: safePlanId },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(recRes.status).toBe(200);

    const proxyVoteOk = await votePlanRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/plans/${safePlanId}/vote`,
        created.sessionToken,
        "POST",
        { stance: "acceptable", onBehalfOfMemberId: delegated.member.memberId },
      ),
      { params: Promise.resolve({ tripId: created.tripId, planId: safePlanId }) },
    );
    expect(proxyVoteOk.status).toBe(200);

    const proxyVoteBlocked = await votePlanRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/plans/${priceyPlanId}/vote`,
        created.sessionToken,
        "POST",
        { stance: "acceptable", onBehalfOfMemberId: delegated.member.memberId },
      ),
      { params: Promise.resolve({ tripId: created.tripId, planId: priceyPlanId }) },
    );
    expect(proxyVoteBlocked.status).toBe(403);

    const revokeVoteRes = await revokeVoteRoute(
      req(
        `http://localhost/api/trips/${created.tripId}/plans/${safePlanId}/vote`,
        delegated.token,
        "DELETE",
      ),
      { params: Promise.resolve({ tripId: created.tripId, planId: safePlanId }) },
    );
    expect(revokeVoteRes.status).toBe(200);
    const revokeData = (await revokeVoteRes.json()) as {
      data: { summary: { votes: unknown[] } };
    };
    expect(revokeData.data.summary.votes).toHaveLength(0);

    // 4. Removing a proxy member cleanly downgrades dangling delegation preferences
    const tempProxy = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "临时代理人",
    });
    await prisma.trip.update({
      where: { id: created.tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...(JSON.parse(
            (await prisma.trip.findUniqueOrThrow({ where: { id: created.tripId } })).workspaceJson,
          ) as Record<string, unknown>),
          governance: {
            recommendedPlanId: null,
            memberPreferences: {
              [delegated.member.memberId]: {
                memberId: delegated.member.memberId,
                participationMode: "delegated",
                proxyMemberId: tempProxy.member.memberId,
                updatedAt: new Date().toISOString(),
              },
            },
            quickDecisions: [],
            planVoteProxies: {},
          },
        }),
      },
    });
    await removeOrLeaveDatabaseMember({
      request: req(
        `http://localhost/api/trips/${created.tripId}/members/${tempProxy.member.memberId}`,
        created.sessionToken,
        "DELETE",
      ),
      tripId: created.tripId,
      targetMemberId: tempProxy.member.memberId,
    });
    const afterRemove = await getDatabaseWorkspace(
      req(
        `http://localhost/api/trips/${created.tripId}/workspace`,
        created.sessionToken,
        "GET",
      ),
      created.tripId,
    );
    expect(
      afterRemove.governance?.memberPreferences[delegated.member.memberId],
    ).toMatchObject({
      participationMode: "follow_group",
      proxyMemberId: null,
    });
  });
});
