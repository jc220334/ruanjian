import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as weatherRoute } from "@/app/api/weather/route";
import { resetMapAccessStateForTests } from "@/lib/maps/map-access";
import { resetBaiduWeatherDistrictCacheForTests } from "@/lib/providers";
import { resetWeatherCacheForTests } from "@/lib/services/weather-service";

function weatherRequest(params?: {
  memberId?: string;
  location?: string;
}) {
  const search = new URLSearchParams({
    tripId: "demo-five-person",
    location: params?.location ?? "青岛",
    startDate: "2026-12-12",
    endDate: "2026-12-13",
  });
  return new Request(`http://localhost/api/weather?${search}`, {
    headers: {
      "X-Demo-Member-Id": params?.memberId ?? "member-a",
    },
  });
}

function weatherResponse() {
  return Response.json({
    status: 0,
    result: {
      location: {
        country: "中国",
        province: "山东省",
        city: "青岛市",
        name: "青岛市",
        id: "370200",
      },
      now: {
        text: "晴",
        temp: 2,
        feels_like: -3,
        uptime: "20261210174000",
      },
      forecasts: [
        {
          text_day: "阴",
          text_night: "雨夹雪",
          high: 4,
          low: 0,
          date: "2026-12-12",
          week: "星期六",
        },
        {
          text_day: "晴",
          text_night: "晴",
          high: 5,
          low: -2,
          date: "2026-12-13",
          week: "星期日",
        },
      ],
      forecast_hours: [],
      indexes: [],
      alerts: [],
    },
  });
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "mock");
  vi.stubEnv("WEATHER_PROVIDER_MODE", "live");
  vi.stubEnv("WEATHER_PROVIDER_NAME", "baidu");
  vi.stubEnv("WEATHER_API_KEY", "");
  vi.stubEnv("MAP_API_KEY", "test-server-key");
  resetMapAccessStateForTests();
  resetBaiduWeatherDistrictCacheForTests();
  resetWeatherCacheForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
  resetBaiduWeatherDistrictCacheForTests();
  resetWeatherCacheForTests();
});

describe("B2-06 authenticated Baidu weather", () => {
  it("returns filtered real weather and caches repeated queries", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(weatherResponse());
    vi.stubGlobal("fetch", fetchFn);

    const first = await weatherRoute(weatherRequest());
    const firstPayload = (await first.json()) as {
      data: {
        cached: boolean;
        forecasts: Array<{ date: string }>;
        metadata: { sourceKind: string };
      };
    };
    expect(first.status).toBe(200);
    expect(firstPayload.data.cached).toBe(false);
    expect(firstPayload.data.forecasts.map((day) => day.date)).toEqual([
      "2026-12-12",
      "2026-12-13",
    ]);
    expect(firstPayload.data.metadata.sourceKind).toBe("weather_forecast");

    const second = await weatherRoute(weatherRequest());
    const secondPayload = (await second.json()) as {
      data: { cached: boolean };
    };
    expect(second.status).toBe(200);
    expect(secondPayload.data.cached).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("resolves an arbitrary city through geocoding and reverse geocoding", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          result: {
            location: { lat: 37.513, lng: 122.12 },
            level: "城市",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          result: {
            formatted_address: "山东省威海市环翠区",
            addressComponent: {
              province: "山东省",
              city: "威海市",
              district: "环翠区",
              adcode: "371002",
            },
          },
        }),
      )
      .mockResolvedValueOnce(weatherResponse());
    vi.stubGlobal("fetch", fetchFn);

    const first = await weatherRoute(
      weatherRequest({ location: "威海" }),
    );
    const firstPayload = (await first.json()) as {
      data: { cached: boolean; location: { districtId: string } };
    };
    expect(first.status).toBe(200);
    expect(firstPayload.data.cached).toBe(false);
    expect(firstPayload.data.location.districtId).toBe("370200");

    const second = await weatherRoute(
      weatherRequest({ location: "威海市" }),
    );
    const secondPayload = (await second.json()) as {
      data: { cached: boolean };
    };
    expect(second.status).toBe(200);
    expect(secondPayload.data.cached).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("rejects unknown members and unmapped locations without provider calls", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchFn);

    const forbidden = await weatherRoute(
      weatherRequest({ memberId: "unknown-member" }),
    );
    expect(forbidden.status).toBe(403);

    fetchFn
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          result: {
            location: { lat: 1, lng: 1 },
            level: "城市",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          status: 0,
          result: {
            formatted_address: "未知地区",
            addressComponent: {
              province: "",
              city: "",
              district: "",
              adcode: "",
            },
          },
        }),
      );

    const notFound = await weatherRoute(
      weatherRequest({ location: "不存在的地方" }),
    );
    const payload = (await notFound.json()) as {
      error: { code: string };
    };
    expect(notFound.status).toBe(400);
    expect(payload.error.code).toBe("WEATHER_DISTRICT_NOT_FOUND");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
