import { describe, expect, it, vi } from "vitest";

import { createAiToolDispatcher } from "@/ai";
import { createMockToolHandlers } from "@/lib/ai/mock-tool-providers";
import type { PlanAgentContext } from "@/lib/ai/plan-context";
import {
  mockRideProvider,
  quoteRideWithBaiduEstimate,
  searchRealHotels,
  searchTransportWithBaiduEstimate,
} from "@/lib/providers";

function makeBaiduPlace(name: string, lng: number, lat: number) {
  return Response.json({
    status: 0,
    results: [
      {
        uid: `uid-${name}`,
        name,
        address: `山东省青岛市${name}`,
        location: { lng, lat },
      },
    ],
  });
}

function makeBaiduGeocode(lng: number, lat: number) {
  return Response.json({
    status: 0,
    result: {
      location: { lng, lat },
      level: "城市",
    },
  });
}

function makeTransitWithTaxi() {
  return Response.json({
    status: 0,
    result: {
      routes: [
        {
          distance: 6200,
          duration: 2100,
          price: 3,
          steps: [],
        },
      ],
      taxi: {
        distance: 5925,
        duration: 988,
        detail: [
          { desc: "白天(05:00-22:00)", km_price: 2, start_price: 10, total_price: 16 },
          { desc: "夜间(22:00-05:00)", km_price: 2.4, start_price: 10, total_price: 22 },
        ],
      },
    },
  });
}

function makeDrivingRoute(distance: number, duration: number, toll: number) {
  return Response.json({
    status: 0,
    result: {
      routes: [
        {
          distance,
          duration,
          toll,
          steps: [],
        },
      ],
    },
  });
}

