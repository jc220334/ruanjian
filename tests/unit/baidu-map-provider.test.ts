import { describe, expect, it, vi } from "vitest";

import {
  geocodeBaiduAddress,
  MapProviderError,
  searchBaiduRoutes,
  searchBaiduPlaces,
} from "@/lib/providers";

describe("Baidu Map provider", () => {
  it("normalizes place search results without exposing the API key", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        message: "ok",
        results: [
          {
            uid: "place-1",
            name: "五四广场",
            location: { lat: 36.062, lng: 120.384 },
            address: "山东省青岛市市南区",
            city: "青岛市",
            area: "市南区",
            detail_info: {
              tag: "风景名胜",
              shop_hours: "全天开放",
              price: "免费",
            },
          },
        ],
      }),
    );

    const result = await searchBaiduPlaces(
      { query: "景点", region: "青岛", page: 0, pageSize: 10 },
      { apiKey: "test-server-key", fetchFn },
    );

    expect(result.places[0]).toMatchObject({
      id: "place-1",
      name: "五四广场",
      city: "青岛市",
      district: "市南区",
      openingHours: "全天开放",
      ticketPriceCents: 0,
      latitude: 36.062,
      longitude: 120.384,
    });
    expect(result.metadata.source).toBe("verified_live_api");
    expect(JSON.stringify(result)).not.toContain("test-server-key");
    expect(fetchFn).toHaveBeenCalledWith(
      expect.objectContaining({
        searchParams: expect.any(URLSearchParams),
      }),
      expect.any(Object),
    );
  });

  it("normalizes a verified geocoding response", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        result: {
          location: { lat: 39.965489, lng: 116.305434 },
          precise: 1,
          confidence: 80,
          level: "门牌号",
        },
      }),
    );

    const result = await geocodeBaiduAddress(
      { address: "北京市海淀区", city: "北京市" },
      { apiKey: "test-server-key", fetchFn },
    );

    expect(result).toMatchObject({
      latitude: 39.965489,
      longitude: 116.305434,
      level: "门牌号",
      city: "北京市",
    });
  });

  it("rejects missing configuration and provider errors", async () => {
    await expect(
      searchBaiduPlaces(
        { query: "景点", region: "青岛", page: 0, pageSize: 10 },
        { apiKey: "", fetchFn: vi.fn() },
      ),
    ).rejects.toMatchObject({
      code: "MAP_PROVIDER_CONFIG",
    } satisfies Partial<MapProviderError>);

    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ status: 302, message: "AK校验失败", results: [] }),
    );
    await expect(
      searchBaiduPlaces(
        { query: "景点", region: "青岛", page: 0, pageSize: 10 },
        { apiKey: "test-server-key", fetchFn },
      ),
    ).rejects.toMatchObject({
      code: "MAP_PROVIDER_ERROR",
      message: "AK校验失败",
    });
  });

  it("normalizes driving routes, steps, and polyline points", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        message: "ok",
        result: {
          routes: [
            {
              route_md5: "route-driving",
              distance: 1900,
              duration: 277,
              traffic_condition: 1,
              toll: 0,
              steps: [
                {
                  distance: 900,
                  duration: 120,
                  instruction: "沿<b>东海西路</b>行驶900米",
                  path: "120.3909,36.0689;120.3922,36.0691",
                  start_location: { lng: "120.3909", lat: "36.0689" },
                  end_location: { lng: "120.3922", lat: "36.0691" },
                },
              ],
            },
          ],
        },
      }),
    );

    const result = await searchBaiduRoutes(
      {
        mode: "driving",
        origin: { latitude: 36.068902, longitude: 120.39097 },
        destination: { latitude: 36.062, longitude: 120.384 },
      },
      { apiKey: "test-server-key", fetchFn },
    );

    expect(result.routes[0]).toMatchObject({
      id: "route-driving",
      distanceMeters: 1900,
      durationSeconds: 277,
      durationMinutes: 5,
    });
    expect(result.routes[0]?.steps[0]?.instruction).toBe(
      "沿东海西路行驶900米",
    );
    expect(result.routes[0]?.polyline).toHaveLength(2);
  });

  it("flattens nested transit steps and reports provider quota errors", async () => {
    const transitFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        result: {
          routes: [
            {
              distance: 1672,
              duration: 1185,
              line_price: [{ line_price: 2, line_type: 1 }],
              steps: [
                [
                  {
                    distance: 130,
                    duration: 111,
                    instruction: "步行130米",
                  },
                  {
                    distance: 857,
                    duration: 187,
                    instruction: "乘317路经过1站",
                  },
                ],
              ],
            },
          ],
        },
      }),
    );
    const transit = await searchBaiduRoutes(
      {
        mode: "transit",
        city: "青岛市",
        origin: { latitude: 36.068902, longitude: 120.39097 },
        destination: { latitude: 36.062, longitude: 120.384 },
      },
      { apiKey: "test-server-key", fetchFn: transitFetch },
    );
    expect(transit.routes[0]?.steps).toHaveLength(2);
    expect(transit.routes[0]?.fareCents).toBe(200);

    const quotaFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 4,
        message: "访问额度已用完",
      }),
    );
    await expect(
      searchBaiduRoutes(
        {
          mode: "walking",
          origin: { latitude: 36.068902, longitude: 120.39097 },
          destination: { latitude: 36.062, longitude: 120.384 },
        },
        { apiKey: "test-server-key", fetchFn: quotaFetch },
      ),
    ).rejects.toMatchObject({
      code: "MAP_PROVIDER_QUOTA_EXHAUSTED",
    });
  });
});
