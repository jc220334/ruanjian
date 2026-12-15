import { describe, expect, it } from "vitest";

import {
  assessCyclingConditions,
  candidateModesForLeg,
  chooseBestRouteMode,
  classifySharedMobilityPlaces,
  estimateTaxiFareCents,
  estimateSharedRideFareCents,
  estimateTransitWaitMinutes,
  isRouteModeAllowedForActualDistance,
  recommendRouteMode,
  selectBestBaiduRoute,
  straightLineDistanceKm,
} from "@/lib/route-mode-recommendation";

const origin = { latitude: 39.935, longitude: 119.6 };
const suitableCycling = assessCyclingConditions({
  ageBands: ["age_16_plus", "age_16_plus"],
  startAt: "2027-05-01T09:00:00+08:00",
  endAt: "2027-05-02T18:00:00+08:00",
  destinationLatitude: 39.94,
  sharedBicycle: "detected",
  sharedEBike: "not_detected",
});

describe("route mode recommendation", () => {
  it("recommends different transport modes for different leg lengths", () => {
    const near = { latitude: 39.938, longitude: 119.602 };
    const medium = { latitude: 39.97, longitude: 119.63 };
    const city = { latitude: 40.04, longitude: 119.68 };
    const far = { latitude: 40.35, longitude: 120.05 };

    expect(
      recommendRouteMode({ origin, destination: near, transitAvailable: true })
        .mode,
    ).toBe("walking");
    expect(
      recommendRouteMode({
        origin,
        destination: medium,
        transitAvailable: true,
        cycling: suitableCycling,
      }).mode,
    ).toBe("transit");
    expect(
      recommendRouteMode({
        origin,
        destination: { latitude: 39.95, longitude: 119.615 },
        transitAvailable: true,
        cycling: suitableCycling,
      }),
    ).toMatchObject({
      mode: "riding",
      vehicle: "shared_bicycle",
      label: "骑行（共享单车）",
    });
    expect(
      recommendRouteMode({
        origin,
        destination: city,
        transitAvailable: true,
        cycling: suitableCycling,
      }).mode,
    ).toBe("transit");
    expect(
      recommendRouteMode({ origin, destination: far, transitAvailable: true })
        .mode,
    ).toBe("driving");
  });

  it("falls back to driving without city information and preserves a manual choice", () => {
    const destination = { latitude: 40.04, longitude: 119.68 };

    expect(
      recommendRouteMode({
        origin,
        destination,
        transitAvailable: false,
      }).mode,
    ).toBe("driving");
    expect(
      recommendRouteMode({
        origin,
        destination,
        override: "transit",
      }),
    ).toMatchObject({
      mode: "transit",
      label: "公共交通",
      source: "manual",
    });
    expect(straightLineDistanceKm(origin, destination)).toBeGreaterThan(10);
  });

  it("requires known ages and detected shared vehicles before recommending riding", () => {
    const destination = { latitude: 39.97, longitude: 119.63 };
    const unknownAge = assessCyclingConditions({
      ageBands: ["age_16_plus", "unknown"],
      startAt: "2027-05-01T09:00:00+08:00",
      endAt: "2027-05-02T18:00:00+08:00",
      destinationLatitude: 39.94,
      sharedBicycle: "detected",
      sharedEBike: "detected",
    });
    const noVehicle = assessCyclingConditions({
      ageBands: ["age_16_plus"],
      startAt: "2027-05-01T09:00:00+08:00",
      endAt: "2027-05-02T18:00:00+08:00",
      destinationLatitude: 39.94,
      sharedBicycle: "not_detected",
      sharedEBike: "not_detected",
    });

    expect(unknownAge.recommendedVehicle).toBeNull();
    expect(
      recommendRouteMode({
        origin,
        destination,
        transitAvailable: true,
        cycling: unknownAge,
      }),
    ).toMatchObject({
      mode: "transit",
      negativeReason: expect.stringContaining("年龄"),
    });
    expect(noVehicle.recommendedVehicle).toBeNull();
    expect(noVehicle.blockers.join(" ")).toContain("未在地图中检索到");
  });

  it("prefers a shared e-bike for adults and blocks cycling in northern winter", () => {
    const destination = { latitude: 39.95, longitude: 119.615 };
    const eBike = assessCyclingConditions({
      ageBands: ["age_16_plus", "age_16_plus"],
      startAt: "2027-05-01T09:00:00+08:00",
      endAt: "2027-05-02T18:00:00+08:00",
      destinationLatitude: 39.94,
      sharedBicycle: "detected",
      sharedEBike: "detected",
    });
    const winter = assessCyclingConditions({
      ageBands: ["age_16_plus"],
      startAt: "2027-01-10T09:00:00+08:00",
      endAt: "2027-01-11T18:00:00+08:00",
      destinationLatitude: 39.94,
      sharedBicycle: "detected",
      sharedEBike: "detected",
    });
    const rain = assessCyclingConditions({
      ageBands: ["age_16_plus"],
      startAt: "2027-05-01T09:00:00+08:00",
      endAt: "2027-05-02T18:00:00+08:00",
      destinationLatitude: 39.94,
      forecasts: [
        {
          date: "2027-05-01",
          dayText: "中雨",
          lowC: 16,
          highC: 22,
        },
      ],
      sharedBicycle: "detected",
      sharedEBike: "detected",
    });

    expect(eBike.recommendedVehicle).toBe("shared_e_bike");
    expect(
      recommendRouteMode({
        origin,
        destination,
        transitAvailable: true,
        cycling: eBike,
      }).label,
    ).toBe("骑行（共享电瓶车）");
    expect(winter.season).toBe("unsuitable");
    expect(winter.recommendedVehicle).toBeNull();
    expect(rain.season).toBe("unsuitable");
    expect(rain.walkingAllowed).toBe(false);
    expect(
      candidateModesForLeg({
        origin,
        destination: { latitude: 39.94, longitude: 119.602 },
        transitAvailable: true,
        cycling: rain,
      }),
    ).toEqual(["transit", "driving"]);

    const heat = assessCyclingConditions({
      ageBands: ["age_16_plus"],
      startAt: "2027-07-10T09:00:00+08:00",
      endAt: "2027-07-11T18:00:00+08:00",
      destinationLatitude: 30.6,
      forecasts: [
        {
          date: "2027-07-10",
          dayText: "晴",
          lowC: 26,
          highC: 36,
        },
      ],
      sharedBicycle: "detected",
      sharedEBike: "detected",
    });
    expect(heat.walkingAllowed).toBe(false);
    expect(heat.recommendedVehicle).toBeNull();
  });

  it("distinguishes real shared-mobility service points from bike shops and offices", () => {
    expect(
      classifySharedMobilityPlaces(
        [
          { name: "美团单车停放点" },
          { name: "共享单车维修专卖店" },
        ],
        "bicycle",
      ),
    ).toBe("detected");
    expect(
      classifySharedMobilityPlaces(
        [{ name: "某共享单车科技有限公司" }, { name: "单车维修店" }],
        "bicycle",
      ),
    ).toBe("not_detected");
    expect(
      classifySharedMobilityPlaces(
        [{ name: "哈啰电单车服务点" }],
        "e_bike",
      ),
    ).toBe("detected");
  });

  it("prefers a fully rail transit scheme over a faster bus transfer scheme", () => {
    const selected = selectBestBaiduRoute(
      [
        {
          id: "walk-heavy",
          durationMinutes: 48,
          distanceMeters: 7_200,
          fareCents: 200,
          transferCount: 0,
          transitSegments: [
            { kind: "walking", durationMinutes: 14, distanceMeters: 1_100 },
            { kind: "subway", durationMinutes: 34, distanceMeters: 6_100 },
          ],
        },
        {
          id: "fast-transfer",
          durationMinutes: 39,
          distanceMeters: 7_800,
          fareCents: 400,
          transferCount: 1,
          transitSegments: [
            { kind: "walking", durationMinutes: 5, distanceMeters: 380 },
            { kind: "bus", durationMinutes: 13, distanceMeters: 2_400 },
            { kind: "subway", durationMinutes: 21, distanceMeters: 5_020 },
          ],
        },
      ],
      "transit",
    );

    expect(selected?.id).toBe("walk-heavy");
  });

  it("uses riding within 2.5 km and compares transit against taxi beyond it", () => {
    expect(estimateTaxiFareCents(8_500)).toBe(2_210);
    expect(estimateSharedRideFareCents(36)).toBe(300);
    expect(
      estimateTransitWaitMinutes([
        { kind: "walking" },
        { kind: "subway" },
        { kind: "bus" },
      ]),
    ).toBe(12);
    expect(
      isRouteModeAllowedForActualDistance({
        mode: "riding",
        distanceMeters: 2400,
        cycling: suitableCycling,
      }),
    ).toBe(true);
    expect(
      isRouteModeAllowedForActualDistance({
        mode: "riding",
        distanceMeters: 3500,
        cycling: suitableCycling,
      }),
    ).toBe(false);
    expect(
      isRouteModeAllowedForActualDistance({
        mode: "walking",
        distanceMeters: 1100,
        cycling: suitableCycling,
      }),
    ).toBe(false);
    const eBike = assessCyclingConditions({
      ageBands: ["age_16_plus"],
      startAt: "2027-05-01T09:00:00+08:00",
      endAt: "2027-05-02T18:00:00+08:00",
      destinationLatitude: 39.94,
      sharedBicycle: "detected",
      sharedEBike: "detected",
    });
    expect(
      candidateModesForLeg({
        origin,
        destination: { latitude: 39.94, longitude: 119.602 },
        transitAvailable: true,
        cycling: eBike,
      }),
    ).toEqual(["walking"]);
    expect(
      candidateModesForLeg({
        origin,
        destination: { latitude: 39.95, longitude: 119.615 },
        transitAvailable: true,
        cycling: eBike,
      }),
    ).toEqual(["riding"]);

    const modes = candidateModesForLeg({
      origin,
      destination: { latitude: 39.99, longitude: 119.66 },
      transitAvailable: true,
      cycling: eBike,
    });
    expect(modes).toEqual(["transit", "driving"]);

    const taxiWins = chooseBestRouteMode([
      {
        mode: "transit",
        route: {
          durationMinutes: 45,
          distanceMeters: 8_500,
          fareCents: 400,
          transferCount: 2,
          taxiFareCents: 3000,
          taxiDurationMinutes: 12,
          transitSegments: [
            { kind: "walking", durationMinutes: 10, distanceMeters: 700 },
            { kind: "subway", durationMinutes: 35, distanceMeters: 7_800 },
          ],
        },
      },
      {
        mode: "driving",
        route: {
          durationMinutes: 12,
          distanceMeters: 8_700,
          fareCents: 0,
        },
      },
    ]);
    expect(taxiWins?.mode).toBe("driving");

    const expensiveTaxi = chooseBestRouteMode([
      {
        mode: "transit",
        route: {
          durationMinutes: 35,
          distanceMeters: 8_500,
          fareCents: 400,
          transferCount: 0,
          taxiFareCents: 10_000,
          taxiDurationMinutes: 12,
          transitSegments: [
            { kind: "walking", durationMinutes: 6, distanceMeters: 450 },
            { kind: "subway", durationMinutes: 29, distanceMeters: 8_050 },
          ],
        },
      },
      {
        mode: "driving",
        route: {
          durationMinutes: 12,
          distanceMeters: 8_700,
          fareCents: 0,
        },
      },
    ]);
    expect(expensiveTaxi?.mode).toBe("transit");

    const twentyMinuteBoundary = chooseBestRouteMode([
      {
        mode: "transit",
        route: {
          durationMinutes: 43,
          distanceMeters: 8_500,
          fareCents: 0,
          transferCount: 0,
          taxiDurationMinutes: 20,
          taxiFareCents: 0,
          transitSegments: [
            { kind: "subway", durationMinutes: 43, distanceMeters: 8_500 },
          ],
        },
      },
      {
        mode: "driving",
        route: { durationMinutes: 20, distanceMeters: 8_600, fareCents: 0 },
      },
    ]);
    expect(twentyMinuteBoundary?.mode).toBe("driving");

    const nineteenMinuteBoundary = chooseBestRouteMode([
      {
        mode: "transit",
        route: {
          durationMinutes: 42,
          distanceMeters: 8_500,
          fareCents: 0,
          transferCount: 0,
          taxiDurationMinutes: 20,
          taxiFareCents: 0,
          transitSegments: [
            { kind: "subway", durationMinutes: 42, distanceMeters: 8_500 },
          ],
        },
      },
      {
        mode: "driving",
        route: { durationMinutes: 20, distanceMeters: 8_600, fareCents: 0 },
      },
    ]);
    expect(nineteenMinuteBoundary?.mode).toBe("transit");

    const transitWins = chooseBestRouteMode([
      {
        mode: "transit",
        route: {
          durationMinutes: 26,
          distanceMeters: 3_300,
          fareCents: 200,
          transferCount: 0,
          transitSegments: [],
        },
      },
      {
        mode: "driving",
        route: { durationMinutes: 24, distanceMeters: 3_500, fareCents: 0 },
      },
    ]);
    expect(transitWins?.mode).toBe("transit");
  });
});
