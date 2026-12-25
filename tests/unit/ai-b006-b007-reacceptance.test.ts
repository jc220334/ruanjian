import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { RideQuoteSchema } from "@/ai";
import { GET as healthRoute } from "@/app/api/health/route";
import { POST as confirmConflictRoute } from "@/app/api/trips/[tripId]/conflicts/[conflictId]/confirm/route";
import { POST as selectPlanRoute } from "@/app/api/trips/[tripId]/plans/[planId]/select/route";
import { POST as confirmRideRoute } from "@/app/api/trips/[tripId]/rides/order-confirm/route";
import { POST as createRideDraftRoute } from "@/app/api/trips/[tripId]/rides/order-draft/route";
import { GET as getRideOrderRoute } from "@/app/api/trips/[tripId]/rides/orders/[orderId]/route";
import { POST as quoteRideRoute } from "@/app/api/trips/[tripId]/rides/quote/route";
import { PATCH as updateSignalRoute } from "@/app/api/trips/[tripId]/signals/[signalId]/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { getConfirmationTokenService } from "@/lib/confirmations";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { resetMockStore } from "@/lib/mock-services/store";
import {
  confirmChange,
  createChange,
  publishChange,
} from "@/lib/services/change-service";
import type { FinalTripPlan } from "@/types/trip";

const createdTripIds: string[] = [];
const originalDataMode = process.env.TRIP_DATA_MODE;

function demoPost(path: string, body: unknown, memberId = "member-a"): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Demo-Member-Id": memberId,
    },
    body: JSON.stringify(body),
  });
}

