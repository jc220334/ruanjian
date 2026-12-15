import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POST as streamCanvasPost } from "@/app/api/canvas/stream/route";
import {
  CURATED_TRIP_PLANS,
  convertFinalPlanToEditorialTrip,
} from "@/lib/editorial-trips";
import {
  computeFitBounds,
  detectDayDetour,
  estimateTransitBetween,
  haversineKm,
  optimizeDayOrder,
  recalculateDayTransits,
} from "@/lib/geo-utils";
import {
  demoFinalPlans,
  demoWorkspace,
} from "@/lib/mock-data/five-person-trip";
import { resolveDestinationAccent } from "@/lib/theme-accents";
import type { CanvasStreamEvent, ItineraryItem } from "@/types/editorial-trip";

describe("editorial canvas theme & geo utilities", () => {
  it("maps destination names to dynamic theme accents", () => {
    expect(resolveDestinationAccent("青岛海滨")).toBe("cobalt");
    expect(resolveDestinationAccent("厦门鼓浪屿")).toBe("cobalt");
    expect(resolveDestinationAccent("重庆洪崖洞")).toBe("maple");
    expect(resolveDestinationAccent("桂林漓江")).toBe("aurora");
    expect(resolveDestinationAccent("西安古城")).toBe("sand");
  });

  it("validates curated trip catalog and local image assets", () => {
    expect(CURATED_TRIP_PLANS.length).toBeGreaterThanOrEqual(8);
    for (const trip of CURATED_TRIP_PLANS) {
      expect(trip.destination.center).toHaveLength(2);
      expect(trip.days.length).toBeGreaterThanOrEqual(1);
      const coverPath = path.join(process.cwd(), "public", trip.coverUrl ?? "");
      expect(fs.existsSync(coverPath)).toBe(true);
      for (const day of trip.days) {
        for (const item of day.items) {
          expect(item.coordinates[0]).toBeGreaterThan(70);
          expect(item.coordinates[1]).toBeGreaterThan(15);
        }
      }
    }
  });

  it("detects detours and optimizes route distance", () => {
    const baseItem = CURATED_TRIP_PLANS[0].days[0].items[0];
    const items: ItineraryItem[] = [
      { ...baseItem, id: "a", name: "A", coordinates: [120.30, 36.05] },
      { ...baseItem, id: "b", name: "B", coordinates: [120.46, 36.12] },
      { ...baseItem, id: "c", name: "C", coordinates: [120.31, 36.055] },
      { ...baseItem, id: "d", name: "D", coordinates: [120.47, 36.125] },
    ];

    const detour = detectDayDetour(items);
    expect(detour.isDetour).toBe(true);
    expect(detour.savedKm).toBeGreaterThan(1.2);

    const optimized = optimizeDayOrder(items);
    expect(optimized).toHaveLength(4);
    expect(optimized[0].id).toBe("a");
    expect(optimized[1].id).toBe("c");
    expect(optimized[0].transitToNext).toBeDefined();
    expect(optimized[3].transitToNext).toBeUndefined();

    const fitted = computeFitBounds(
      items.map((i) => i.coordinates),
      800,
      600,
    );
    expect(fitted.zoom).toBeGreaterThan(8.5);
    expect(haversineKm([120.3, 36.05], [120.31, 36.055])).toBeGreaterThan(0);
    expect(estimateTransitBetween([120.3, 36.05], [120.305, 36.052]).mode).toBe(
      "walk",
    );
    expect(recalculateDayTransits(items)[0].transitToNext?.distanceKm).toBeGreaterThan(0);
  });

  it("converts collaborative FinalTripPlan into editorial TripPlan", () => {
    const converted = convertFinalPlanToEditorialTrip(
      demoFinalPlans["plan-experience"],
      demoWorkspace,
    );
    expect(converted.id).toBe("demo-five-person");
    expect(converted.destination.name).toBe("青岛");
    expect(converted.collaborativeUrl).toBe(
      "/trips/demo-five-person/collaborate",
    );
    expect(converted.days.some((d) => d.items.some((i) => i.isBranch))).toBe(
      true,
    );
  });

  it("streams SSE events from /api/canvas/stream for quick intents", async () => {
    const trip = CURATED_TRIP_PLANS[0];
    const req = new Request("http://localhost/api/canvas/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trip,
        prompt: "下午下雨了，切换室内备选",
        quickIntent: "indoor_rain",
        targetDayIndex: 1,
      }),
    });

    const res = await streamCanvasPost(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const text = await res.text();
    const events = text
      .split("\n\n")
      .map((block) => block.trim())
      .filter((block) => block.startsWith("data: "))
      .map((block) => JSON.parse(block.slice(6)) as CanvasStreamEvent);

    const types = events.map((e) => e.type);
    expect(types).toContain("start");
    expect(types).toContain("skeleton");
    expect(types).toContain("replace_day");
    expect(types).toContain("summary");
    expect(types[types.length - 1]).toBe("done");
  });
});
