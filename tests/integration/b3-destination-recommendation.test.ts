import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetMapAccessStateForTests } from "@/lib/maps/map-access";
import { resetAiRateLimitForTests } from "@/lib/security/rate-limit";
import { recommendDestinations } from "@/lib/services/destination-recommendation-service";

function geocodeResponse(lat: number, lng: number) {
  return Response.json({
    status: 0,
    result: {
      location: { lat, lng },
      level: "城市",
    },
  });
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "mock");
  vi.stubEnv("MAP_API_KEY", "test-baidu-map-key");
  vi.stubEnv("MAP_DAILY_QUOTA", "80");
  vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "80");
  resetMapAccessStateForTests();
  resetAiRateLimitForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
  resetAiRateLimitForTests();
});

describe("B3 destination recommendations", () => {
  it("combines AI budget estimates with Baidu geocoded distance", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(geocodeResponse(39.9, 116.4))
      .mockResolvedValueOnce(geocodeResponse(34.34, 108.94))
      .mockResolvedValueOnce(geocodeResponse(34.62, 112.45))
      .mockResolvedValueOnce(geocodeResponse(32.06, 118.8));
    vi.stubGlobal("fetch", fetchFn);

    const result = await recommendDestinations({
      request: new Request("http://localhost/api/destination-recommendations", {
        method: "POST",
      }),
      configOverride: {
        mode: "mock",
        apiKey: "unused",
        baseUrl: "http://localhost/unused",
        model: "mock-destination",
      },
      body: {
        origin: "北京",
        startAt: "2026-12-20T09:00:00+08:00",
        endAt: "2026-12-21T20:00:00+08:00",
        expectedMemberCount: 2,
        perPersonBudgetCents: 250000,
        preferences: ["博物馆", "美食"],
        hardConstraint: "周日20:30前回到北京",
      },
    });

    expect(result.destinations).toHaveLength(3);
    expect(result.destinations[0]).toMatchObject({
      city: "西安",
      dataConfidence: "estimated",
      distanceSource: "straight_line_baidu_geocode",
    });
    expect(result.destinations[0]?.distanceKm).toBeGreaterThan(800);
    expect(result.destinations.every((item) => item.withinBudget)).toBe(true);
    expect(result.sourceBoundary).toContain("直线距离");
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("rejects an invalid date range", async () => {
    await expect(
      recommendDestinations({
        request: new Request("http://localhost/api/destination-recommendations", {
          method: "POST",
        }),
        configOverride: {
          mode: "mock",
          apiKey: "unused",
          baseUrl: "http://localhost/unused",
          model: "mock-destination",
        },
        body: {
          origin: "北京",
          startAt: "2026-12-21T09:00:00+08:00",
          endAt: "2026-12-20T20:00:00+08:00",
          expectedMemberCount: 2,
          preferences: [],
        },
      }),
    ).rejects.toMatchObject({ name: "ZodError" });
  });
});
