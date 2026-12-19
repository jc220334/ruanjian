import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as weatherRoute } from "@/app/api/weather/route";
import { resetMapAccessStateForTests } from "@/lib/maps/map-access";
import { diffPlanVersions } from "@/lib/plan-version-diff";
import {
  resetBaiduWeatherDistrictCacheForTests,
  resetQWeatherLocationCacheForTests,
  type WeatherResult,
} from "@/lib/providers";
import { resetWeatherCacheForTests } from "@/lib/services/weather-service";
import {
  generateTripIcs,
  generateWechatBroadcastText,
  renderTripPosterSvg,
} from "@/lib/trip-export";
import { analyzeWeatherRisks, isOutdoorStop } from "@/lib/weather-risk";
import type { FinalTripPlan, TripWorkspaceV04 } from "@/types/trip";

const sampleFinal: FinalTripPlan = {
  tripId: "trip-1",
  planId: "plan-1",
  title: "青岛两日慢游",
  status: "confirmed",
  version: 1,
  isDemo: false,
  dataConfidence: "estimated",
  sharedSegments: [
    {
      id: "seg-1",
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-19T11:00:00+08:00",
      title: "栈桥看海",
      location: "市南区栈桥",
      participantIds: ["m1", "m2"],
      status: "planned",
    },
    {
      id: "seg-2",
      startAt: "2026-12-19T14:00:00+08:00",
      endAt: "2026-12-19T16:00:00+08:00",
      title: "青岛美术馆",
      location: "大学路",
      participantIds: ["m1", "m2"],
      status: "planned",
    },
  ],
  branches: [
    {
      id: "br-1",
      kind: "return_transport",
      title: "小李提前返程",
      participantIds: ["m2"],
      startAt: "2026-12-20T17:00:00+08:00",
      endAt: "2026-12-20T20:00:00+08:00",
      detail: "G198 高铁",
      status: "planned",
    },
  ],
  costItems: [],
  totals: {
    teamTotalCents: 100000,
    memberTotals: [
      { memberId: "m1", costCents: 50000 },
      { memberId: "m2", costCents: 50000 },
    ],
  },
  tasks: [
    {
      id: "t1",
      title: "带雨伞",
      ownerMemberId: "m1",
      dueAt: "2026-12-19T08:00:00+08:00",
      status: "todo",
    },
  ],
  risks: [],
};

const sampleWorkspace: TripWorkspaceV04 = {
  trip: {
    id: "trip-1",
    title: "青岛两日慢游",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    status: "confirmed",
    isDemo: false,
  },
  members: [
    { id: "m1", name: "小张", role: "organizer", budgetStatus: "within" },
    { id: "m2", name: "小李", role: "member", budgetStatus: "within" },
  ],
  signals: [],
  consensus: { agreed: [], conflicts: [], unknowns: [] },
  nextPage: "/trips/trip-1/plan",
  sharedState: {
    currentPlanId: "plan-1",
    currentVersion: 1,
    publishedByMemberId: "m1",
    publishedAt: "2026-12-18T10:00:00+08:00",
    lastUpdatedAt: "2026-12-18T10:00:00+08:00",
    pendingConflictMemberIds: [],
    unresolvedBlockingConflictIds: [],
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
  resetWeatherCacheForTests();
  resetBaiduWeatherDistrictCacheForTests();
  resetQWeatherLocationCacheForTests();
});

