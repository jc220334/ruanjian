import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as mapRoutesRoute } from "@/app/api/maps/routes/route";
import {
  consumeMapQuota,
  resetMapAccessStateForTests,
} from "@/lib/maps/map-access";

const origin = { latitude: 36.068902, longitude: 120.39097 };
const destination = { latitude: 36.062, longitude: 120.384 };

function routeRequest(params: {
  memberId?: string;
  tripId?: string;
  destination?: typeof destination;
} = {}) {
  return new Request("http://localhost/api/maps/routes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(params.memberId
        ? { "X-Demo-Member-Id": params.memberId }
        : {}),
    },
    body: JSON.stringify({
      tripId: params.tripId ?? "demo-five-person",
      mode: "driving",
      origin,
      destination: params.destination ?? destination,
    }),
  });
}

function routeResponse() {
  return Response.json({
    status: 0,
    message: "ok",
    result: {
      routes: [
        {
          route_md5: "driving-route-1",
          distance: 1900,
          duration: 277,
          traffic_condition: 1,
          toll: 0,
          steps: [
            {
              distance: 1900,
              duration: 277,
              instruction: "沿东海西路到达终点",
              path: "120.3909,36.0689;120.384,36.062",
            },
          ],
        },
      ],
    },
  });
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "mock");
  vi.stubEnv("MAP_API_KEY", "test-baidu-map-key");
  vi.stubEnv("MAP_RATE_LIMIT_PER_MINUTE", "20");
  vi.stubEnv("MAP_DAILY_QUOTA", "80");
  vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "80");
  vi.stubEnv("MAP_ROUTE_CACHE_TTL_SECONDS", "900");
  resetMapAccessStateForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
});

describe("B2-05 authenticated map routes", () => {
  it("returns a real-provider-shaped route and uses cache on repeat", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(routeResponse());
    vi.stubGlobal("fetch", fetchFn);

    const first = await mapRoutesRoute(
      routeRequest({ memberId: "member-a" }),
    );
    const firstPayload = (await first.json()) as {
      data: {
        cached: boolean;
        routes: Array<{ distanceMeters: number; durationMinutes: number }>;
      };
    };
    expect(first.status).toBe(200);
    expect(firstPayload.data.cached).toBe(false);
    expect(firstPayload.data.routes[0]).toMatchObject({
      distanceMeters: 1900,
      durationMinutes: 5,
    });

    const second = await mapRoutesRoute(
      routeRequest({ memberId: "member-a" }),
    );
    const secondPayload = (await second.json()) as {
      data: { cached: boolean };
    };
    expect(second.status).toBe(200);
    expect(secondPayload.data.cached).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("enforces per-minute rate limits and daily quotas", async () => {
    vi.stubEnv("MAP_RATE_LIMIT_PER_MINUTE", "1");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(routeResponse()),
    );

    const first = await mapRoutesRoute(
      routeRequest({ memberId: "member-b" }),
    );
    expect(first.status).toBe(200);

    const limited = await mapRoutesRoute(
      routeRequest({
        memberId: "member-b",
        destination: { latitude: 36.07, longitude: 120.39 },
      }),
    );
    const limitedPayload = (await limited.json()) as {
      error: { code: string };
    };
    expect(limited.status).toBe(429);
    expect(limitedPayload.error.code).toBe("MAP_RATE_LIMITED");
    expect(limited.headers.get("Retry-After")).toBeTruthy();

    resetMapAccessStateForTests();
    vi.stubEnv("MAP_RATE_LIMIT_PER_MINUTE", "20");
    vi.stubEnv("MAP_DAILY_QUOTA", "1");
    await mapRoutesRoute(routeRequest({ memberId: "member-c" }));
    const exhausted = await mapRoutesRoute(
      routeRequest({
        memberId: "member-c",
        destination: { latitude: 36.071, longitude: 120.391 },
      }),
    );
    const exhaustedPayload = (await exhausted.json()) as {
      error: { code: string };
    };
    expect(exhausted.status).toBe(429);
    expect(exhaustedPayload.error.code).toBe(
      "MAP_DAILY_QUOTA_EXHAUSTED",
    );
  });

  it("enforces the shared provider daily quota across members", async () => {
    vi.stubEnv("MAP_DAILY_QUOTA", "80");
    vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "1");
    const now = new Date("2026-12-13T10:00:00+08:00");

    await consumeMapQuota({
      tripId: "demo-five-person",
      memberId: "member-a",
      now,
    });

    await expect(
      consumeMapQuota({
        tripId: "demo-five-person",
        memberId: "member-b",
        now,
      }),
    ).rejects.toThrowError(
      expect.objectContaining({
        code: "MAP_DAILY_QUOTA_EXHAUSTED",
        status: 429,
      }),
    );
  });

  it("rejects unknown demo members and non-demo trips before calling Baidu", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchFn);

    const forbidden = await mapRoutesRoute(
      routeRequest({ memberId: "unknown-member" }),
    );
    expect(forbidden.status).toBe(403);

    const notFound = await mapRoutesRoute(
      routeRequest({
        memberId: "member-a",
        tripId: "not-a-demo-trip",
      }),
    );
    expect(notFound.status).toBe(404);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
