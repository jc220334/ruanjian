import { describe, expect, it, vi } from "vitest";

import {
  bd09ToGcj02,
  gcj02ToBd09,
  toBd09Coords,
  toGcj02Coords,
} from "@/lib/geo-utils";
import { groundItineraryItemWithBaidu } from "@/lib/maps/baidu-poi-grounding";
import type { ItineraryItem } from "@/types/editorial-trip";

describe("baidu coordinate conversions and POI grounding", () => {
  it("converts GCJ-02 <-> BD-09 accurately without double-converting BD-09", () => {
    const qingdaoGcj: [number, number] = [120.3198, 36.0604];
    const bd = gcj02ToBd09(qingdaoGcj[0], qingdaoGcj[1]);
    expect(bd[0] - qingdaoGcj[0]).toBeGreaterThan(0.005);
    expect(bd[1] - qingdaoGcj[1]).toBeGreaterThan(0.004);

    const roundTrip = bd09ToGcj02(bd[0], bd[1]);
    expect(Math.abs(roundTrip[0] - qingdaoGcj[0])).toBeLessThan(0.0001);
    expect(Math.abs(roundTrip[1] - qingdaoGcj[1])).toBeLessThan(0.0001);

    expect(toBd09Coords(bd, "bd09")).toEqual(bd);
    expect(toBd09Coords(qingdaoGcj, "gcj02")).toEqual(bd);
    expect(toGcj02Coords(qingdaoGcj, "gcj02")).toEqual(qingdaoGcj);
  });

  it("grounds an itinerary item using Baidu Place Search and avoids excluded duplicates", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        message: "ok",
        results: [
          {
            uid: "poi-dup",
            name: "栈桥景区",
            location: { lat: 36.066, lng: 120.326 },
            address: "市南区太平路12号",
          },
          {
            uid: "poi-real",
            name: "青岛美术馆",
            location: { lat: 36.0712, lng: 120.3365 },
            address: "市南区大学路7号",
            detail_info: {
              opentime: "09:00-17:00",
              price: "免费",
            },
          },
        ],
      }),
    );

    vi.stubEnv("MAP_API_KEY", "test-baidu-key");
    const baseItem: ItineraryItem = {
      id: "ai-rain-1-abcd",
      name: "青岛城市美术馆与当代特展",
      category: "sight",
      coordinates: [120.33, 36.068],
      coverUrl: "/images/china/qingdao-zhanqiao.jpg",
      durationMin: 110,
      tags: ["避雨室内"],
    };

    const grounded = await groundItineraryItemWithBaidu({
      item: baseItem,
      city: "青岛",
      searchQuery: "美术馆",
      excludeNames: ["栈桥景区"],
      fetchFn,
    });

    expect(grounded.name).toBe("青岛美术馆");
    expect(grounded.coordSystem).toBe("bd09");
    expect(grounded.coordinates).toEqual([120.3365, 36.0712]);
    expect(grounded.address).toBe("市南区大学路7号");
    expect(grounded.openHours).toBe("09:00-17:00");
    expect(grounded.estimatedCostYuan).toBe(0);

    vi.unstubAllEnvs();
  });

  it("returns original item gracefully if Baidu Place Search fails", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("network down"));
    vi.stubEnv("MAP_API_KEY", "test-baidu-key");

    const baseItem: ItineraryItem = {
      id: "ai-custom-1",
      name: "原站点",
      category: "sight",
      coordinates: [120.33, 36.068],
      coverUrl: "/images/china/qingdao-zhanqiao.jpg",
      durationMin: 60,
      tags: [],
    };

    const grounded = await groundItineraryItemWithBaidu({
      item: baseItem,
      city: "青岛",
      fetchFn,
    });
    expect(grounded).toEqual(baseItem);
    vi.unstubAllEnvs();
  });
});
