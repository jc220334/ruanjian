import { describe, expect, it } from "vitest";
import { haversineKm } from "@/lib/geo-utils";
import { ROUTE_MODE_SHORT_LABELS } from "@/lib/maps/baidu-journal-style";
import {
  formatLegBadgeText,
  polylineTotalKm,
  samplePointAlongPolyline,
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
});
