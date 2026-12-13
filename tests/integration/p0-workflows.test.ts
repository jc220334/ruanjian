import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DELETE as deleteSessionRoute,
  GET as getSessionRoute,
} from "@/app/api/session/route";
import {
  GET as listTripsRoute,
  POST as createTripRoute,
} from "@/app/api/trips/route";
import { POST as generatePlansRoute } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import {
  GET as getCostsRoute,
  POST as createCostRoute,
} from "@/app/api/trips/[tripId]/costs/route";
import {
  DELETE as deleteCostRoute,
  PATCH as updateCostRoute,
} from "@/app/api/trips/[tripId]/costs/[costId]/route";
import { POST as joinTripRoute } from "@/app/api/trips/[tripId]/members/route";
import { DELETE as removeMemberRoute } from "@/app/api/trips/[tripId]/members/[memberId]/route";
import { POST as transferOrganizerRoute } from "@/app/api/trips/[tripId]/members/[memberId]/transfer/route";
import { GET as getPlansRoute } from "@/app/api/trips/[tripId]/plans/route";
import { POST as votePlanRoute } from "@/app/api/trips/[tripId]/plans/[planId]/vote/route";
import { POST as recoverSessionRoute } from "@/app/api/trips/[tripId]/session/recover/route";
import { POST as rotateRecoveryCodeRoute } from "@/app/api/trips/[tripId]/session/recovery-code/route";
import { GET as getWorkspaceRoute } from "@/app/api/trips/[tripId]/workspace/route";
import { MEMBER_SESSIONS_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { resetRecoveryRateLimitForTests } from "@/lib/security/rate-limit";
import type {
  CostLedgerResponse,
  MyTripListResponse,
  PlanList,
} from "@/types/trip";

const createdTripIds: string[] = [];

class CookieJar {
  private cookies = new Map<string, string>();

  absorb(response: Response) {
    const headersWithGetSetCookie = response.headers as Headers & {
      getSetCookie?: () => string[];
    };
    const rawCookies =
      typeof headersWithGetSetCookie.getSetCookie === "function"
        ? headersWithGetSetCookie.getSetCookie()
        : response.headers.get("set-cookie")
          ? [response.headers.get("set-cookie")!]
          : [];

    for (const raw of rawCookies) {
      const firstSegment = raw.split(";")[0] ?? "";
      const eq = firstSegment.indexOf("=");
      if (eq <= 0) continue;
      const name = firstSegment.slice(0, eq).trim();
      const value = firstSegment.slice(eq + 1).trim();
      if (!value || /Max-Age=0/i.test(raw)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }
}

function buildRequest(
  path: string,
  jar: CookieJar,
  init?: RequestInit,
): Request {
  const cookieHeader = jar.header();
  return new Request(`http://localhost${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      ...(init?.headers ?? {}),
    },
  });
}

function tripInput(title: string) {
  return {
    title,
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 3,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: { name: "发起人阿哲", maxBudgetCents: 60000 },
    sharedPreferences: ["看海"],
    initialConstraints: [],
    mustTravelTogether: false,
  };
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
  resetRecoveryRateLimitForTests();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetRecoveryRateLimitForTests();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("P0 integration workflows", () => {
  it("preserves multi-trip cookies, lists my trips, and signs out of one trip without affecting another", async () => {
    const jar = new CookieJar();

    const resA = await createTripRoute(
      buildRequest("/api/trips", jar, {
        method: "POST",
        body: JSON.stringify(tripInput("旅行A")),
      }),
    );
    expect(resA.status).toBe(201);
    jar.absorb(resA);
    const dataA = (await resA.json()) as {
      data: { tripId: string; shareToken: string; recoveryCode: string };
    };
    createdTripIds.push(dataA.data.tripId);

    const resB = await createTripRoute(
      buildRequest("/api/trips", jar, {
        method: "POST",
        body: JSON.stringify(tripInput("旅行B")),
      }),
    );
    expect(resB.status).toBe(201);
    jar.absorb(resB);
    const dataB = (await resB.json()) as {
      data: { tripId: string; shareToken: string; recoveryCode: string };
    };
    createdTripIds.push(dataB.data.tripId);

    expect(jar.get(MEMBER_SESSIONS_COOKIE)).toBeTruthy();

    const listRes = await listTripsRoute(buildRequest("/api/trips", jar));
    const listData = (await listRes.json()) as { data: MyTripListResponse };
    expect(listRes.status).toBe(200);
    expect(listData.data.trips.map((t) => t.tripId)).toEqual(
      expect.arrayContaining([dataA.data.tripId, dataB.data.tripId]),
    );

    // Sign out of trip A only
    const delRes = await deleteSessionRoute(
      buildRequest(`/api/session?tripId=${dataA.data.tripId}`, jar, {
        method: "DELETE",
      }),
    );
    expect(delRes.status).toBe(200);
    jar.absorb(delRes);

    const sessionA = await getSessionRoute(
      buildRequest(`/api/session?tripId=${dataA.data.tripId}`, jar),
    );
    expect(sessionA.status).toBe(401);

    const sessionB = await getSessionRoute(
      buildRequest(`/api/session?tripId=${dataB.data.tripId}`, jar),
    );
    expect(sessionB.status).toBe(200);

    const listAfter = await listTripsRoute(buildRequest("/api/trips", jar));
    const listAfterData = (await listAfter.json()) as {
      data: MyTripListResponse;
    };
    expect(listAfterData.data.trips.map((t) => t.tripId)).toEqual([
      dataB.data.tripId,
    ]);
  });

  it("recovers member and organizer sessions via recovery code and invalidates rotated codes", async () => {
    const orgJar = new CookieJar();
    const createRes = await createTripRoute(
      buildRequest("/api/trips", orgJar, {
        method: "POST",
        body: JSON.stringify(tripInput("恢复码测试")),
      }),
    );
    orgJar.absorb(createRes);
    const created = (await createRes.json()) as {
      data: { tripId: string; shareToken: string; recoveryCode: string };
    };
    createdTripIds.push(created.data.tripId);

    // Sign out and recover organizer session on a clean cookie jar
    await deleteSessionRoute(
      buildRequest(`/api/session?tripId=${created.data.tripId}`, orgJar, {
        method: "DELETE",
      }),
    );

    const recoveredJar = new CookieJar();
    const recoverRes = await recoverSessionRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/session/recover`,
        recoveredJar,
        {
          method: "POST",
          body: JSON.stringify({ recoveryCode: created.data.recoveryCode }),
        },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(recoverRes.status).toBe(200);
    recoveredJar.absorb(recoverRes);
    const recoverPayload = (await recoverRes.json()) as {
      data: { member: { role: string } };
    };
    expect(recoverPayload.data.member.role).toBe("organizer");

    const wsRes = await getWorkspaceRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/workspace`,
        recoveredJar,
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(wsRes.status).toBe(200);

    // Rotate recovery code -> old code must fail
    const rotateRes = await rotateRecoveryCodeRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/session/recovery-code`,
        recoveredJar,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(rotateRes.status).toBe(200);
    const rotated = (await rotateRes.json()) as {
      data: { recoveryCode: string };
    };
    expect(rotated.data.recoveryCode).not.toBe(created.data.recoveryCode);

    const oldFail = await recoverSessionRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/session/recover`,
        new CookieJar(),
        {
          method: "POST",
          body: JSON.stringify({ recoveryCode: created.data.recoveryCode }),
        },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(oldFail.status).toBe(401);

    const newOk = await recoverSessionRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/session/recover`,
        new CookieJar(),
        {
          method: "POST",
          body: JSON.stringify({ recoveryCode: rotated.data.recoveryCode }),
        },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(newOk.status).toBe(200);
  });

  it("supports member removal, cost-item protection, organizer transfer, and self-leave", async () => {
    const orgJar = new CookieJar();
    const createRes = await createTripRoute(
      buildRequest("/api/trips", orgJar, {
        method: "POST",
        body: JSON.stringify(tripInput("成员治理测试")),
      }),
    );
    orgJar.absorb(createRes);
    const created = (await createRes.json()) as {
      data: { tripId: string; shareToken: string };
    };
    createdTripIds.push(created.data.tripId);

    const m1Jar = new CookieJar();
    const join1Res = await joinTripRoute(
      buildRequest(`/api/trips/${created.data.tripId}/members`, m1Jar, {
        method: "POST",
        body: JSON.stringify({
          shareToken: created.data.shareToken,
          name: "成员一",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    m1Jar.absorb(join1Res);
    const m1 = (await join1Res.json()) as {
      data: { member: { memberId: string } };
    };

    const m2Jar = new CookieJar();
    const join2Res = await joinTripRoute(
      buildRequest(`/api/trips/${created.data.tripId}/members`, m2Jar, {
        method: "POST",
        body: JSON.stringify({
          shareToken: created.data.shareToken,
          name: "分身二",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    m2Jar.absorb(join2Res);
    const m2 = (await join2Res.json()) as {
      data: { member: { memberId: string } };
    };

    // Member 1 records a personal cost item -> blocks removal
    await createCostRoute(
      buildRequest(`/api/trips/${created.data.tripId}/costs`, m1Jar, {
        method: "POST",
        body: JSON.stringify({
          title: "个人咖啡",
          amountCents: 3000,
          scope: "personal",
          participantIds: [m1.data.member.memberId],
          payerId: m1.data.member.memberId,
          status: "paid",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );

    const blockedRemove = await removeMemberRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/members/${m1.data.member.memberId}`,
        orgJar,
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          memberId: m1.data.member.memberId,
        }),
      },
    );
    expect(blockedRemove.status).toBe(409);

    // Member 2 has no cost items -> organizer can remove them
    const removeOk = await removeMemberRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/members/${m2.data.member.memberId}`,
        orgJar,
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          memberId: m2.data.member.memberId,
        }),
      },
    );
    expect(removeOk.status).toBe(200);

    const m2SessionAfter = await getSessionRoute(
      buildRequest(`/api/session?tripId=${created.data.tripId}`, m2Jar),
    );
    expect(m2SessionAfter.status).toBe(401);

    // Transfer organizer to Member 1
    const transferRes = await transferOrganizerRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/members/${m1.data.member.memberId}/transfer`,
        orgJar,
        { method: "POST" },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          memberId: m1.data.member.memberId,
        }),
      },
    );
    expect(transferRes.status).toBe(200);

    const m1Session = await getSessionRoute(
      buildRequest(`/api/session?tripId=${created.data.tripId}`, m1Jar),
    );
    const m1SessionData = (await m1Session.json()) as {
      data: { member: { role: string } };
    };
    expect(m1SessionData.data.member.role).toBe("organizer");

    // Previous organizer is now regular member and can self-leave (has no cost items)
    const orgMemberId = (
      await (
        await getSessionRoute(
          buildRequest(`/api/session?tripId=${created.data.tripId}`, orgJar),
        )
      ).json()
    ).data.member.memberId as string;

    const selfLeaveRes = await removeMemberRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/members/${orgMemberId}`,
        orgJar,
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          memberId: orgMemberId,
        }),
      },
    );
    expect(selfLeaveRes.status).toBe(200);
    const selfLeaveData = (await selfLeaveRes.json()) as {
      data: { selfLeft: boolean };
    };
    expect(selfLeaveData.data.selfLeft).toBe(true);
  });

  it("supports 4-stance plan voting and clears stale votes when plans regenerate", async () => {
    const orgJar = new CookieJar();
    const createRes = await createTripRoute(
      buildRequest("/api/trips", orgJar, {
        method: "POST",
        body: JSON.stringify(tripInput("方案表态测试")),
      }),
    );
    orgJar.absorb(createRes);
    const created = (await createRes.json()) as {
      data: { tripId: string; shareToken: string };
    };
    createdTripIds.push(created.data.tripId);

    const mJar = new CookieJar();
    const joinRes = await joinTripRoute(
      buildRequest(`/api/trips/${created.data.tripId}/members`, mJar, {
        method: "POST",
        body: JSON.stringify({
          shareToken: created.data.shareToken,
          name: "小李",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    mJar.absorb(joinRes);

    const genRes = await generatePlansRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/ai/plans/generate`,
        orgJar,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(genRes.status).toBe(200);

    const plansRes = await getPlansRoute(
      buildRequest(`/api/trips/${created.data.tripId}/plans`, orgJar),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    const plansData = (await plansRes.json()) as { data: PlanList };
    const safePlan = plansData.data.plans.find((p) => p.type === "safe")!;

    // Reject without comment -> 400
    const badVote = await votePlanRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/plans/${safePlan.id}/vote`,
        mJar,
        {
          method: "POST",
          body: JSON.stringify({ stance: "reject" }),
        },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId, planId: safePlan.id }) },
    );
    expect(badVote.status).toBe(400);

    await votePlanRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/plans/${safePlan.id}/vote`,
        orgJar,
        {
          method: "POST",
          body: JSON.stringify({ stance: "love" }),
        },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId, planId: safePlan.id }) },
    );

    await votePlanRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/plans/${safePlan.id}/vote`,
        mJar,
        {
          method: "POST",
          body: JSON.stringify({ stance: "reject", comment: "太远了" }),
        },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId, planId: safePlan.id }) },
    );

    const plansAfterVote = await getPlansRoute(
      buildRequest(`/api/trips/${created.data.tripId}/plans`, mJar),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    const votedList = (await plansAfterVote.json()) as { data: PlanList };
    const summary = votedList.data.votesByPlanId?.[safePlan.id];
    expect(summary?.counts).toEqual({
      love: 1,
      acceptable: 0,
      reluctant: 0,
      reject: 1,
    });
    expect(summary?.myVote?.stance).toBe("reject");
    expect(summary?.myVote?.comment).toBe("太远了");

    // Regenerating plans clears stale votes
    await generatePlansRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/ai/plans/generate`,
        orgJar,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    const plansAfterRegen = await getPlansRoute(
      buildRequest(`/api/trips/${created.data.tripId}/plans`, orgJar),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    const regenList = (await plansAfterRegen.json()) as { data: PlanList };
    expect(regenList.data.votesByPlanId?.[safePlan.id]?.votes).toHaveLength(0);
  });

  it("lets regular members log self-paid shared costs and computes AA settlement transfers while preserving privacy", async () => {
    const orgJar = new CookieJar();
    const createRes = await createTripRoute(
      buildRequest("/api/trips", orgJar, {
        method: "POST",
        body: JSON.stringify(tripInput("AA结算测试")),
      }),
    );
    orgJar.absorb(createRes);
    const created = (await createRes.json()) as {
      data: { tripId: string; shareToken: string };
    };
    createdTripIds.push(created.data.tripId);

    const orgId = (
      await (
        await getSessionRoute(
          buildRequest(`/api/session?tripId=${created.data.tripId}`, orgJar),
        )
      ).json()
    ).data.member.memberId as string;

    const mJar = new CookieJar();
    const joinRes = await joinTripRoute(
      buildRequest(`/api/trips/${created.data.tripId}/members`, mJar, {
        method: "POST",
        body: JSON.stringify({
          shareToken: created.data.shareToken,
          name: "小王",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    mJar.absorb(joinRes);
    const mData = (await joinRes.json()) as {
      data: { member: { memberId: string } };
    };
    const memberId = mData.data.member.memberId;

    // Member cannot create shared cost paid by someone else
    const forbiddenShared = await createCostRoute(
      buildRequest(`/api/trips/${created.data.tripId}/costs`, mJar, {
        method: "POST",
        body: JSON.stringify({
          title: "他人垫付晚餐",
          amountCents: 20000,
          scope: "shared",
          participantIds: [orgId, memberId],
          payerId: orgId,
          status: "paid",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(forbiddenShared.status).toBe(403);

    // Member CAN create shared cost paid by themselves
    const memberShared = await createCostRoute(
      buildRequest(`/api/trips/${created.data.tripId}/costs`, mJar, {
        method: "POST",
        body: JSON.stringify({
          title: "海鲜晚餐",
          amountCents: 20000,
          scope: "shared",
          participantIds: [orgId, memberId],
          payerId: memberId,
          status: "paid",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    expect(memberShared.status).toBe(201);
    const memberCostId = (await memberShared.json()).data.item.id as string;

    // Member can update their own paid shared cost
    const patchRes = await updateCostRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/costs/${memberCostId}`,
        mJar,
        {
          method: "PATCH",
          body: JSON.stringify({ amountCents: 30000 }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          costId: memberCostId,
        }),
      },
    );
    expect(patchRes.status).toBe(200);

    // Organizer records a shared cost and member records a private personal cost
    const orgShared = await createCostRoute(
      buildRequest(`/api/trips/${created.data.tripId}/costs`, orgJar, {
        method: "POST",
        body: JSON.stringify({
          title: "民宿订金",
          amountCents: 50000,
          scope: "shared",
          participantIds: [orgId, memberId],
          payerId: orgId,
          status: "paid",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    const orgCostId = (await orgShared.json()).data.item.id as string;

    // Member cannot mutate organizer-paid shared cost
    const memberPatchOrg = await updateCostRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/costs/${orgCostId}`,
        mJar,
        {
          method: "PATCH",
          body: JSON.stringify({ amountCents: 100 }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          costId: orgCostId,
        }),
      },
    );
    expect(memberPatchOrg.status).toBe(403);

    await createCostRoute(
      buildRequest(`/api/trips/${created.data.tripId}/costs`, mJar, {
        method: "POST",
        body: JSON.stringify({
          title: "私人纪念品",
          amountCents: 9900,
          scope: "personal",
          participantIds: [memberId],
          payerId: memberId,
          status: "paid",
        }),
      }),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );

    // Organizer fetches ledger: sees settlement transfer (member -> organizer 10000 cents)
    // and does NOT see member's personal item or budget ceiling
    const ledgerRes = await getCostsRoute(
      buildRequest(`/api/trips/${created.data.tripId}/costs`, orgJar),
      { params: Promise.resolve({ tripId: created.data.tripId }) },
    );
    const ledger = (await ledgerRes.json()) as { data: CostLedgerResponse };
    expect(ledger.data.items.some((i) => i.title === "私人纪念品")).toBe(false);
    expect(
      ledger.data.memberBudgets.find((b) => b.memberId === memberId)
        ?.isRedactedForViewer,
    ).toBe(true);
    expect(ledger.data.settlement?.settledTotalCents).toBe(80000);
    expect(ledger.data.settlement?.transfers).toEqual([
      { fromMemberId: memberId, toMemberId: orgId, amountCents: 10000 },
    ]);

    // Member can delete their own shared cost
    const delCost = await deleteCostRoute(
      buildRequest(
        `/api/trips/${created.data.tripId}/costs/${memberCostId}`,
        mJar,
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          tripId: created.data.tripId,
          costId: memberCostId,
        }),
      },
    );
    expect(delCost.status).toBe(200);
  });
});