describe("real travel providers backed by Baidu & AMap", () => {
  it("computes capacity-safe Baidu taxi/transit estimates and skips generic placeholders", async () => {
    const genericFetch = vi.fn<typeof fetch>();
    const skipped = await quoteRideWithBaiduEstimate(
      {
        origin: "青岛酒店",
        destination: "青岛景点",
        passengerCount: 5,
      },
      { city: "青岛", apiKey: "test-baidu-ak", fetchFn: genericFetch },
    );
    expect(skipped).toBeNull();
    expect(genericFetch).not.toHaveBeenCalled();

    const dayFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeBaiduPlace("栈桥测试起点", 120.3263, 36.0664))
      .mockResolvedValueOnce(makeBaiduPlace("台东测试终点", 120.3717, 36.0885))
      .mockResolvedValueOnce(makeTransitWithTaxi());

    const dayResult = await quoteRideWithBaiduEstimate(
      {
        origin: "栈桥测试起点",
        destination: "台东测试终点",
        passengerCount: 5,
        departAt: "2026-12-30T14:00:00+08:00",
      },
      { city: "青岛", apiKey: "test-baidu-ak", fetchFn: dayFetch },
    );

    expect(dayResult).not.toBeNull();
    expect(dayResult!.sourceKind).toBe("heuristic_estimate");
    expect(dayResult!.excludedOptions.map((o) => o.vehicleType)).toEqual([
      "普通五座车",
    ]);
    expect(
      dayResult!.quotes.every(
        (q) => q.confidence === "estimated" && q.quoteSource === "estimated",
      ),
    ).toBe(true);
    const twoCars = dayResult!.quotes.find(
      (q) => q.vehicleType === "两辆标准轿车组合",
    )!;
    // Daytime avg of (1600, 2200) -> 1900 per car -> 3800 for 2 cars
    expect(twoCars.estimatedPriceCents).toBe(3800);
    expect(twoCars.cancellationPolicy).toContain("5.9 km");
    expect(mockRideProvider.getBookingUrl(twoCars.quoteId!)).toContain(
      "https://map.baidu.com/dir/",
    );

    // Nighttime uses maxPriceCents (2200 -> 4400 for 2 cars)
    const nightFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeBaiduPlace("栈桥夜景起点", 120.3263, 36.0664))
      .mockResolvedValueOnce(makeBaiduPlace("台东夜市终点", 120.3717, 36.0885))
      .mockResolvedValueOnce(makeTransitWithTaxi());
    const nightResult = await quoteRideWithBaiduEstimate(
      {
        origin: "栈桥夜景起点",
        destination: "台东夜市终点",
        passengerCount: 5,
        departAt: "2026-12-30T23:15:00+08:00",
      },
      { city: "青岛", apiKey: "test-baidu-ak", fetchFn: nightFetch },
    );
    expect(
      nightResult!.quotes.find((q) => q.vehicleType === "两辆标准轿车组合")
        ?.estimatedPriceCents,
    ).toBe(4400);

    // Verify outputs satisfy AI dispatcher runtime guardrails
    const ctx: PlanAgentContext = {
      tripId: "trip-test",
      isDemo: false,
      origin: "北京",
      destination: "青岛",
      lodging: null,
      startAt: "2026-12-30T09:00:00+08:00",
      endAt: "2026-12-31T20:00:00+08:00",
      members: [],
      confirmedSignals: [],
      agreed: [],
      conflicts: [],
      selectedPlaces: [],
      sharedState: {
        currentPlanId: null,
        currentVersion: 0,
        publishedByMemberId: null,
        publishedAt: null,
        lastUpdatedAt: "2026-12-30T09:00:00+08:00",
        pendingConflictMemberIds: [],
        unresolvedBlockingConflictIds: [],
      },
    };
    const handlers = createMockToolHandlers(ctx);
    handlers.quote_ride = async () => dayResult!;
    const dispatcher = createAiToolDispatcher({ handlers });
    const dispatched = await dispatcher.dispatchModelToolCall({
      toolName: "quote_ride",
      rawArgs: {
        origin: "栈桥测试起点",
        destination: "台东测试终点",
        passengerCount: 5,
      },
    });
    expect(dispatched.ok).toBe(true);
  });

  it("grounds intercity transport estimates in Baidu driving distance and tolls", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeBaiduGeocode(116.4074, 39.9042))
      .mockResolvedValueOnce(makeBaiduGeocode(120.3826, 36.0671))
      .mockResolvedValueOnce(makeDrivingRoute(648843, 26557, 281));

    const result = await searchTransportWithBaiduEstimate(
      {
        origin: "北京_TEST",
        destination: "青岛_TEST",
        departDate: "2026-12-30",
        passengers: 5,
        mode: "all",
      },
      { apiKey: "test-baidu-ak", fetchFn },
    );

    expect(result).not.toBeNull();
    expect(result!.sourceKind).toBe("heuristic_estimate");
    expect(result!.offers.map((o) => o.mode).sort()).toEqual([
      "drive",
      "flight",
      "rail",
    ]);
    expect(
      result!.offers.every(
        (o) => o.confidence === "estimated" && o.availability === "unknown",
      ),
    ).toBe(true);

    const drive = result!.offers.find((o) => o.mode === "drive")!;
    expect(drive.price.taxesAndFeesCents).toBe(28100);
    expect(drive.durationMinutes).toBe(Math.ceil(26557 / 60));
    // 5 passengers => 2 cars
    expect(drive.price.partyTotalCents).toBe(drive.price.mandatoryTotalCents * 2);

    const rail = result!.offers.find((o) => o.mode === "rail")!;
    expect(rail.bookingUrl).toBe("https://kyfw.12306.cn/otn/leftTicket/init");

    const flight = result!.offers.find((o) => o.mode === "flight")!;
    expect(flight.bookingUrl).toBe("https://www.airchina.com.cn/");

    // Verify AI dispatcher guardrails pass
    const dispatcher = createAiToolDispatcher({
      handlers: {
        search_transport: async () => result!,
      },
    });
    const dispatched = await dispatcher.dispatchModelToolCall({
      toolName: "search_transport",
      rawArgs: {
        origin: "北京_TEST",
        destination: "青岛_TEST",
        departDate: "2026-12-30",
        passengers: 5,
        mode: "all",
      },
    });
    expect(dispatched.ok).toBe(true);
  });

  it("searches real hotels via AMap v5 and falls back to Baidu Place search", async () => {
    const amapFetch = vi.fn<typeof fetch>(async () =>
      Response.json({
        status: "1",
        pois: [
          {
            id: "B0FF",
            name: "青岛海景酒店",
            address: "市南区太平路1号",
            business: { cost: "420", rating: "4.8" },
          },
        ],
      }),
    );
    const amapHotels = await searchRealHotels({
      destination: "青岛",
      amapApiKey: "amap-key",
      baiduApiKey: "",
      fetchFn: amapFetch,
    });
    expect(amapHotels?.sourceKind).toBe("heuristic_estimate");
    expect(amapHotels?.hotels[0]).toMatchObject({
      name: "青岛海景酒店",
      nightlyCents: 42000,
      priceEstimated: false,
      provider: "amap",
    });

    const baiduFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ status: "1", pois: [] }))
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          results: [
            {
              uid: "bd-hotel-1",
              name: "青岛台东大酒店",
              address: "台东步行街",
              location: { lng: 120.37, lat: 36.08 },
            },
          ],
        }),
      );
    const baiduHotels = await searchRealHotels({
      destination: "青岛",
      maxPriceCents: 32000,
      amapApiKey: "amap-key",
      baiduApiKey: "baidu-key",
      fetchFn: baiduFetch,
    });
    expect(baiduHotels?.hotels[0]).toMatchObject({
      name: "青岛台东大酒店",
      nightlyCents: 32000,
      priceEstimated: true,
      provider: "baidu",
    });
  });
});
