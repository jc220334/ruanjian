import { describe, expect, it, vi } from "vitest";

import {
  fetchBaiduStaticRouteImage,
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
          taxi: {
            distance: 8_728,
            duration: 1_560,
            detail: [
              {
                desc: "白天(06:00-23:00)",
                total_price: 21,
              },
              {
                desc: "夜间(23:00-06:00)",
                total_price: 28,
              },
            ],
            total: 2,
          },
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
                    vehicle_info: {
                      type: 3,
                      detail: {
                        name: "317路",
                        type: 0,
                        stop_num: 1,
                        on_station: "五四广场站",
                        off_station: "市政府站",
                      },
                    },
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
    expect(transit.routes[0]?.transitSegments).toEqual([
      expect.objectContaining({
        kind: "walking",
        label: "步行",
      }),
      expect.objectContaining({
        kind: "bus",
        label: "317路公交",
        lineName: "317路",
        fromName: "五四广场站",
        toName: "市政府站",
        stopCount: 1,
      }),
    ]);
    expect(transit.routes[0]?.transferCount).toBe(0);
    expect(transit.taxiEstimate).toMatchObject({
      totalPriceCents: 2450,
      minPriceCents: 2100,
      maxPriceCents: 2800,
      durationMinutes: 26,
      distanceMeters: 8728,
    });
    const transitUrl = String(transitFetch.mock.calls[0]?.[0]);
    expect(transitUrl).toContain("tactics_incity=5");
    expect(transitUrl).toContain("page_size=10");

    const subwayFetch = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        result: {
          routes: [
            {
              distance: 5400,
              duration: 1800,
              line_price: 4,
              steps: [
                {
                  distance: 350,
                  duration: 300,
                  instruction: "步行350米",
                },
                {
                  distance: 2200,
                  duration: 600,
                  instruction: "乘地铁2号线经过3站到春熙路站",
                  vehicle_info: {
                    type: 3,
                    detail: {
                      name: "地铁2号线",
                      type: 1,
                      stop_num: 3,
                      on_station: "天府广场站",
                      off_station: "春熙路站",
                    },
                  },
                },
                {
                  distance: 2700,
                  duration: 720,
                  instruction: "乘地铁1号线经过4站到火车南站",
                  vehicle_info: {
                    type: 3,
                    detail: {
                      name: "地铁1号线",
                      type: 1,
                      stop_num: 4,
                      on_station: "春熙路站",
                      off_station: "火车南站",
                    },
                  },
                },
                {
                  distance: 150,
                  duration: 180,
                  instruction: "步行150米",
                },
              ],
            },
          ],
        },
      }),
    );
    const subway = await searchBaiduRoutes(
      {
        mode: "transit",
        city: "成都市",
        origin: { latitude: 30.657, longitude: 104.066 },
        destination: { latitude: 30.606, longitude: 104.067 },
      },
      { apiKey: "test-server-key", fetchFn: subwayFetch },
    );
    expect(subway.routes[0]?.transitSegments).toEqual([
      expect.objectContaining({ kind: "walking", label: "步行" }),
      expect.objectContaining({
        kind: "subway",
        label: "地铁2号线",
        fromName: "天府广场站",
        toName: "春熙路站",
        stopCount: 3,
      }),
      expect.objectContaining({
        kind: "subway",
        label: "地铁1号线",
        fromName: "春熙路站",
        toName: "火车南站",
        stopCount: 4,
      }),
      expect.objectContaining({ kind: "walking", label: "步行" }),
    ]);
    expect(subway.routes[0]?.transferCount).toBe(1);

    const imageFetch = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        }),
      );
    const image = await fetchBaiduStaticRouteImage(
      {
        points: [
          { latitude: 39.94, longitude: 119.6 },
          { latitude: 39.98, longitude: 119.68 },
        ],
        width: 720,
        height: 380,
      },
      { apiKey: "test-server-key", fetchFn: imageFetch },
    );
    expect(image.contentType).toBe("image/png");
    expect(image.bytes.byteLength).toBe(4);
    const imageUrl = String(imageFetch.mock.calls[0]?.[0]);
    expect(imageUrl).toContain("/staticimage/v2");
    expect(imageUrl).toContain("paths=");
    expect(imageUrl).toContain("pathStyles=0x0f766e,7,1");
    expect(imageUrl).toContain("center=");

    await fetchBaiduStaticRouteImage(
      {
        points: [
          { latitude: 39.94, longitude: 119.6 },
          { latitude: 39.98, longitude: 119.68 },
        ],
        withPath: false,
      },
      { apiKey: "test-server-key", fetchFn: imageFetch },
    );
    const baseImageUrl = String(imageFetch.mock.calls[1]?.[0]);
    expect(baseImageUrl).not.toContain("paths=");
    expect(baseImageUrl).not.toContain("pathStyles=");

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
