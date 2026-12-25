import { afterEach, describe, expect, it, vi } from "vitest";

import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { GET as liveEventsRoute } from "@/app/api/trips/[tripId]/events/route";
import { prisma } from "@/lib/db";
import {
  createMemberSession,
  getActiveMemberContext,
  getCurrentMember,
} from "@/lib/db-services/member-service";
import {
  getDatabaseFinalPlan,
  getDatabasePlans,
  publishDatabasePlan,
} from "@/lib/db-services/plan-service";
import {
  cacheMapRoute,
  consumeMapQuota,
  getCachedMapRoutePersistent,
  resetMapAccessStateForTests,
} from "@/lib/maps/map-access";
import {
  resetBaiduWeatherDistrictCacheForTests,
  resolveBaiduWeatherDistrictId,
} from "@/lib/providers";
import {
  createTripInDatabase,
  getDatabaseWorkspace,
  getInvitePreview,
} from "@/lib/db-services/trip-service";
import {
  getActiveLiveSyncSubscriberCount,
  getLiveSyncSnapshot,
  notifyTripLiveSync,
} from "@/lib/services/live-sync-service";
import type {
  FinalTripPlan,
  PlanSummary,
} from "@/types/trip";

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
    },
  });
}

async function createTripFixture() {
  const created = await createTripInDatabase({
    title: "B-003集成测试旅行",
    origin: "北京",
    destinationPreference: "海边",
    expectedMemberCount: 2,
    startAt: "2026-12-12T09:00:00+08:00",
    endAt: "2026-12-13T20:00:00+08:00",
    organizer: {
      name: "组织者",
      maxBudgetCents: 80000,
    },
    sharedPreferences: ["轻松"],
    initialConstraints: [],
    mustTravelTogether: false,
  });

  createdTripIds.push(created.tripId);
  return created;
}

function buildPlanFixture(params: {
  tripId: string;
  organizerId: string;
  planId: string;
}): {
  planId: string;
  summary: PlanSummary;
  finalPlan: FinalTripPlan;
} {
  return {
    planId: params.planId,
    summary: {
      id: params.planId,
      type: "safe",
      title: "测试稳妥方案",
      destination: "测试目的地",
      summary: "用于B-003版本发布测试",
      estimatedTotalCostCents: 60000,
      estimatedPerPersonRangeCents: {
        min: 30000,
        max: 30000,
      },
      memberCosts: [
        {
          memberId: params.organizerId,
          estimatedCostCents: 30000,
          budgetStatus: "within",
        },
      ],
      durationText: "高铁往返约2小时",
      hardConstraintStatus: "passed",
      blockingConflictIds: [],
      dataConfidence: "mock",
      highlights: ["测试"],
      tradeoffs: [],
      risks: [],
      unknowns: [],
    },
    finalPlan: {
      tripId: params.tripId,
      planId: params.planId,
      title: "测试最终行程",
      status: "confirmed",
      version: 1,
      isDemo: false,
      sharedSegments: [
        {
          id: "segment-test",
          startAt: "2026-12-12T09:00:00+08:00",
          endAt: "2026-12-12T10:00:00+08:00",
          title: "测试共同行程",
          location: "测试地点",
          participantIds: [params.organizerId],
          status: "planned",
        },
      ],
      branches: [],
      costItems: [
        {
          id: "cost-test",
          title: "测试费用",
          amountCents: 30000,
          scope: "personal",
          participantIds: [params.organizerId],
          source: "mock",
        },
      ],
      totals: {
        teamTotalCents: 30000,
        memberTotals: [
          {
            memberId: params.organizerId,
            costCents: 30000,
          },
        ],
      },
      risks: [],
      tasks: [],
    },
  };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
  resetBaiduWeatherDistrictCacheForTests();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: {
        id: { in: createdTripIds.splice(0) },
      },
    });
  }
});

