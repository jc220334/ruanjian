import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as dayRoutesPost } from "@/app/api/maps/day-routes/route";
import { gcj02ToBd09 } from "@/lib/geo-utils";
import { resetMapAccessStateForTests } from "@/lib/maps/map-access";

function routeResponse(path = "120.3263,36.0664;120.3315,36.0682;120.3367,36.0702") {
  return Response.json({
    status: 0,
    message: "ok",
    result: {
      routes: [
        {
          route_md5: "day-leg-1",
          distance: 1050,
          duration: 780,
          steps: [
            {
              distance: 1050,
              duration: 780,
              instruction: "沿太平路步行前往大学路",
              path,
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
  vi.stubEnv("MAP_DAILY_QUOTA", "300");
  vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "300");
  vi.stubEnv("MAP_ROUTE_CACHE_TTL_SECONDS", "900");
  resetMapAccessStateForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
});

describe("POST /api/maps/day-routes", () => {
  it("converts GCJ-02 legs to BD-09, returns real polylines, and shares cache across trips", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(routeResponse());
    vi.stubGlobal("fetch", fetchFn);

    const fromGcj: [number, number] = [120.3198, 36.0604];
    const toGcj: [number, number] = [120.3262, 36.0635];
    const expectedFromBd = gcj02ToBd09(fromGcj[0], fromGcj[1]);

    const firstRes = await dayRoutesPost(
      new Request("http://localhost/api/maps/day-routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId: "qingdao-weekend",
          city: "青岛",
          legs: [
            {
              id: "qd-1__qd-2",
              mode: "auto",
              from: { name: "栈桥", lng: fromGcj[0], lat: fromGcj[1], coordSystem: "gcj02" },
              to: { name: "大学路", lng: toGcj[0], lat: toGcj[1], coordSystem: "gcj02" },
            },
          ],
        }),
      }),
    );

    expect(firstRes.status).toBe(200);
    const firstJson = (await firstRes.json()) as {
      data: {
        legs: Array<{
          id: string;
          ok: boolean;
          source: string;
          transitMode: string;
          polyline: [number, number][];
          cached?: boolean;
        }>;
      };
    };
    expect(firstJson.data.legs).toHaveLength(1);
    expect(firstJson.data.legs[0].ok).toBe(true);
    expect(firstJson.data.legs[0].source).toBe("baidu");
    expect(firstJson.data.legs[0].transitMode).toBe("walk");
    expect(firstJson.data.legs[0].polyline.length).toBe(3);
    expect(firstJson.data.legs[0].cached).toBe(false);

    const calledUrl = String(fetchFn.mock.calls[0][0]);
    expect(calledUrl).toContain("/directionlite/v1/walking");
    expect(calledUrl).toContain(
      `origin=${expectedFromBd[1]}%2C${expectedFromBd[0]}`,
    );

    // Second request with a different tripId should hit shared coordinate cache
    const secondRes = await dayRoutesPost(
      new Request("http://localhost/api/maps/day-routes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Demo-Member-Id": "member-a",
        },
        body: JSON.stringify({
          tripId: "demo-five-person",
          city: "青岛",
          legs: [
            {
              id: "qd-1__qd-2",
              mode: "auto",
              from: { name: "栈桥", lng: fromGcj[0], lat: fromGcj[1], coordSystem: "gcj02" },
              to: { name: "大学路", lng: toGcj[0], lat: toGcj[1], coordSystem: "gcj02" },
            },
          ],
        }),
      }),
    );

    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as {
      data: { legs: Array<{ cached?: boolean; source: string }> };
    };
    expect(secondJson.data.legs[0].source).toBe("baidu");
    expect(secondJson.data.legs[0].cached).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("falls back gracefully per leg when Baidu fails or quota is exhausted", async () => {
    vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "0");
    vi.stubEnv("MAP_API_KEY", "");
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new Error("boom"));
    vi.stubGlobal("fetch", fetchFn);

    const res = await dayRoutesPost(
      new Request("http://localhost/api/maps/day-routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: "青岛",
          legs: [
            {
              id: "leg-fallback",
              from: { lng: 120.32, lat: 36.06, coordSystem: "bd09" },
              to: { lng: 120.35, lat: 36.07, coordSystem: "bd09" },
            },
          ],
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        legs: Array<{
          id: string;
          ok: boolean;
          source: string;
          polyline: [number, number][];
        }>;
      };
    };
    expect(json.data.legs[0].ok).toBe(false);
    expect(json.data.legs[0].source).toBe("fallback");
    expect(json.data.legs[0].polyline).toEqual([
      [120.32, 36.06],
      [120.35, 36.07],
    ]);
  });
});
