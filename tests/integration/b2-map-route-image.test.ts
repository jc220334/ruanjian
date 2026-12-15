import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as routeImageRoute } from "@/app/api/maps/route-image/route";
import { resetMapAccessStateForTests } from "@/lib/maps/map-access";

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "mock");
  vi.stubEnv("MAP_API_KEY", "test-baidu-map-key");
  vi.stubEnv("MAP_RATE_LIMIT_PER_MINUTE", "20");
  vi.stubEnv("MAP_DAILY_QUOTA", "80");
  vi.stubEnv("MAP_PROVIDER_DAILY_QUOTA", "80");
  resetMapAccessStateForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
});

describe("Baidu static route image", () => {
  it("returns a protected image response for authenticated members", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      }),
    );
    vi.stubGlobal("fetch", fetchFn);

    const response = await routeImageRoute(
      new Request("http://localhost/api/maps/route-image", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Demo-Member-Id": "member-a",
        },
        body: JSON.stringify({
          tripId: "demo-five-person",
          points: [
            { latitude: 36.0689, longitude: 120.3909 },
            { latitude: 36.062, longitude: 120.384 },
          ],
          withPath: false,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect((await response.arrayBuffer()).byteLength).toBe(4);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const providerUrl = String(fetchFn.mock.calls[0]?.[0]);
    expect(providerUrl).toContain("/staticimage/v2");
    expect(providerUrl).not.toContain("paths=");
  });
});