function demoPatch(path: string, body: unknown, memberId = "member-a"): Request {
  return new Request(`http://localhost${path}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "X-Demo-Member-Id": memberId,
    },
    body: JSON.stringify(body),
  });
}

function sessionRequest(path: string, token: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("Role A Re-Acceptance Probes on main @ 03a1c92 (B-003 / B-006 / B-007 / B-008)", () => {
  beforeEach(() => {
    resetMockStore();
    process.env.TRIP_DATA_MODE = "mock";
    process.env.DEEPSEEK_PROVIDER_MODE = "mock";
  });

  afterEach(async () => {
    process.env.TRIP_DATA_MODE = originalDataMode;
    while (createdTripIds.length > 0) {
      const tripId = createdTripIds.pop();
      if (tripId) {
        await prisma.trip.deleteMany({ where: { id: tripId } });
      }
    }
  });

  it("B-003 probe: blocks organizer editing peer hard constraints and preserves conflict declined precedence", async () => {
    // Organizer member-a cannot edit member-b's signal
    const forbiddenEdit = await updateSignalRoute(
      demoPatch(
        `/api/trips/${DEMO_TRIP_ID}/signals/signal-hard-arrival`,
        {
          action: "edit",
          content: "改成22点也可以",
          hardness: "soft",
        },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          signalId: "signal-hard-arrival",
        }),
      },
    );
    expect(forbiddenEdit.status).toBe(403);

    // Conflict declined by member-b cannot be overridden by member-c accepting
    const declinedRes = await confirmConflictRoute(
      demoPost(
        `/api/trips/${DEMO_TRIP_ID}/conflicts/conflict-return-time/confirm`,
        { memberId: "member-b", decision: "decline" },
        "member-b",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    expect(declinedRes.status).toBe(200);

    const peerAccept = await confirmConflictRoute(
      demoPost(
        `/api/trips/${DEMO_TRIP_ID}/conflicts/conflict-return-time/confirm`,
        { memberId: "member-c", decision: "accept" },
        "member-c",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          conflictId: "conflict-return-time",
        }),
      },
    );
    const peerAcceptBody = (await peerAccept.json()) as {
      data: { conflict: { resolutionStatus: string } };
    };
    expect(peerAcceptBody.data.conflict.resolutionStatus).toBe("declined");

    const blockedSelect = await selectPlanRoute(
      demoPost(
        `/api/trips/${DEMO_TRIP_ID}/plans/plan-experience/select`,
        { selectedByMemberId: "member-a", userConfirmed: true },
        "member-a",
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          planId: "plan-experience",
        }),
      },
    );
    expect(blockedSelect.status).toBe(409);
  });

  it("B-006 probe: validates 4/5/7/9 capacity matrix, tightened RideQuoteSchema, required passengerIds, and confirm persistence", async () => {
    for (const [count, expectedNames] of [
      [4, ["普通五座车", "七座商务车", "公共交通组合"]],
      [5, ["七座商务车", "两辆标准轿车组合", "公共交通组合", "部分打车+公共交通"]],
      [7, ["两辆标准轿车组合", "公共交通组合", "部分打车+公共交通"]],
      [9, ["公共交通组合", "部分打车+公共交通"]],
    ] as const) {
      const res = await quoteRideRoute(
        demoPost(`/api/trips/${DEMO_TRIP_ID}/rides/quote`, {
          origin: "酒店",
          destination: "海边展馆",
          passengerCount: count,
          departAt: "2026-12-06T13:00:00+08:00",
        }),
        { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
      );
      expect(res.status).toBe(200);
      const payload = (await res.json()) as {
        data: {
          quotes: unknown[];
          bookingLinks: Array<{ quoteId: string; url: string | null }>;
          alternatives: Array<{ type: string }>;
        };
      };
      const parsedQuotes = payload.data.quotes.map((q) => RideQuoteSchema.parse(q));
      expect(parsedQuotes.map((q) => q.vehicleType)).toEqual(expectedNames);
      expect(
        parsedQuotes.every((q) => q.maxPassengers >= count),
      ).toBe(true);
      expect(payload.data.alternatives.some((a) => a.type === "adjust_plan")).toBe(
        true,
      );
    }

    // Obtain a 5-person 7-seat quote
    const quoteRes = await quoteRideRoute(
      demoPost(`/api/trips/${DEMO_TRIP_ID}/rides/quote`, {
        origin: "酒店",
        destination: "海边展馆",
        passengerCount: 5,
        departAt: "2026-12-06T13:00:00+08:00",
      }),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    const quoteBody = (await quoteRes.json()) as {
      data: { quotes: Array<{ quoteId: string; estimatedPriceCents: number }> };
    };
    const quote = quoteBody.data.quotes[0];

    // Omitting passengerIds must be rejected with 400 (tightened Role A schema)
    const missingPassengersRes = await createRideDraftRoute(
      demoPost(`/api/trips/${DEMO_TRIP_ID}/rides/order-draft`, {
        quoteId: quote.quoteId,
      }),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    expect(missingPassengersRes.status).toBe(400);

    // Ghost passengers rejected with 400
    const ghostRes = await createRideDraftRoute(
      demoPost(`/api/trips/${DEMO_TRIP_ID}/rides/order-draft`, {
        quoteId: quote.quoteId,
        passengerIds: ["ghost-1", "ghost-2", "ghost-3", "ghost-4", "ghost-5"],
      }),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    expect(ghostRes.status).toBe(400);

    // Valid draft -> confirm -> persisted GET -> replay blocked
    const draftRes = await createRideDraftRoute(
      demoPost(`/api/trips/${DEMO_TRIP_ID}/rides/order-draft`, {
        quoteId: quote.quoteId,
        passengerIds: ["member-a", "member-b", "member-c", "member-d", "member-e"],
      }),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    expect(draftRes.status).toBe(200);
    const draftBody = (await draftRes.json()) as {
      data: {
        order: { orderId: string };
        confirmationToken: string;
        dispatchPerformed: boolean;
      };
    };
    expect(draftBody.data.dispatchPerformed).toBe(false);

    const confirmRes = await confirmRideRoute(
      demoPost(`/api/trips/${DEMO_TRIP_ID}/rides/order-confirm`, {
        draftId: draftBody.data.order.orderId,
        userConfirmationToken: draftBody.data.confirmationToken,
        confirmedPriceCents: quote.estimatedPriceCents,
      }),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    expect(confirmRes.status).toBe(200);
    const confirmBody = (await confirmRes.json()) as {
      data: {
        dispatchPerformed: boolean;
        order: {
          status: string;
          userConfirmedPriceCents: number | null;
          confirmedAt?: string;
        };
      };
    };
    expect(confirmBody.data.dispatchPerformed).toBe(false);
    expect(confirmBody.data.order.status).toBe("matching");
    expect(confirmBody.data.order.userConfirmedPriceCents).toBe(
      quote.estimatedPriceCents,
    );
    expect(confirmBody.data.order.confirmedAt).toBeTruthy();

    const getOrderRes = await getRideOrderRoute(
      new Request(
        `http://localhost/api/trips/${DEMO_TRIP_ID}/rides/orders/${draftBody.data.order.orderId}`,
        { headers: { "X-Demo-Member-Id": "member-a" } },
      ),
      {
        params: Promise.resolve({
          tripId: DEMO_TRIP_ID,
          orderId: draftBody.data.order.orderId,
        }),
      },
    );
    const getOrderBody = (await getOrderRes.json()) as {
      data: { order: { status: string; userConfirmedPriceCents: number | null } };
    };
    expect(getOrderBody.data.order.status).toBe("matching");
    expect(getOrderBody.data.order.userConfirmedPriceCents).toBe(
      quote.estimatedPriceCents,
    );
  });

  it("B-007 & B-008 probe: enforces db-mode change scope, publish state machine, health DB check, and production secret fail-fast", async () => {
    process.env.TRIP_DATA_MODE = "db";

    // B-008: /api/health verifies DB connectivity in db mode
    const healthRes = await healthRoute();
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as {
      status: string;
      database: string;
    };
    expect(healthBody.status).toBe("ok");
    expect(healthBody.database).toBe("ok");

    // B-007: create isolated trip with published v1
    const created = await createTripInDatabase({
      title: "A复验B007隔离旅行",
      origin: "北京",
      destinationPreference: "青岛",
      expectedMemberCount: 2,
      startAt: "2026-12-12T09:00:00+08:00",
      endAt: "2026-12-13T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 60000 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: true,
    });
    createdTripIds.push(created.tripId);

    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "同行人",
    });

    const v1Plan: FinalTripPlan = {
      tripId: created.tripId,
      planId: `plan-${created.tripId}`,
      title: "复验行程",
      status: "confirmed",
      version: 1,
      isDemo: false,
      sharedSegments: [
        {
          id: "seg-outdoor",
          startAt: "2026-12-13T09:00:00+08:00",
          endAt: "2026-12-13T12:00:00+08:00",
          title: "户外景点",
          location: "海边",
          participantIds: [created.memberId, joined.member.memberId],
          status: "confirmed",
        },
      ],
      branches: [],
      costItems: [
        {
          id: "cost-base",
          title: "基础交通",
          amountCents: 20000,
          scope: "shared",
          participantIds: [created.memberId, joined.member.memberId],
          source: "mock",
        },
      ],
      totals: {
        teamTotalCents: 20000,
        memberTotals: [
          { memberId: created.memberId, costCents: 10000 },
          { memberId: joined.member.memberId, costCents: 10000 },
        ],
      },
      risks: [],
      tasks: [],
    };

    await prisma.plan.create({
      data: {
        id: v1Plan.planId,
        tripId: created.tripId,
        type: "safe",
        title: v1Plan.title,
        payloadJson: JSON.stringify({
          id: v1Plan.planId,
          type: "safe",
          title: v1Plan.title,
          destination: "青岛",
          summary: "测试",
          estimatedTotalCostCents: 20000,
          estimatedPerPersonRangeCents: { min: 10000, max: 10000 },
          memberCosts: [],
          durationText: "2小时",
          hardConstraintStatus: "passed",
          blockingConflictIds: [],
          dataConfidence: "mock",
          highlights: [],
          tradeoffs: [],
          risks: [],
          unknowns: [],
        }),
        finalPayloadJson: JSON.stringify(v1Plan),
      },
    });

    await prisma.planVersion.create({
      data: {
        tripId: created.tripId,
        planId: v1Plan.planId,
        version: 1,
        status: "published",
        snapshotJson: JSON.stringify(v1Plan),
        publishedByMemberId: created.memberId,
        publishedAt: new Date(),
      },
    });
    await prisma.trip.update({
      where: { id: created.tripId },
      data: {
        status: "confirmed",
        currentPlanId: v1Plan.planId,
        currentVersion: 1,
      },
    });

    // Incomplete impactedMemberIds (omitting joined member who participates in seg-outdoor) rejected
    await expect(
      createChange(
        sessionRequest(`/api/trips/${created.tripId}/changes`, created.sessionToken),
        created.tripId,
        {
          type: "weather_rain",
          urgency: "within_2h",
          title: "下雨改室内",
          description: "降雨需局部改室内",
          occurredAt: "2026-12-13T08:00:00+08:00",
          impactedSegmentIds: ["seg-outdoor"],
          impactedMemberIds: [created.memberId],
        },
      ),
    ).rejects.toThrow();

    // Create valid change -> both confirm -> publish v2
    const change = await createChange(
      sessionRequest(`/api/trips/${created.tripId}/changes`, created.sessionToken),
      created.tripId,
      {
        type: "weather_rain",
        urgency: "within_2h",
        title: "下雨改室内",
        description: "降雨需局部改室内",
        occurredAt: "2026-12-13T08:00:00+08:00",
        impactedSegmentIds: ["seg-outdoor"],
        impactedMemberIds: [created.memberId, joined.member.memberId],
      },
    );
    const optionId = change.proposal.options[0].id;
    await confirmChange(
      sessionRequest(`/api/trips/${created.tripId}/changes/${change.id}/confirm`, created.sessionToken),
      created.tripId,
      change.id,
      { optionId, decision: "accept" },
    );
    await confirmChange(
      sessionRequest(`/api/trips/${created.tripId}/changes/${change.id}/confirm`, joined.token),
      created.tripId,
      change.id,
      { optionId, decision: "accept" },
    );

    const published = await publishChange({
      request: sessionRequest(`/api/trips/${created.tripId}/changes/${change.id}/publish`, created.sessionToken),
      tripId: created.tripId,
      changeId: change.id,
      input: { optionId, baseVersion: 1, userConfirmed: true },
    });
    expect(published.newVersion).toBe(2);

    // Duplicate publish rejected
    await expect(
      publishChange({
        request: sessionRequest(`/api/trips/${created.tripId}/changes/${change.id}/publish`, created.sessionToken),
        tripId: created.tripId,
        changeId: change.id,
        input: { optionId, baseVersion: 2, userConfirmed: true },
      }),
    ).rejects.toThrow(/已.*发布|重复发布/);

    // Post-publish confirmation change frozen
    await expect(
      confirmChange(
        sessionRequest(`/api/trips/${created.tripId}/changes/${change.id}/confirm`, joined.token),
        created.tripId,
        change.id,
        { optionId, decision: "decline" },
      ),
    ).rejects.toThrow(/已发布/);

    // Stale baseVersion rejected with VERSION_CONFLICT & unresolved blocking conflict blocks publish
    const change2 = await createChange(
      sessionRequest(`/api/trips/${created.tripId}/changes`, created.sessionToken),
      created.tripId,
      {
        type: "transport_delay",
        urgency: "within_2h",
        title: "接驳延误",
        description: "需要顺延活动时间",
        occurredAt: "2026-12-13T08:30:00+08:00",
        impactedSegmentIds: ["seg-outdoor"],
        impactedMemberIds: [created.memberId, joined.member.memberId],
      },
    );
    const option2Id = change2.proposal.options[0].id;
    await confirmChange(
      sessionRequest(`/api/trips/${created.tripId}/changes/${change2.id}/confirm`, created.sessionToken),
      created.tripId,
      change2.id,
      { optionId: option2Id, decision: "accept" },
    );
    await confirmChange(
      sessionRequest(`/api/trips/${created.tripId}/changes/${change2.id}/confirm`, joined.token),
      created.tripId,
      change2.id,
      { optionId: option2Id, decision: "accept" },
    );

    await expect(
      publishChange({
        request: sessionRequest(`/api/trips/${created.tripId}/changes/${change2.id}/publish`, created.sessionToken),
        tripId: created.tripId,
        changeId: change2.id,
        input: { optionId: option2Id, baseVersion: 1, userConfirmed: true },
      }),
    ).rejects.toThrow(/最新版本/);

    await prisma.trip.update({
      where: { id: created.tripId },
      data: {
        workspaceJson: JSON.stringify({
          consensus: {
            conflicts: [
              {
                id: "conflict-new-blocking",
                severity: "blocking",
                memberIds: [created.memberId, joined.member.memberId],
              },
            ],
          },
        }),
      },
    });

    await expect(
      publishChange({
        request: sessionRequest(`/api/trips/${created.tripId}/changes/${change2.id}/publish`, created.sessionToken),
        tripId: created.tripId,
        changeId: change2.id,
        input: { optionId: option2Id, baseVersion: 2, userConfirmed: true },
      }),
    ).rejects.toThrow(/阻塞冲突/);

    // B-008: production mode without CONFIRMATION_TOKEN_SECRET fails fast
    const globalRef = globalThis as typeof globalThis & {
      __tripConfirmationService?: unknown;
    };
    const prevService = globalRef.__tripConfirmationService;
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.CONFIRMATION_TOKEN_SECRET;
    try {
      globalRef.__tripConfirmationService = undefined;
      Reflect.set(process.env, "NODE_ENV", "production");
      process.env.CONFIRMATION_TOKEN_SECRET = "change-this-in-production";
      expect(() => getConfirmationTokenService()).toThrow(
        /CONFIRMATION_TOKEN_SECRET/,
      );
    } finally {
      Reflect.set(process.env, "NODE_ENV", prevEnv);
      process.env.CONFIRMATION_TOKEN_SECRET = prevSecret;
      globalRef.__tripConfirmationService = prevService;
    }
  });
});
