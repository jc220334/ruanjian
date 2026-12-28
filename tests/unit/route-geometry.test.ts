import { describe, expect, it } from "vitest";
import { haversineKm } from "@/lib/geo-utils";
import { ROUTE_MODE_SHORT_LABELS } from "@/lib/maps/baidu-journal-style";
import {
  buildConnectedRouteLeg,
  computeOptimalLabelPlacement,
  formatLegBadgeText,
  polylineTotalKm,
  samplePointAlongPolyline,
  sampleSubPolyline,
  separateOverlappingPolylines,
  smoothRoadPolyline,
} from "@/lib/maps/route-geometry";

describe("route-geometry helpers", () => {
  it("returns input unchanged for fewer than 3 points", () => {
    const empty: [number, number][] = [];
    const one: [number, number][] = [[104.06, 30.67]];
    const two: [number, number][] = [
      [104.06, 30.67],
      [104.08, 30.67],
    ];
    expect(smoothRoadPolyline(empty)).toEqual(empty);
    expect(smoothRoadPolyline(one)).toEqual(one);
    expect(smoothRoadPolyline(two)).toEqual(two);
  });

  it("preserves exact endpoints and rounds a 90-degree turn within bounded radius", () => {
    const start: [number, number] = [104.06, 30.67];
    const corner: [number, number] = [104.07, 30.67];
    const end: [number, number] = [104.07, 30.68];

    const smoothed = smoothRoadPolyline([start, corner, end], 0.035);
    expect(smoothed.length).toBe(7); // start + p1 + 3 bezier + p2 + end
    expect(smoothed[0]).toEqual(start);
    expect(smoothed[smoothed.length - 1]).toEqual(end);

    // Rounded curve cuts inside the sharp corner without drifting past maxFilletKm
    const mid = smoothed[3];
    expect(mid[0]).toBeLessThan(corner[0]);
    expect(mid[1]).toBeGreaterThan(corner[1]);
    expect(haversineKm(mid, corner)).toBeLessThanOrEqual(0.036);
  });

  it("computes total polyline distance accurately", () => {
    const pts: [number, number][] = [
      [104.06, 30.67],
      [104.07, 30.67],
      [104.07, 30.68],
    ];
    const expected = haversineKm(pts[0], pts[1]) + haversineKm(pts[1], pts[2]);
    expect(polylineTotalKm(pts)).toBeCloseTo(expected, 6);
  });

  it("samples midpoint and directional screen angles accurately", () => {
    const east: [number, number][] = [
      [104.06, 30.67],
      [104.08, 30.67],
    ];
    const eastMid = samplePointAlongPolyline(east, 0.5);
    expect(eastMid).not.toBeNull();
    expect(eastMid!.point[0]).toBeCloseTo(104.07, 5);
    expect(eastMid!.point[1]).toBeCloseTo(30.67, 5);
    expect(eastMid!.angleDeg).toBeCloseTo(0, 1);

    const north: [number, number][] = [
      [104.06, 30.67],
      [104.06, 30.69],
    ];
    const northMid = samplePointAlongPolyline(north, 0.5);
    expect(northMid!.angleDeg).toBeCloseTo(-90, 1);

    const south: [number, number][] = [
      [104.06, 30.69],
      [104.06, 30.67],
    ];
    const southMid = samplePointAlongPolyline(south, 0.5);
    expect(southMid!.angleDeg).toBeCloseTo(90, 1);

    expect(samplePointAlongPolyline([[104.06, 30.67]], 0.5)).toBeNull();
  });

  it("formats transit badge text cleanly", () => {
    expect(
      formatLegBadgeText({
        transitMode: "metro",
        durationMinutes: 22.4,
        distanceMeters: 3420,
        shortLabels: ROUTE_MODE_SHORT_LABELS,
      }),
    ).toBe("公交 22分 · 3.4km");

    expect(
      formatLegBadgeText({
        transitMode: "walk",
        durationMinutes: 8,
        distanceMeters: 620,
        shortLabels: ROUTE_MODE_SHORT_LABELS,
      }),
    ).toBe("步行 8分");

    expect(
      formatLegBadgeText({
        transitMode: "ride",
        shortLabels: ROUTE_MODE_SHORT_LABELS,
      }),
    ).toBe("骑行");
  });

  it("connects route legs seamlessly within snap threshold and creates last-mile connectors beyond it", () => {
    // 1. 空折线兜底直连
    const emptyRes = buildConnectedRouteLeg(
      [120.12, 30.24],
      [120.13, 30.25],
      [],
    );
    expect(emptyRes.mainPath).toEqual([
      [120.12, 30.24],
      [120.13, 30.25],
    ]);
    expect(emptyRes.startConnector).toBeNull();
    expect(emptyRes.endConnector).toBeNull();

    // 2. 40m 内直接吸附到主路径，无接驳虚线
    const nearStart: [number, number] = [120.12, 30.24];
    const roadStart: [number, number] = [120.12015, 30.24]; // ~14m
    const roadEnd: [number, number] = [120.13, 30.24];
    const nearEnd: [number, number] = [120.1301, 30.24]; // ~10m
    const snapped = buildConnectedRouteLeg(nearStart, nearEnd, [
      roadStart,
      roadStart, // 重复点应去重
      roadEnd,
    ]);
    expect(snapped.mainPath[0]).toEqual(nearStart);
    expect(snapped.mainPath[snapped.mainPath.length - 1]).toEqual(nearEnd);
    expect(snapped.mainPath.length).toBe(4);
    expect(snapped.startConnector).toBeNull();
    expect(snapped.endConnector).toBeNull();

    // 3. 40m ~ 3km 之间生成末段接驳虚线，避免粗实线穿楼
    const farStart: [number, number] = [120.118, 30.242]; // ~300m
    const farEnd: [number, number] = [120.132, 30.238]; // ~300m
    const connected = buildConnectedRouteLeg(farStart, farEnd, [
      roadStart,
      roadEnd,
    ]);
    expect(connected.startConnector).toEqual([farStart, roadStart]);
    expect(connected.endConnector).toEqual([roadEnd, farEnd]);
    expect(connected.mainPath).toEqual([roadStart, roadEnd]);
  });

  it("picks optimal label placement away from attached route vectors", () => {
    const station: [number, number] = [120.12, 30.24];

    // 路线向东南方离开（如双峰馆区），气泡应避让到上方
    const sePlacement = computeOptimalLabelPlacement(station, [
      [120.13, 30.23],
    ]);
    expect(sePlacement).toBe("top");

    // 路线向正北离开，气泡应避让到下方
    const northPlacement = computeOptimalLabelPlacement(station, [
      [120.12, 30.25],
    ]);
    expect(northPlacement).toBe("bottom");

    // 路线向正东离开，气泡应避让到左侧
    const eastPlacement = computeOptimalLabelPlacement(station, [
      [120.13, 30.24],
    ]);
    expect(eastPlacement).toBe("left");

    // 无邻接点时默认下方
    expect(computeOptimalLabelPlacement(station, [])).toBe("bottom");
  });

  it("samples continuous sub-polylines accurately along multi-segment paths", () => {
    const path: [number, number][] = [
      [104.06, 30.67],
      [104.07, 30.67],
      [104.08, 30.67],
    ];
    const total = polylineTotalKm(path);
    const sub = sampleSubPolyline(path, 0.2, 0.6);
    expect(sub.length).toBeGreaterThanOrEqual(3); // start + corner vertex + end
    expect(sub[0][0]).toBeCloseTo(104.064, 4);
    expect(sub[sub.length - 1][0]).toBeCloseTo(104.072, 4);
    expect(polylineTotalKm(sub)).toBeCloseTo(total * 0.4, 3);

    expect(sampleSubPolyline(path, 0.7, 0.3)).toEqual([]);
    expect(sampleSubPolyline([[104.06, 30.67]], 0, 1)).toEqual([]);
  });

  describe("separateOverlappingPolylines", () => {
    it("returns non-overlapping polylines unchanged", () => {
      const a: [number, number][] = [
        [106.57, 29.56],
        [106.57, 29.565],
        [106.57, 29.57],
      ];
      const b: [number, number][] = [
        [106.585, 29.56],
        [106.585, 29.565],
        [106.585, 29.57],
      ];
      const [outA, outB] = separateOverlappingPolylines([a, b]);
      expect(outA).toEqual(a);
      expect(outB).toEqual(b);
    });

    it("separates antiparallel shared-corridor polylines onto opposite sides while keeping endpoints anchored", () => {
      // Simulate going north and returning south along the same bridge
      const outbound: [number, number][] = [
        [106.576, 29.56],
        [106.576, 29.5625],
        [106.576, 29.565],
        [106.576, 29.5675],
        [106.576, 29.57],
      ];
      const inbound: [number, number][] = [...outbound].reverse();

      const [outA, outB] = separateOverlappingPolylines([outbound, inbound]);
      // Endpoints remain locked
      expect(outA[0]).toEqual(outbound[0]);
      expect(outA[outA.length - 1]).toEqual(outbound[outbound.length - 1]);
      expect(outB[0]).toEqual(inbound[0]);
      expect(outB[outB.length - 1]).toEqual(inbound[inbound.length - 1]);

      // Midpoint of northbound shifts east (+lng), midpoint of southbound shifts west (-lng)
      expect(outA[2][0]).toBeGreaterThan(106.576);
      expect(outB[2][0]).toBeLessThan(106.576);
      expect(haversineKm(outA[2], outB[2])).toBeGreaterThan(0.015);
    });

    it("leaves perpendicular 90-degree crossing polylines unchanged", () => {
      const northSouth: [number, number][] = [
        [106.576, 29.56],
        [106.576, 29.565],
        [106.576, 29.57],
      ];
      const eastWest: [number, number][] = [
        [106.57, 29.565],
        [106.576, 29.565],
        [106.582, 29.565],
      ];

      const [outNS, outEW] = separateOverlappingPolylines([
        northSouth,
        eastWest,
      ]);
      expect(outNS).toEqual(northSouth);
      expect(outEW).toEqual(eastWest);
    });

    it("separates same-direction shared-corridor polylines onto left and right sides", () => {
      const legA: [number, number][] = [
        [106.576, 29.56],
        [106.576, 29.5625],
        [106.576, 29.565],
        [106.576, 29.5675],
        [106.576, 29.57],
      ];
      const legB: [number, number][] = legA.map(([lng, lat]) => [lng, lat]);

      const [outA, outB] = separateOverlappingPolylines([legA, legB]);
      expect(outA[0]).toEqual(legA[0]);
      expect(outB[0]).toEqual(legB[0]);
      expect(outA[outA.length - 1]).toEqual(legA[legA.length - 1]);
      expect(outB[outB.length - 1]).toEqual(legB[legB.length - 1]);

      // Midpoints shifted symmetrically to opposite sides
      expect(outA[2][0]).toBeLessThan(106.576);
      expect(outB[2][0]).toBeGreaterThan(106.576);
      expect(haversineKm(outA[2], outB[2])).toBeGreaterThan(0.015);
    });
  });
});