describe("Export, weather risk, diff, and dual-key weather helpers", () => {
  it("generates valid RFC 5545 .ics calendars with personal branch filtering", () => {
    const teamIcs = generateTripIcs({
      final: sampleFinal,
      workspace: sampleWorkspace,
      personalOnly: false,
      viewerMemberId: "m1",
    });
    expect(teamIcs).toContain("BEGIN:VCALENDAR");
    expect(teamIcs).toContain("END:VCALENDAR");
    expect(teamIcs).toContain("BEGIN:VALARM");
    expect(teamIcs).toContain("小李提前返程");

    const m1Ics = generateTripIcs({
      final: sampleFinal,
      workspace: sampleWorkspace,
      personalOnly: true,
      viewerMemberId: "m1",
    });
    expect(m1Ics).not.toContain("小李提前返程");

    const m2Ics = generateTripIcs({
      final: sampleFinal,
      workspace: sampleWorkspace,
      personalOnly: true,
      viewerMemberId: "m2",
    });
    expect(m2Ics).toContain("小李提前返程");
  });

  it("generates WeChat broadcast text and self-contained SVG poster", () => {
    const text = generateWechatBroadcastText({
      final: sampleFinal,
      workspace: sampleWorkspace,
      weatherSummary: "和风天气 · 小雨 8℃",
    });
    expect(text).toContain("青岛两日慢游");
    expect(text).toContain("栈桥看海");
    expect(text).toContain("带雨伞");
    expect(text).toContain("¥1000");

    const svg = renderTripPosterSvg({
      final: sampleFinal,
      workspace: sampleWorkspace,
      weatherSummary: "和风天气 · 小雨 8℃",
    });
    expect(svg).toContain("<svg");
    expect(svg).toContain("栈桥看海");
    expect(svg).toContain("</svg>");
  });

  it("detects rain risks on outdoor stops while sparing indoor stops", () => {
    expect(isOutdoorStop("栈桥看海")).toBe(true);
    expect(isOutdoorStop("青岛美术馆")).toBe(false);

    const rainyWeather: WeatherResult = {
      location: {
        districtId: "370200",
        name: "青岛",
        country: "中国",
        province: "山东",
        city: "青岛",
      },
      now: {
        text: "小雨",
        temperatureC: 8,
        feelsLikeC: 6,
        humidityPercent: 80,
        windDirection: "东北风",
        windClass: "4级",
        precipitationMmLastHour: 1,
        visibilityMeters: 6000,
        aqi: null,
        uvi: null,
        pressureHpa: null,
        observedAt: null,
      },
      forecasts: [
        {
          date: "2026-12-19",
          week: "星期六",
          dayText: "小雨",
          nightText: "阴",
          highC: 9,
          lowC: 4,
          dayWindDirection: "东北风",
          dayWindClass: "4级",
          nightWindDirection: "北风",
          nightWindClass: "3级",
          precipitationProbability: 70,
        },
      ],
      hourlyForecasts: [],
      indexes: [],
      alerts: [],
      metadata: {
        provider: "qweather",
        sourceKind: "weather_forecast",
        confidence: "estimated",
        requiresUserRecheck: true,
        fetchedAt: new Date().toISOString(),
      },
    };

    const analysis = analyzeWeatherRisks({
      weather: rainyWeather,
      stops: [
        { id: "seg-1", title: "栈桥看海", date: "2026-12-19" },
        { id: "seg-2", title: "青岛美术馆", date: "2026-12-19" },
      ],
    });
    expect(analysis.hasRisk).toBe(true);
    expect(analysis.impactedStopIds).toEqual(["seg-1"]);
  });

  it("diffs two plan versions across segments, branches, and member costs", () => {
    const target: FinalTripPlan = {
      ...sampleFinal,
      version: 2,
      sharedSegments: [
        {
          ...sampleFinal.sharedSegments[0],
          startAt: "2026-12-19T10:00:00+08:00",
        },
        {
          id: "seg-3",
          startAt: "2026-12-19T16:30:00+08:00",
          endAt: "2026-12-19T18:00:00+08:00",
          title: "信号山日落",
          location: "市南区",
          participantIds: ["m1", "m2"],
          status: "planned",
        },
      ],
      totals: {
        teamTotalCents: 112000,
        memberTotals: [
          { memberId: "m1", costCents: 56000 },
          { memberId: "m2", costCents: 56000 },
        ],
      },
    };

    const diff = diffPlanVersions(sampleFinal, target);
    expect(diff.segmentChanges.map((c) => `${c.kind}:${c.id}`).sort()).toEqual([
      "added:seg-3",
      "modified:seg-1",
      "removed:seg-2",
    ]);
    expect(diff.teamDeltaCents).toBe(12000);
    expect(diff.memberCostDiffs).toHaveLength(2);
  });

  it("decouples Baidu and QWeather keys in auto mode and supports public-editorial weather quota", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("WEATHER_PROVIDER_MODE", "live");
    vi.stubEnv("WEATHER_PROVIDER_NAME", "auto");
    vi.stubEnv("MAP_API_KEY", "");
    vi.stubEnv("BAIDU_WEATHER_API_KEY", "");
    vi.stubEnv("QWEATHER_API_KEY", "qw-only-key");
    vi.stubEnv("WEATHER_API_KEY", "");
    vi.stubEnv("QWEATHER_API_HOST", "https://custom.qweatherapi.com");

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          location: [{ id: "101120201", name: "青岛", adm1: "山东", adm2: "青岛" }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ code: "200", now: { temp: "6", text: "晴" } }),
      )
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          daily: [
            { fxDate: "2026-12-19", tempMax: "8", tempMin: "2", textDay: "晴", precip: "0" },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchFn);

    const res = await weatherRoute(
      new Request(
        "http://localhost/api/weather?tripId=public-editorial&location=%E9%9D%92%E5%B2%9B&startDate=2026-12-19&endDate=2026-12-19",
      ),
    );
    expect(res.status).toBe(200);
    const payload = (await res.json()) as {
      data: { metadata: { provider: string } };
    };
    expect(payload.data.metadata.provider).toBe("qweather");
    // Ensures Baidu was NOT called with the QWeather key!
    expect(fetchFn.mock.calls.every(([url]) => String(url).includes("qweather"))).toBe(true);
  });
});
