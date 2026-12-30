import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as weatherRoute } from "@/app/api/weather/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import { resetMapAccessStateForTests } from "@/lib/maps/map-access";
import {
  fetchQWeather,
  resetQWeatherLocationCacheForTests,
  resolveQWeatherLocation,
} from "@/lib/providers";
import { resetWeatherCacheForTests } from "@/lib/services/weather-service";

const createdTripIds: string[] = [];

beforeEach(() => {
  resetMapAccessStateForTests();
  resetQWeatherLocationCacheForTests();
  resetWeatherCacheForTests();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
  resetQWeatherLocationCacheForTests();
  resetWeatherCacheForTests();
  await prisma.mapCacheEntry.deleteMany({
    where: {
      OR: [
        { key: { startsWith: "qweather-location:" } },
        { key: { startsWith: "weather:qweather:" } },
      ],
    },
  });
  await prisma.mapQuotaCounter.deleteMany({
    where: {
      scopeKey: { contains: "qweather-test" },
    },
  });
  for (const tripId of createdTripIds.splice(0)) {
    await prisma.trip.deleteMany({ where: { id: tripId } });
  }
});

describe("QWeather provider and persistent weather cache", () => {
  it("resolves city location, normalizes forecast, and maps API error codes", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          location: [
            {
              id: "101120201",
              name: "青岛",
              adm1: "山东省",
              adm2: "青岛市",
              country: "中国",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          updateTime: "2026-12-12T08:00+08:00",
          now: {
            obsTime: "2026-12-12T07:55+08:00",
            temp: "5",
            feelsLike: "2",
            text: "多云",
            windDir: "东北风",
            windScale: "3",
            humidity: "65",
            precip: "0.0",
            pressure: "1021",
            vis: "12",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          daily: [
            {
              fxDate: "2026-12-12",
              tempMax: "9",
              tempMin: "2",
              textDay: "晴",
              textNight: "多云",
              windDirDay: "东北风",
              windScaleDay: "3-4",
              windDirNight: "北风",
              windScaleNight: "2",
              precip: "0.0",
              uvIndex: "4",
            },
            {
              fxDate: "2026-12-13",
              tempMax: "7",
              tempMin: "1",
              textDay: "小雨",
              textNight: "阴",
              precip: "2.3",
              uvIndex: "1",
            },
          ],
        }),
      );

    const loc = await resolveQWeatherLocation("青岛", {
      apiKey: "qw-test-key",
      apiHost: "https://custom.qweatherapi.com",
      fetchFn,
    });
    expect(loc).toMatchObject({
      locationId: "101120201",
      name: "青岛",
      province: "山东省",
      city: "青岛市",
      providerCalls: 1,
    });

    const weather = await fetchQWeather(
      {
        locationId: "101120201",
        locationMeta: { name: "青岛", city: "青岛市", province: "山东省" },
      },
      {
        apiKey: "qw-test-key",
        apiHost: "https://custom.qweatherapi.com",
        fetchFn,
      },
    );
    expect(weather.metadata).toMatchObject({
      provider: "qweather",
      sourceKind: "weather_forecast",
      confidence: "estimated",
      requiresUserRecheck: true,
    });
    expect(weather.now).toMatchObject({
      temperatureC: 5,
      visibilityMeters: 12000,
      windClass: "3级",
    });
    expect(weather.forecasts).toHaveLength(2);
    expect(weather.forecasts[1]?.precipitationProbability).toBe(70);
    expect(JSON.stringify(weather)).not.toContain("qw-test-key");

    // Quota error mapping
    const quotaFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: "429" }));
    await expect(
      resolveQWeatherLocation("大理", {
        apiKey: "qw-test-key",
        fetchFn: quotaFetch,
      }),
    ).rejects.toMatchObject({
      code: "WEATHER_PROVIDER_QUOTA_EXHAUSTED",
    });
  });

  it("persists QWeather forecasts in MapCacheEntry across L1 cache resets in DB mode", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("WEATHER_PROVIDER_MODE", "live");
    vi.stubEnv("WEATHER_PROVIDER_NAME", "qweather");
    vi.stubEnv("WEATHER_API_KEY", "qw-db-test-key");
    vi.stubEnv("QWEATHER_API_HOST", "https://custom.qweatherapi.com");

    const trip = await createTripInDatabase({
      title: "QWeather持久缓存测试",
      origin: "北京",
      destinationPreference: "大理",
      expectedMemberCount: 2,
      startAt: "2026-12-12T09:00:00+08:00",
      endAt: "2026-12-13T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 60000 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: true,
    });
    createdTripIds.push(trip.tripId);

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          location: [
            {
              id: "101290201",
              name: "大理",
              adm1: "云南省",
              adm2: "大理白族自治州",
              country: "中国",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          now: { temp: "16", text: "晴" },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          code: "200",
          daily: [
            {
              fxDate: "2026-12-12",
              tempMax: "19",
              tempMin: "7",
              textDay: "晴",
              precip: "0",
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchFn);

    const makeReq = () =>
      new Request(
        `http://localhost/api/weather?tripId=${encodeURIComponent(trip.tripId)}&location=${encodeURIComponent("大理")}&startDate=2026-12-12&endDate=2026-12-13`,
        {
          headers: {
            cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(trip.sessionToken)}`,
          },
        },
      );

    const first = await weatherRoute(makeReq());
    const firstPayload = (await first.json()) as {
      data: { cached: boolean; metadata: { provider: string } };
    };
    expect(first.status).toBe(200);
    expect(firstPayload.data.cached).toBe(false);
    expect(firstPayload.data.metadata.provider).toBe("qweather");
    expect(fetchFn).toHaveBeenCalledTimes(3);

    // Clear L1 memory caches to simulate restart
    resetWeatherCacheForTests();
    resetQWeatherLocationCacheForTests();

    const second = await weatherRoute(makeReq());
    const secondPayload = (await second.json()) as {
      data: { cached: boolean; metadata: { provider: string } };
    };
    expect(second.status).toBe(200);
    expect(secondPayload.data.cached).toBe(true);
    expect(secondPayload.data.metadata.provider).toBe("qweather");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("falls back to Baidu Weather using MAP_API_KEY when qweather lacks QWEATHER_API_HOST", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "mock");
    vi.stubEnv("WEATHER_PROVIDER_MODE", "live");
    vi.stubEnv("WEATHER_PROVIDER_NAME", "qweather");
    vi.stubEnv("WEATHER_API_KEY", "qw-legacy-key");
    vi.stubEnv("QWEATHER_API_HOST", "");
    vi.stubEnv("BAIDU_WEATHER_API_KEY", "");
    vi.stubEnv("MAP_API_KEY", "baidu-map-ak");

    const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        status: 0,
        result: {
          location: {
            country: "中国",
            province: "山东省",
            city: "青岛市",
            name: "青岛市",
            id: "370200",
          },
          now: { text: "多云", temp: 8, uptime: "20261230180000" },
          forecasts: [
            {
              date: "2026-12-05",
              week: "星期六",
              text_day: "多云",
              text_night: "晴",
              high: 9,
              low: 2,
            },
          ],
          forecast_hours: [],
          indexes: [],
          alerts: [],
        },
      }),
    );
    vi.stubGlobal("fetch", fetchFn);

    const res = await weatherRoute(
      new Request(
        "http://localhost/api/weather?tripId=public-editorial&location=%E9%9D%92%E5%B2%9B&startDate=2026-12-05&endDate=2026-12-06",
      ),
    );
    const payload = (await res.json()) as {
      data: {
        now: { text: string; temperatureC: number };
        metadata: { provider: string };
      };
    };

    expect(res.status).toBe(200);
    expect(payload.data.metadata.provider).toBe("baidu");
    expect(payload.data.now).toMatchObject({ text: "多云", temperatureC: 8 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchFn.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("https://api.map.baidu.com/weather/v1/");
    expect(calledUrl).toContain("ak=baidu-map-ak");
    expect(calledUrl).not.toContain("qw-legacy-key");
  });
});