describe("B-003 database workflow", () => {
  it("creates an organizer session and returns a safe invite preview", async () => {
    const created = await createTripFixture();
    const preview = await getInvitePreview(
      created.tripId,
      created.shareToken,
    );

    expect(preview).toMatchObject({
      tripId: created.tripId,
      title: "B-003集成测试旅行",
      organizerName: "组织者",
      isDemo: false,
    });
    expect(preview).not.toHaveProperty("members");
    expect(preview).not.toHaveProperty("budget");
  });

  it("joins a trip once and restores the member from the session cookie", async () => {
    const created = await createTripFixture();
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "成员甲",
    });
    const request = requestWithToken(
      `http://localhost/api/session?tripId=${created.tripId}`,
      joined.token,
    );

    const member = await getCurrentMember(request, created.tripId);
    expect(member.name).toBe("成员甲");
    expect(member.role).toBe("member");

    const count = await prisma.member.count({
      where: {
        tripId: created.tripId,
        name: "成员甲",
      },
    });
    expect(count).toBe(1);
  });

  it("rejects an invalid or cross-trip session", async () => {
    const first = await createTripFixture();
    const second = await createTripFixture();
    const request = requestWithToken(
      `http://localhost/api/trips/${second.tripId}/workspace`,
      first.sessionToken,
    );

    await expect(
      getActiveMemberContext(request, second.tripId),
    ).rejects.toMatchObject({
      code: "SESSION_INVALID",
      status: 401,
    });
  });

  it("publishes immutable plan versions and detects stale base versions", async () => {
    const created = await createTripFixture();
    const fixture = buildPlanFixture({
      tripId: created.tripId,
      organizerId: created.memberId,
      planId: "plan-b003-test",
    });

    await prisma.plan.create({
      data: {
        id: fixture.summary.id,
        tripId: created.tripId,
        type: fixture.summary.type,
        title: fixture.summary.title,
        payloadJson: JSON.stringify(fixture.summary),
        finalPayloadJson: JSON.stringify(fixture.finalPlan),
      },
    });

    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}`,
      created.sessionToken,
    );
    const plans = await getDatabasePlans({
      request,
      tripId: created.tripId,
    });
    expect(plans.plans).toHaveLength(1);

    const published = await publishDatabasePlan({
      request,
      tripId: created.tripId,
      planId: fixture.planId,
      selectedByMemberId: created.memberId,
      baseVersion: 0,
    });
    expect(published.newVersion).toBe(1);

    const finalPlan = await getDatabaseFinalPlan({
      request,
      tripId: created.tripId,
    });
    expect(finalPlan.planId).toBe(fixture.planId);
    expect(finalPlan.version).toBe(1);

    await expect(
      publishDatabasePlan({
        request,
        tripId: created.tripId,
        planId: fixture.planId,
        selectedByMemberId: created.memberId,
        baseVersion: 0,
      }),
    ).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
      status: 409,
    });

    const versions = await prisma.planVersion.findMany({
      where: { tripId: created.tripId },
    });
    expect(versions).toHaveLength(1);
    expect(versions[0].status).toBe("published");
  });

  it("exposes shared state without member budget amounts", async () => {
    const created = await createTripFixture();
    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/workspace`,
      created.sessionToken,
    );
    const workspace = await getDatabaseWorkspace(request, created.tripId);

    expect(workspace.sharedState).toMatchObject({
      currentPlanId: null,
      currentVersion: 0,
      pendingConflictMemberIds: [],
      unresolvedBlockingConflictIds: [],
    });
    expect(
      workspace.members.every(
        (member) => !Object.hasOwn(member, "maxBudgetCents"),
      ),
    ).toBe(true);
  });

  it("persists the shared Baidu daily quota across in-memory resets", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("MAP_DAILY_QUOTA", "80");
    vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "1");
    const now = new Date("2026-12-18T10:00:00+08:00");

    await consumeMapQuota({
      tripId: "quota-test-trip-a",
      memberId: "quota-test-member-a",
      now,
    });
    resetMapAccessStateForTests();

    await expect(
      consumeMapQuota({
        tripId: "quota-test-trip-b",
        memberId: "quota-test-member-b",
        now,
      }),
    ).rejects.toMatchObject({
      code: "MAP_DAILY_QUOTA_EXHAUSTED",
      status: 429,
    });

    const providerCounter = await prisma.mapQuotaCounter.findUnique({
      where: {
        scopeKey_dayKey: {
          scopeKey: "provider:baidu",
          dayKey: "2026-12-18",
        },
      },
    });
    expect(providerCounter?.count).toBe(1);

    await prisma.mapQuotaCounter.deleteMany({
      where: { dayKey: "2026-12-18" },
    });
  });

  it("persists map routes across in-memory resets", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("MAP_ROUTE_CACHE_TTL_SECONDS", "900");
    const key = "route-cache-persistence-test";
    const value = {
      mode: "walking" as const,
      origin: { latitude: 36.06, longitude: 120.38 },
      destination: { latitude: 36.07, longitude: 120.39 },
      routes: [
        {
          id: "route-cache-test",
          distanceMeters: 800,
          durationSeconds: 600,
          durationMinutes: 10,
          trafficCondition: null,
          tollCents: 0,
          fareCents: 0,
          summary: "测试路线",
          steps: [],
          polyline: [],
        },
      ],
      metadata: {
        provider: "baidu" as const,
        source: "verified_live_api" as const,
        fetchedAt: new Date().toISOString(),
      },
    };

    await cacheMapRoute(key, value);
    resetMapAccessStateForTests();

    const restored = await getCachedMapRoutePersistent(key);
    expect(restored).toMatchObject({
      routes: [{ id: "route-cache-test" }],
    });

    await prisma.mapCacheEntry.deleteMany({
      where: { key: { startsWith: "route-cache-persistence-test" } },
    });
  });

  it("persists dynamically resolved weather districts", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("MAP_API_KEY", "test-baidu-map-key");
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          result: {
            location: { lat: 37.513, lng: 122.12 },
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          result: {
            formatted_address: "山东省威海市环翠区",
            addressComponent: {
              city: "威海市",
              district: "环翠区",
              adcode: "371002",
            },
          },
        }),
      );
    vi.stubGlobal("fetch", fetchFn);
    resetBaiduWeatherDistrictCacheForTests();

    const first = await resolveBaiduWeatherDistrictId("威海");
    expect(first.districtId).toBe("371002");

    resetBaiduWeatherDistrictCacheForTests();
    const restored = await resolveBaiduWeatherDistrictId("威海市");
    expect(restored).toMatchObject({
      districtId: "371002",
      cached: true,
      providerCalls: 0,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);

    await prisma.mapCacheEntry.deleteMany({
      where: { key: "weather-district:威海" },
    });
  });

  it("changes the live-sync revision after shared trip data changes", async () => {
    const created = await createTripFixture();
    const before = await getLiveSyncSnapshot(created.tripId);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await prisma.trip.update({
      where: { id: created.tripId },
      data: { status: "collecting" },
    });
    const after = await getLiveSyncSnapshot(created.tripId);

    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(after?.revision).not.toBe(before?.revision);
  });

  it("streams shared-state events after another member changes the trip", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const created = await createTripFixture();
    const abort = new AbortController();
    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/events`,
      created.sessionToken,
      { signal: abort.signal },
    );
    const response = await liveEventsRoute(request, {
      params: Promise.resolve({ tripId: created.tripId }),
    });
    expect(response.headers.get("content-type")).toContain(
      "text/event-stream",
    );
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const decoder = new TextDecoder();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const first = await reader!.read();
    expect(decoder.decode(first.value)).toContain(
      "event: shared-state",
    );

    await new Promise((resolve) => setTimeout(resolve, 10));
    await prisma.trip.update({
      where: { id: created.tripId },
      data: { status: "collecting" },
    });
    await new Promise((resolve) => setTimeout(resolve, 2_700));
    const next = await reader!.read();
    expect(decoder.decode(next.value)).toContain(
      "event: shared-state",
    );
    abort.abort();
    await reader!.cancel();
  });

  it("shares a single live-sync hub across subscribers and pushes immediately on notifyTripLiveSync", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const created = await createTripFixture();
    const abortA = new AbortController();
    const abortB = new AbortController();
    const resA = await liveEventsRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/events`,
        created.sessionToken,
        { signal: abortA.signal },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const resB = await liveEventsRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/events`,
        created.sessionToken,
        { signal: abortB.signal },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const readerA = resA.body!.getReader();
    const readerB = resB.body!.getReader();
    const decoder = new TextDecoder();

    // Drain initial snapshots
    await readerA.read();
    await readerB.read();
    expect(getActiveLiveSyncSubscriberCount(created.tripId)).toBe(2);

    await new Promise((resolve) => setTimeout(resolve, 15));
    await prisma.trip.update({
      where: { id: created.tripId },
      data: { status: "collecting" },
    });
    const startedAt = Date.now();
    notifyTripLiveSync(created.tripId);

    const [nextA, nextB] = await Promise.all([readerA.read(), readerB.read()]);
    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeLessThan(1000);
    expect(decoder.decode(nextA.value)).toContain("event: shared-state");
    expect(decoder.decode(nextB.value)).toContain("event: shared-state");

    abortA.abort();
    abortB.abort();
    await Promise.all([readerA.cancel(), readerB.cancel()]);
    expect(getActiveLiveSyncSubscriberCount(created.tripId)).toBe(0);
  });
});
