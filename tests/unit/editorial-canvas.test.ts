import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as streamCanvasPost } from "@/app/api/canvas/stream/route";
import {
  CURATED_TRIP_PLANS,
  DEMO_FIVE_PERSON_TRAVELOGUE,
  convertFinalPlanToEditorialTrip,
} from "@/lib/editorial-trips";
import { hydrateFinalPlanCoordinates } from "@/lib/editorial-plan-coordinates";
import {
  areBaiduPointsWithinViewport,
  computeBaiduFitViewport,
  computeFitBounds,
  detectDayDetour,
  estimateTransitBetween,
  haversineKm,
  optimizeDayOrder,
  projectBaiduPointToPixel,
  recalculateDayTransits,
  toBd09Coords,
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
      expect(trip.themes && trip.themes.length).toBeGreaterThan(0);
      expect(
        trip.recommendedOrigins && trip.recommendedOrigins.length,
      ).toBeGreaterThan(0);
      const coverPath = path.join(process.cwd(), "public", trip.coverUrl ?? "");
      expect(fs.existsSync(coverPath)).toBe(true);
      for (const day of trip.days) {
        for (const item of day.items) {
          expect(item.coordinates[0]).toBeGreaterThan(70);
          expect(item.coordinates[1]).toBeGreaterThan(15);
          const itemCoverPath = path.join(process.cwd(), "public", item.coverUrl);
          expect(fs.existsSync(itemCoverPath)).toBe(true);
        }
      }
      for (const poi of trip.nearbyPois ?? []) {
        const poiCoverPath = path.join(process.cwd(), "public", poi.coverUrl);
        expect(fs.existsSync(poiCoverPath)).toBe(true);
      }
    }

    const qingdao = CURATED_TRIP_PLANS.find((t) => t.id === "qingdao-weekend");
    expect(qingdao).toBeDefined();
    const qingdaoImages = qingdao!.days.flatMap((d) =>
      d.items.map((i) => i.coverUrl),
    );
    expect(qingdaoImages).not.toContain("/images/china/xiamen-gulangyu.jpg");
    expect(qingdaoImages).not.toContain("/images/china/qinhuangdao-beidaihe.jpg");

    const threeDayHighBudgetFromBeijing = CURATED_TRIP_PLANS.filter(
      (trip) =>
        trip.days.length >= 3 &&
        (trip.estimatedBudgetYuan ?? 0) > 1500 &&
        trip.recommendedOrigins?.some((origin) => origin.city === "北京"),
    );
    expect(threeDayHighBudgetFromBeijing.length).toBeGreaterThanOrEqual(4);

    const twoDayHighBudgetFromBeijing = CURATED_TRIP_PLANS.filter(
      (trip) =>
        trip.days.length === 2 &&
        (trip.estimatedBudgetYuan ?? 0) > 1500 &&
        trip.recommendedOrigins?.some((origin) => origin.city === "北京"),
    );
    expect(twoDayHighBudgetFromBeijing.length).toBeGreaterThanOrEqual(2);
  });

  it("supports asymmetric safe padding in computeFitBounds", () => {
    const fitted = computeFitBounds(
      [
        [120.32, 36.06],
        [120.36, 36.08],
      ],
      720,
      560,
      { top: 68, right: 152, bottom: 76, left: 68 },
    );
    expect(fitted.zoom).toBeGreaterThan(9.2);
    expect(fitted.zoom).toBeLessThanOrEqual(15.2);
    expect(fitted.center[0]).toBeGreaterThan(120.34);
  });

  it("computes stable Baidu viewport for Qingdao Day 1 without zoom overshoot", () => {
    const qingdaoDay1Bd: [number, number][] = [
      [120.3198, 36.0604],
      [120.3302, 36.0642],
      [120.3358, 36.0631],
      [120.3652, 36.0825],
    ].map((pt) => toBd09Coords(pt as [number, number], "gcj02"));

    for (const [w, h] of [
      [720, 560],
      [650, 380],
    ]) {
      const padding = {
        top: Math.max(48, Math.min(82, Math.round(h * 0.16))),
        right: Math.max(56, Math.min(96, Math.round(w * 0.16))),
        bottom: Math.max(52, Math.min(82, Math.round(h * 0.16))),
        left: Math.max(56, Math.min(96, Math.round(w * 0.16))),
      };
      const fitted = computeBaiduFitViewport(qingdaoDay1Bd, w, h, padding);
      expect(fitted.zoom).toBeGreaterThanOrEqual(13.8);
      expect(fitted.zoom).toBeLessThanOrEqual(15.5);
      for (const pt of qingdaoDay1Bd) {
        const px = projectBaiduPointToPixel(
          pt,
          fitted.center,
          fitted.zoom,
          w,
          h,
        );
        expect(px.x).toBeGreaterThanOrEqual(padding.left - 2);
        expect(px.x).toBeLessThanOrEqual(w - padding.right + 2);
        expect(px.y).toBeGreaterThanOrEqual(padding.top - 2);
        expect(px.y).toBeLessThanOrEqual(h - padding.bottom + 2);
      }
      expect(
        areBaiduPointsWithinViewport(
          qingdaoDay1Bd,
          { center: fitted.center, zoom: fitted.zoom, width: w, height: h },
          24,
        ),
      ).toBe(true);
    }

    // Single point and near-identical points clamp to singlePointZoom (<= maxZoom)
    const single = computeBaiduFitViewport([qingdaoDay1Bd[0]!], 720, 560, 64);
    expect(single.zoom).toBe(15);
    const twin = computeBaiduFitViewport(
      [qingdaoDay1Bd[0]!, [qingdaoDay1Bd[0]![0] + 0.00005, qingdaoDay1Bd[0]![1]]],
      720,
      560,
      64,
      { maxZoom: 14.2 },
    );
    expect(twin.zoom).toBe(14.2);

    // Huge padding on small container is proportionally clamped
    const compact = computeBaiduFitViewport(qingdaoDay1Bd, 260, 220, {
      top: 120,
      right: 140,
      bottom: 120,
      left: 140,
    });
    expect(Number.isFinite(compact.zoom)).toBe(true);
    expect(compact.zoom).toBeGreaterThanOrEqual(7);
    expect(compact.zoom).toBeLessThanOrEqual(16.5);

    // Containment returns false when a road detour extends outside viewport
    const desktopFit = computeBaiduFitViewport(qingdaoDay1Bd, 720, 560, 64);
    const detourPoint: [number, number] = [
      desktopFit.center[0] + 0.18,
      desktopFit.center[1] + 0.12,
    ];
    expect(
      areBaiduPointsWithinViewport(
        [...qingdaoDay1Bd, detourPoint],
        {
          center: desktopFit.center,
          zoom: desktopFit.zoom,
          width: 720,
          height: 560,
        },
        24,
      ),
    ).toBe(false);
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

  it("keeps real selected-place coordinates and centers a non-template city on them", () => {
    const source = demoFinalPlans["plan-experience"];
    const sharedSegments = [
      {
        ...source.sharedSegments[0]!,
        id: "chengdu-kuanzhai",
        title: "宽窄巷子",
        location: "四川省成都市青羊区宽巷子27号",
        coordinates: [104.0599, 30.6703] as [number, number],
        coordSystem: "bd09" as const,
      },
      {
        ...source.sharedSegments[1]!,
        id: "chengdu-museum",
        title: "成都博物馆",
        location: "四川省成都市青羊区小河街1号",
        coordinates: [104.0701, 30.6634] as [number, number],
        coordSystem: "bd09" as const,
      },
    ];
    const converted = convertFinalPlanToEditorialTrip(
      {
        ...source,
        title: "成都城市漫游",
        sharedSegments,
        branches: [],
      },
      {
        ...demoWorkspace,
        trip: {
          ...demoWorkspace.trip,
          destinationPreference: "成都",
          startAt: "2026-12-18T09:00:00+08:00",
          endAt: "2026-12-19T18:00:00+08:00",
        },
      },
    );

    expect(converted.destination.name).toBe("成都");
    expect(converted.destination.center[0]).toBeCloseTo(104.065, 4);
    expect(converted.destination.center[1]).toBeCloseTo(30.66685, 4);
    expect(converted.destination.coordSystem).toBe("bd09");
    const items = converted.days.flatMap((day) => day.items);
    expect(items.find((item) => item.id === "chengdu-kuanzhai")?.coordinates).toEqual(
      [104.0599, 30.6703],
    );
    expect(items.find((item) => item.id === "chengdu-museum")?.coordinates).toEqual(
      [104.0701, 30.6634],
    );
  });

  it("geocodes legacy addresses once and anchors generic meal stops to real places", async () => {
    const source = demoFinalPlans["plan-experience"].sharedSegments[0]!;
    const plan = {
      ...demoFinalPlans["plan-experience"],
      branches: [],
      sharedSegments: [
        {
          ...source,
          id: "legacy-place-a",
          title: "宽窄巷子",
          location: "四川省成都市青羊区宽巷子27号",
          coordinates: undefined,
          coordSystem: undefined,
        },
        {
          ...source,
          id: "legacy-meal",
          title: "午餐时间",
          location: "就近用餐，具体餐厅待确认",
          coordinates: undefined,
          coordSystem: undefined,
        },
        {
          ...source,
          id: "legacy-place-b",
          title: "成都博物馆",
          location: "四川省成都市青羊区小河街1号",
          coordinates: undefined,
          coordSystem: undefined,
        },
      ],
    };
    const geocode = vi.fn(async ({ address }: { address: string }) =>
      address.includes("宽巷子")
        ? { longitude: 104.0599, latitude: 30.6703 }
        : { longitude: 104.0701, latitude: 30.6634 },
    );

    const hydrated = await hydrateFinalPlanCoordinates(plan, "成都", geocode);

    expect(hydrated.changed).toBe(true);
    expect(geocode).toHaveBeenCalledTimes(2);
    expect(hydrated.plan.sharedSegments[0]?.coordinates).toEqual([
      104.0599, 30.6703,
    ]);
    expect(hydrated.plan.sharedSegments[1]?.coordinates).toEqual([
      104.0599, 30.6703,
    ]);
    expect(hydrated.plan.sharedSegments[2]?.coordinates).toEqual([
      104.0701, 30.6634,
    ]);
    expect(
      hydrated.plan.sharedSegments.every(
        (segment) => segment.coordSystem === "bd09",
      ),
    ).toBe(true);
  });

  it("provides a complete and realistic five-person Qingdao travelogue", () => {
    const trip = DEMO_FIVE_PERSON_TRAVELOGUE;
    const items = trip.days.flatMap((day) => day.items);
    expect(trip.days).toHaveLength(2);
    expect(items.length).toBeGreaterThanOrEqual(14);
    expect(items.filter((item) => item.isBranch).length).toBeGreaterThanOrEqual(
      4,
    );

    const sharedStack = items.find((item) =>
      item.name.includes("栈桥回澜阁"),
    );
    expect(sharedStack?.participants).toHaveLength(5);
    const badaguan = items.find((item) => item.name.includes("八大关"));
    expect(badaguan?.participants).toEqual(["小张", "小李", "小陈", "小周"]);
    expect(items.some((item) => item.name.includes("小王提前返程"))).toBe(true);
    expect(items.some((item) => item.name.includes("小李晚班"))).toBe(true);
    expect(
      items.every((item) =>
        fs.existsSync(path.join(process.cwd(), "public", item.coverUrl)),
      ),
    ).toBe(true);
  });

  it("assigns selected places to each day by their actual scheduled date", () => {
    const source = demoFinalPlans["plan-experience"];
    const firstSegment = source.sharedSegments[0]!;
    const threeDayPlan = {
      ...source,
      sharedSegments: [
        {
          ...firstSegment,
          id: "day-1-stop",
          title: "第一天人民公园",
          startAt: "2026-12-18T10:00:00+08:00",
          endAt: "2026-12-18T11:30:00+08:00",
        },
        {
          ...firstSegment,
          id: "day-2-stop",
          title: "第二天宽窄巷子",
          startAt: "2026-12-19T10:00:00+08:00",
          endAt: "2026-12-19T11:30:00+08:00",
        },
        {
          ...firstSegment,
          id: "day-3-stop",
          title: "第三天文殊院",
          startAt: "2026-12-20T10:00:00+08:00",
          endAt: "2026-12-20T11:30:00+08:00",
        },
      ],
      branches: [],
    };
    const converted = convertFinalPlanToEditorialTrip(threeDayPlan, {
      ...demoWorkspace,
      trip: {
        ...demoWorkspace.trip,
        startAt: "2026-12-18T09:00:00+08:00",
        endAt: "2026-12-20T18:00:00+08:00",
      },
    });

    expect(converted.days).toHaveLength(3);
    expect(converted.days.map((day) => day.items[0]?.name)).toEqual([
      "第一天人民公园",
      "第二天宽窄巷子",
      "第三天文殊院",
    ]);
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

  it("streams real LLM NDJSON chunks incrementally and falls back on upstream failure", async () => {
    vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "live");
    vi.stubEnv("DEEPSEEK_API_KEY", "test-stream-key");
    vi.stubEnv("DEEPSEEK_API_BASE_URL", "https://deepseek.test/v1");

    const trip = CURATED_TRIP_PLANS[0];
    const ndjson = [
      JSON.stringify({
        type: "item",
        name: "栈桥海边咖啡馆",
        category: "cafe",
        lng: trip.destination.center[0] + 0.01,
        lat: trip.destination.center[1] + 0.01,
        startTime: "16:00",
        durationMin: 60,
        tags: ["海景", "咖啡"],
        aiNote: "临海窗位适合看落日",
        estimatedCostYuan: 42,
      }),
      JSON.stringify({
        type: "meta",
        mode: "append",
        summary: "已流式添加栈桥海边咖啡馆。",
      }),
    ].join("\n");

    const sseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder();
        const mid = Math.floor(ndjson.length / 2);
        const chunks = [ndjson.slice(0, mid), ndjson.slice(mid)];
        for (const content of chunks) {
          controller.enqueue(
            enc.encode(
              `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`,
            ),
          );
        }
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
        controller.close();
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(sseBody, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        }),
      ),
    );

    const liveRes = await streamCanvasPost(
      new Request("http://localhost/api/canvas/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-test-enable-live-stream": "true",
        },
        body: JSON.stringify({
          trip,
          prompt: "加一家海边咖啡",
          quickIntent: "food",
          targetDayIndex: 1,
        }),
      }),
    );
    const liveEvents = (await liveRes.text())
      .split("\n\n")
      .map((block) => block.trim())
      .filter((block) => block.startsWith("data: "))
      .map((block) => JSON.parse(block.slice(6)) as CanvasStreamEvent);
    expect(liveEvents.some((e) => e.type === "item" && e.item.name === "栈桥海边咖啡馆")).toBe(true);
    const liveSummary = liveEvents.find((e) => e.type === "summary");
    expect(liveSummary && liveSummary.type === "summary" ? liveSummary.providerMode : null).toBe("live");

    // Upstream failure falls back gracefully to curated mode
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("upstream down")),
    );
    const fallbackRes = await streamCanvasPost(
      new Request("http://localhost/api/canvas/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-test-enable-live-stream": "true",
        },
        body: JSON.stringify({
          trip,
          prompt: "加一家海边咖啡",
          quickIntent: "food",
          targetDayIndex: 1,
        }),
      }),
    );
    const fallbackEvents = (await fallbackRes.text())
      .split("\n\n")
      .map((block) => block.trim())
      .filter((block) => block.startsWith("data: "))
      .map((block) => JSON.parse(block.slice(6)) as CanvasStreamEvent);
    const fallbackSummary = fallbackEvents.find((e) => e.type === "summary");
    expect(
      fallbackSummary && fallbackSummary.type === "summary"
        ? fallbackSummary.providerMode
        : null,
    ).toBe("curated");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
