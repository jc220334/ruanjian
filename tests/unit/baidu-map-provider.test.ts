import { describe, expect, it, vi } from "vitest";

import {
  geocodeBaiduAddress,
  MapProviderError,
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
            detail_info: { tag: "风景名胜" },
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
});
