import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as generatePlansRoute } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import { POST as finalizePlanRoute } from "@/app/api/trips/[tripId]/plans/[planId]/finalize/route";
import { POST as selectPlanRoute } from "@/app/api/trips/[tripId]/plans/[planId]/select/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  getDatabaseFinalPlan,
  getDatabasePlans,
} from "@/lib/db-services/plan-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  init?: RequestInit,
): Request {
  return new Request(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "Content-Type": "application/json",
    },
  });
}

async function createTripFixture() {
  const created = await createTripInDatabase({
    title: "B2-04最终行程测试",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: {
      name: "测试发起人",
      maxBudgetCents: 120000,
    },
    sharedPreferences: ["海边", "轻松"],
    initialConstraints: [],
    mustTravelTogether: false,
  });
  createdTripIds.push(created.tripId);
  return created;
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("B2-03 / B2-04 candidate persistence and finalization", () => {
  it("persists AI candidates, finalizes the safe plan, and publishes it", async () => {
    const created = await createTripFixture();
    const generateRequest = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/ai/plans/generate`,
      created.sessionToken,
      { method: "POST" },
    );
    const generateResponse = await generatePlansRoute(generateRequest, {
      params: Promise.resolve({ tripId: created.tripId }),
    });
    const generated = (await generateResponse.json()) as {
      data: { savedToCandidates: boolean };
    };

    expect(generateResponse.status).toBe(200);
    expect(generated.data.savedToCandidates).toBe(true);

    const candidates = await getDatabasePlans({
      request: generateRequest,
      tripId: created.tripId,
    });
    expect(candidates.plans).toHaveLength(3);
    const safePlan = candidates.plans.find((plan) => plan.type === "safe");
    expect(safePlan).toBeDefined();

    const finalizeResponse = await finalizePlanRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/plans/${safePlan!.id}/finalize`,
        created.sessionToken,
        {
          method: "POST",
          body: JSON.stringify({ baseVersion: 0 }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          planId: safePlan!.id,
        }),
      },
    );
    const finalized = (await finalizeResponse.json()) as {
      data: {
        savedToPlan: boolean;
        autoPublished: boolean;
        finalizationId: string;
        finalPlan: {
          sharedSegments: unknown[];
          costItems: unknown[];
          totals: { teamTotalCents: number };
        };
      };
    };

    expect(finalizeResponse.status).toBe(200);
    expect(finalized.data.savedToPlan).toBe(true);
    expect(finalized.data.autoPublished).toBe(false);
    expect(finalized.data.finalizationId).toBeTruthy();
    expect(finalized.data.finalPlan.sharedSegments.length).toBeGreaterThan(0);
    expect(finalized.data.finalPlan.costItems.length).toBeGreaterThan(0);

    const savedPlan = await prisma.plan.findUnique({
      where: { id: safePlan!.id },
    });
    expect(savedPlan?.finalPayloadJson).not.toBeNull();

    const selectResponse = await selectPlanRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/plans/${safePlan!.id}/select`,
        created.sessionToken,
        {
          method: "POST",
          body: JSON.stringify({
            selectedByMemberId: created.memberId,
            userConfirmed: true,
            baseVersion: 0,
            finalizationId: finalized.data.finalizationId,
          }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          planId: safePlan!.id,
        }),
      },
    );
    expect(selectResponse.status).toBe(200);

    const finalPlan = await getDatabaseFinalPlan({
      request: generateRequest,
      tripId: created.tripId,
    });
    expect(finalPlan.planId).toBe(safePlan!.id);
    expect(finalPlan.version).toBe(1);
    expect(finalPlan.sharedSegments.length).toBeGreaterThan(0);
  });

  it("rejects a stale base version before saving a final itinerary", async () => {
    const created = await createTripFixture();
    const firstGeneration = await generatePlansRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/ai/plans/generate`,
        created.sessionToken,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(firstGeneration.status).toBe(200);
    const firstPlan = await prisma.plan.findFirst({
      where: { tripId: created.tripId },
      orderBy: { createdAt: "asc" },
    });
    expect(firstPlan).not.toBeNull();

    const response = await finalizePlanRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/plans/${firstPlan!.id}/finalize`,
        created.sessionToken,
        {
          method: "POST",
          body: JSON.stringify({ baseVersion: 9 }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          planId: firstPlan!.id,
        }),
      },
    );
    const payload = (await response.json()) as {
      error: { code: string };
    };
    expect(response.status).toBe(409);
    expect(payload.error.code).toBe("VERSION_CONFLICT");
  });

  it("reorders map wishlist places by opening hours instead of click order", async () => {
    const created = await createTripFixture();
    const generatedResponse = await generatePlansRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/ai/plans/generate`,
        created.sessionToken,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(generatedResponse.status).toBe(200);
    const safePlan = await prisma.plan.findFirst({
      where: { tripId: created.tripId, type: "safe" },
    });
    expect(safePlan).not.toBeNull();

    const finalizeResponse = await finalizePlanRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/plans/${safePlan!.id}/finalize`,
        created.sessionToken,
        {
          method: "POST",
          body: JSON.stringify({
            baseVersion: 0,
            selectedPlaces: [
              {
                name: "周日闭馆博物馆",
                address: "青岛市市南区演示路1号",
                latitude: 36.064,
                longitude: 120.38,
                openingHours: "周一至周六 09:00-17:00（周日闭馆）",
                ticketPriceCents: 0,
              },
              {
                name: "晚场街区",
                address: "青岛市市南区演示路2号",
                latitude: 36.07,
                longitude: 120.39,
                openingHours: "17:00-22:00",
                ticketPriceCents: 0,
              },
            ],
          }),
        },
      ),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          planId: safePlan!.id,
        }),
      },
    );
    const payload = (await finalizeResponse.json()) as {
      data: {
        finalPlan: {
          sharedSegments: Array<{
            title: string;
            startAt: string;
            endAt: string;
          }>;
        };
      };
    };

    expect(finalizeResponse.status).toBe(200);
    expect(payload.data.finalPlan.sharedSegments.map((item) => item.title)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("周日闭馆博物馆"),
        expect.stringContaining("晚场街区"),
      ]),
    );
    expect(payload.data.finalPlan.sharedSegments[0].title).toContain(
      "周日闭馆博物馆",
    );
    expect(payload.data.finalPlan.sharedSegments[0].title).toContain(
      "避开次日闭馆",
    );
    expect(payload.data.finalPlan.sharedSegments[0].startAt).toContain(
      "2026-12-19T",
    );
  });

  it("uses the city and places selected on the map when generating candidates", async () => {
    const created = await createTripFixture();
    const response = await generatePlansRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/ai/plans/generate`,
        created.sessionToken,
        {
          method: "POST",
          body: JSON.stringify({
            selectedRegion: "成都",
            selectedPlaces: [
              {
                name: "成都武侯祠博物馆",
                address: "四川省成都市武侯区武侯祠大街231号",
                city: "成都",
                latitude: 30.65,
                longitude: 104.05,
              },
              {
                name: "晚场街区",
                address: "四川省成都市锦江区",
                city: "成都",
                latitude: 30.657,
                longitude: 104.081,
                openingHours: "17:00-22:00",
              },
            ],
          }),
        },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const payload = (await response.json()) as {
      data: {
        plans: Array<{ destination: string; visitOrder?: string[] }>;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.plans).toHaveLength(3);
    expect(
      payload.data.plans.every((plan) => plan.destination === "成都"),
    ).toBe(true);
    expect(
      payload.data.plans.every(
        (plan) => plan.visitOrder?.length === 2,
      ),
    ).toBe(true);
    const safePlan = payload.data.plans.find(
      (plan) => plan.destination === "成都" && plan.visitOrder?.[0],
    );
    expect(safePlan?.visitOrder).toContain("成都武侯祠博物馆");
    expect(safePlan?.visitOrder).toContain("晚场街区");
  });
});
