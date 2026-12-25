import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchBaiduWeather,
  resetBaiduWeatherDistrictCacheForTests,
  resolveBaiduWeatherDistrictId,
  WeatherProviderError,
} from "@/lib/providers";

describe("Baidu weather provider", () => {
  beforeEach(() => {
    resetBaiduWeatherDistrictCacheForTests();
  });

  it("normalizes current weather, forecasts, hourly data, and alerts", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 0,
        message: "success",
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
            rh: 60,
            wind_class: "6级",
            wind_dir: "西北风",
            prec_1h: 0,
            vis: 13800,
            aqi: 42,
            uvi: 0,
            pressure: 1016,
            uptime: "20261210174000",
          },
          forecasts: [
            {
              text_day: "多云",
              text_night: "雨夹雪",
              high: 4,
              low: 0,
              wc_day: "3~4级",
              wd_day: "北风",
              date: "2026-12-12",
              week: "星期六",
            },
          ],
          forecast_hours: [
            {
              text: "多云",
              temp_fc: 2,
              wind_class: "5~6级",
              wind_dir: "西北风",
              pop: 10,
              data_time: "2026-12-10 17:00:00",
            },
          ],
          indexes: [{ name: "穿衣指数", brief: "冷", detail: "建议穿棉衣" }],
          alerts: [{ title: "大风蓝色预警", type: "大风" }],
        },
      }),
    );

    const result = await fetchBaiduWeather(
      { districtId: "370200" },
      { apiKey: "test-server-key", fetchFn },
    );

    expect(result.location).toMatchObject({
      districtId: "370200",
      city: "青岛市",
    });
    expect(result.now).toMatchObject({
      text: "晴",
      temperatureC: 2,
      observedAt: "2026-12-10T17:40:00+08:00",
    });
    expect(result.forecasts[0]).toMatchObject({
      date: "2026-12-12",
      dayText: "多云",
      nightText: "雨夹雪",
      highC: 4,
      lowC: 0,
    });
    expect(result.hourlyForecasts[0]?.precipitationProbability).toBe(10);
    expect(result.alerts).toHaveLength(1);
    expect(result.metadata).toMatchObject({
      sourceKind: "weather_forecast",
      confidence: "estimated",
      requiresUserRecheck: true,
    });
    expect(JSON.stringify(result)).not.toContain("test-server-key");
  });

  it("uses static destinations and resolves other locations through geocoding", async () => {
    const staticResult = await resolveBaiduWeatherDistrictId("青岛市");
    expect(staticResult).toMatchObject({
      districtId: "370200",
      providerCalls: 0,
      cached: true,
    });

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
      );

    const first = await resolveBaiduWeatherDistrictId("威海", {
      apiKey: "test-server-key",
      fetchFn,
    });
    expect(first).toMatchObject({
      districtId: "371002",
      city: "威海市",
      district: "环翠区",
      source: "geocode",
      cached: false,
      providerCalls: 2,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const second = await resolveBaiduWeatherDistrictId("威海市", {
      apiKey: "test-server-key",
      fetchFn,
    });
    expect(second).toMatchObject({
      districtId: "371002",
      cached: true,
      providerCalls: 0,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("reports provider quota errors", async () => {

    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 4,
        message: "访问额度已用完",
      }),
    );
    await expect(
      fetchBaiduWeather(
        { districtId: "370200" },
        { apiKey: "test-server-key", fetchFn },
      ),
    ).rejects.toMatchObject({
      code: "WEATHER_PROVIDER_QUOTA_EXHAUSTED",
    } satisfies Partial<WeatherProviderError>);
  });
});
