import { z } from "zod";

import {
  geocodeBaiduAddress,
  MapProviderError,
  reverseGeocodeBaiduLocation,
  type BaiduMapOptions,
} from "./baidu-map-provider";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { prisma } from "@/lib/db";

const BAIDU_WEATHER_BASE_URL = "https://api.map.baidu.com";

const OptionalNumberSchema = z.preprocess(
  (value) => (value === "" || value == null ? undefined : value),
  z.coerce.number().optional(),
);

const BaiduWeatherNowSchema = z
  .object({
    text: z.string().optional(),
    temp: OptionalNumberSchema,
    feels_like: OptionalNumberSchema,
    rh: OptionalNumberSchema,
    wind_class: z.string().optional(),
    wind_dir: z.string().optional(),
    prec_1h: OptionalNumberSchema,
    clouds: OptionalNumberSchema,
    vis: OptionalNumberSchema,
    aqi: OptionalNumberSchema,
    uvi: OptionalNumberSchema,
    pressure: OptionalNumberSchema,
    uptime: z.string().optional(),
  })
  .passthrough();

const BaiduWeatherForecastSchema = z
  .object({
    text_day: z.string().optional(),
    text_night: z.string().optional(),
    high: z.coerce.number(),
    low: z.coerce.number(),
    wc_day: z.string().optional(),
    wd_day: z.string().optional(),
    wc_night: z.string().optional(),
    wd_night: z.string().optional(),
    pop: OptionalNumberSchema,
    date: z.string(),
    week: z.string().optional(),
  })
  .passthrough();

const BaiduWeatherHourlySchema = z
  .object({
    text: z.string().optional(),
    temp_fc: z.coerce.number(),
    wind_class: z.string().optional(),
    wind_dir: z.string().optional(),
    pop: OptionalNumberSchema,
    data_time: z.string(),
  })
  .passthrough();

const BaiduWeatherResponseSchema = z
  .object({
    status: z.coerce.number(),
    message: z.string().optional(),
    result: z
      .object({
        location: z
          .object({
            country: z.string().optional(),
            province: z.string().optional(),
            city: z.string().optional(),
            name: z.string(),
            id: z.string(),
          })
          .passthrough(),
        now: BaiduWeatherNowSchema.optional(),
        forecasts: z.array(BaiduWeatherForecastSchema).default([]),
        forecast_hours: z.array(BaiduWeatherHourlySchema).default([]),
        indexes: z
          .array(
            z
              .object({
                name: z.string(),
                brief: z.string().optional(),
                detail: z.string().optional(),
              })
              .passthrough(),
          )
          .default([]),
        alerts: z
          .array(z.record(z.string(), z.unknown()))
          .default([]),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export type BaiduWeatherInput = {
  districtId: string;
};

export type WeatherForecastDay = {
  date: string;
  week: string | null;
  dayText: string | null;
  nightText: string | null;
  highC: number;
  lowC: number;
  dayWindDirection: string | null;
  dayWindClass: string | null;
  nightWindDirection: string | null;
  nightWindClass: string | null;
  precipitationProbability: number | null;
};

export type WeatherHourlyForecast = {
  at: string;
  text: string | null;
  temperatureC: number;
  windDirection: string | null;
  windClass: string | null;
  precipitationProbability: number | null;
};

export type WeatherResult = {
  location: {
    districtId: string;
    name: string;
    country: string | null;
    province: string | null;
    city: string | null;
  };
  now: {
    text: string | null;
    temperatureC: number | null;
    feelsLikeC: number | null;
    humidityPercent: number | null;
    windDirection: string | null;
    windClass: string | null;
    precipitationMmLastHour: number | null;
    visibilityMeters: number | null;
    aqi: number | null;
    uvi: number | null;
    pressureHpa: number | null;
    observedAt: string | null;
  } | null;
  forecasts: WeatherForecastDay[];
  hourlyForecasts: WeatherHourlyForecast[];
  indexes: Array<{
    name: string;
    brief: string | null;
    detail: string | null;
  }>;
  alerts: Array<Record<string, unknown>>;
  metadata: {
    provider: "baidu" | "qweather";
    sourceKind: "weather_forecast";
    confidence: "estimated";
    requiresUserRecheck: true;
    fetchedAt: string;
  };
};

export class WeatherProviderError extends Error {
  constructor(
    public readonly code:
      | "WEATHER_PROVIDER_CONFIG"
      | "WEATHER_PROVIDER_ERROR"
      | "WEATHER_PROVIDER_QUOTA_EXHAUSTED"
      | "WEATHER_PROVIDER_TIMEOUT"
      | "WEATHER_INVALID_RESPONSE"
      | "WEATHER_DISTRICT_NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "WeatherProviderError";
  }
}

type BaiduWeatherOptions = {
  apiKey?: string;
  fetchFn?: typeof fetch;
};

type WeatherDistrictOptions = BaiduMapOptions & {
  beforeProviderCall?: () => void | Promise<void>;
};

export type WeatherDistrictResolution = {
  districtId: string | null;
  displayName: string;
  province: string | null;
  city: string | null;
  district: string | null;
  source: "input" | "static" | "geocode";
  cached: boolean;
  providerCalls: number;
};

type WeatherDistrictCacheEntry = {
  expiresAt: number;
  value: WeatherDistrictResolution;
};

const globalWeatherDistrict = globalThis as typeof globalThis & {
  __weekendWeatherDistrictCache?: Map<
    string,
    WeatherDistrictCacheEntry
  >;
  __weekendWeatherDistrictPending?: Map<
    string,
    Promise<WeatherDistrictResolution>
  >;
};

function getDistrictCache(): Map<string, WeatherDistrictCacheEntry> {
  if (!globalWeatherDistrict.__weekendWeatherDistrictCache) {
    globalWeatherDistrict.__weekendWeatherDistrictCache = new Map();
  }
  return globalWeatherDistrict.__weekendWeatherDistrictCache;
}

function getPendingDistricts(): Map<
  string,
  Promise<WeatherDistrictResolution>
> {
  if (!globalWeatherDistrict.__weekendWeatherDistrictPending) {
    globalWeatherDistrict.__weekendWeatherDistrictPending = new Map();
  }
  return globalWeatherDistrict.__weekendWeatherDistrictPending;
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function normalizeLocation(location: string): string {
  return location.trim().replace(/\s+/g, "").replace(/市$/, "");
}

function resolveApiKey(override: string | undefined): string {
  const providerName =
    process.env.WEATHER_PROVIDER_NAME?.trim().toLowerCase() ?? "";
  const key = (
    override !== undefined
      ? override
      : process.env.BAIDU_WEATHER_API_KEY?.trim() ||
        (providerName === "auto" || providerName === "qweather"
          ? process.env.MAP_API_KEY?.trim()
          : process.env.WEATHER_API_KEY?.trim() ||
            process.env.MAP_API_KEY?.trim()) ||
        ""
  ).trim();
  if (!key) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_CONFIG",
      "百度天气服务端AK未配置",
    );
  }
  return key;
}

function formatBaiduTime(value: string | undefined): string | null {
  if (!value || !/^\d{14}$/.test(value)) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(
    6,
    8,
  )}T${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(
    12,
    14,
  )}+08:00`;
}

export async function fetchBaiduWeather(
  input: BaiduWeatherInput,
  options: BaiduWeatherOptions = {},
): Promise<WeatherResult> {
  const apiKey = resolveApiKey(options.apiKey);
  const url = new URL("/weather/v1/", BAIDU_WEATHER_BASE_URL);
  url.searchParams.set("district_id", input.districtId);
  url.searchParams.set("data_type", "all");
  url.searchParams.set("ak", apiKey);

  let response: Response;
  try {
    response = await (options.fetchFn ?? fetch)(url, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new WeatherProviderError(
      error instanceof Error && error.name === "TimeoutError"
        ? "WEATHER_PROVIDER_TIMEOUT"
        : "WEATHER_PROVIDER_ERROR",
      error instanceof Error && error.name === "TimeoutError"
        ? "百度天气服务请求超时"
        : "百度天气服务连接失败",
    );
  }

  if (!response.ok) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_ERROR",
      `百度天气服务返回HTTP ${response.status}`,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new WeatherProviderError(
      "WEATHER_INVALID_RESPONSE",
      "百度天气返回了无法解析的数据",
    );
  }

  const parsed = BaiduWeatherResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new WeatherProviderError(
      "WEATHER_INVALID_RESPONSE",
      "百度天气结果格式异常",
    );
  }
  if (parsed.data.status === 4) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_QUOTA_EXHAUSTED",
      parsed.data.message || "百度天气接口额度不足",
    );
  }
  if (parsed.data.status !== 0) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_ERROR",
      parsed.data.message || "百度天气查询失败",
    );
  }

  const result = parsed.data.result;
  if (!result) {
    throw new WeatherProviderError(
      "WEATHER_INVALID_RESPONSE",
      "百度天气响应缺少结果数据",
    );
  }
  return {
    location: {
      districtId: result.location.id,
      name: result.location.name,
      country: result.location.country ?? null,
      province: result.location.province ?? null,
      city: result.location.city ?? null,
    },
    now: result.now
      ? {
          text: result.now.text ?? null,
          temperatureC: result.now.temp ?? null,
          feelsLikeC: result.now.feels_like ?? null,
          humidityPercent: result.now.rh ?? null,
          windDirection: result.now.wind_dir ?? null,
          windClass: result.now.wind_class ?? null,
          precipitationMmLastHour: result.now.prec_1h ?? null,
          visibilityMeters: result.now.vis ?? null,
          aqi: result.now.aqi ?? null,
          uvi: result.now.uvi ?? null,
          pressureHpa: result.now.pressure ?? null,
          observedAt: formatBaiduTime(result.now.uptime),
        }
      : null,
    forecasts: result.forecasts.map((forecast) => ({
      date: forecast.date,
      week: forecast.week ?? null,
      dayText: forecast.text_day ?? null,
      nightText: forecast.text_night ?? null,
      highC: forecast.high,
      lowC: forecast.low,
      dayWindDirection: forecast.wd_day ?? null,
      dayWindClass: forecast.wc_day ?? null,
      nightWindDirection: forecast.wd_night ?? null,
      nightWindClass: forecast.wc_night ?? null,
      precipitationProbability: forecast.pop ?? null,
    })),
    hourlyForecasts: result.forecast_hours.map((forecast) => ({
      at: forecast.data_time,
      text: forecast.text ?? null,
      temperatureC: forecast.temp_fc,
      windDirection: forecast.wind_dir ?? null,
      windClass: forecast.wind_class ?? null,
      precipitationProbability: forecast.pop ?? null,
    })),
    indexes: result.indexes.map((index) => ({
      name: index.name,
      brief: index.brief ?? null,
      detail: index.detail ?? null,
    })),
    alerts: result.alerts,
    metadata: {
      provider: "baidu",
      sourceKind: "weather_forecast",
      confidence: "estimated",
      requiresUserRecheck: true,
      fetchedAt: new Date().toISOString(),
    },
  };
}

const CITY_DISTRICT_IDS: Record<string, string> = {
  北京: "110100",
  上海: "310100",
  天津: "120100",
  重庆: "500100",
  青岛: "370200",
  济南: "370100",
  杭州: "330100",
  南京: "320100",
  苏州: "320500",
  成都: "510100",
  西安: "610100",
  武汉: "420100",
  广州: "440100",
  深圳: "440300",
  厦门: "350200",
  三亚: "460200",
  大连: "210200",
  宁波: "330200",
  长沙: "430100",
  郑州: "410100",
  昆明: "530100",
  桂林: "450300",
  哈尔滨: "230100",
  沈阳: "210100",
  福州: "350100",
  合肥: "340100",
  南昌: "360100",
  太原: "140100",
  石家庄: "130100",
  南宁: "450100",
  贵阳: "520100",
  海口: "460100",
  兰州: "620100",
  乌鲁木齐: "650100",
  呼和浩特: "150100",
  银川: "640100",
  西宁: "630100",
  拉萨: "540100",
  长春: "220100",
  洛阳: "410300",
  秦皇岛: "130300",
  乌镇: "330483",
};

function resolveStaticDistrictId(
  normalized: string,
): string | null {
  if (/^\d{6}$/.test(normalized)) return normalized;
  if (CITY_DISTRICT_IDS[normalized]) {
    return CITY_DISTRICT_IDS[normalized];
  }
  const match = Object.keys(CITY_DISTRICT_IDS).find((city) =>
    normalized.includes(city),
  );
  return match ? CITY_DISTRICT_IDS[match] : null;
}

function weatherDistrictProviderError(
  error: MapProviderError,
): WeatherProviderError {
  if (error.code === "MAP_PROVIDER_CONFIG") {
    return new WeatherProviderError(
      "WEATHER_PROVIDER_CONFIG",
      error.message,
    );
  }
  if (error.code === "MAP_PROVIDER_QUOTA_EXHAUSTED") {
    return new WeatherProviderError(
      "WEATHER_PROVIDER_QUOTA_EXHAUSTED",
      error.message,
    );
  }
  if (error.code === "MAP_PROVIDER_TIMEOUT") {
    return new WeatherProviderError(
      "WEATHER_PROVIDER_TIMEOUT",
      error.message,
    );
  }
  return new WeatherProviderError(
    "WEATHER_PROVIDER_ERROR",
    error.message,
  );
}

export async function resolveBaiduWeatherDistrictId(
  location: string,
  options: WeatherDistrictOptions = {},
): Promise<WeatherDistrictResolution> {
  const normalized = normalizeLocation(location);
  const staticDistrictId = resolveStaticDistrictId(normalized);
  if (staticDistrictId) {
    return {
      districtId: staticDistrictId,
      displayName: normalized,
      province: null,
      city: normalized,
      district: null,
      source: "input",
      cached: true,
      providerCalls: 0,
    };
  }

  const cacheKey = normalized.toLocaleLowerCase("zh-CN");
  const cache = getDistrictCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...structuredClone(cached.value),
      cached: true,
      providerCalls: 0,
    };
  }
  const databaseCacheKey = `weather-district:${cacheKey}`;
  if (isDatabaseMode()) {
    const databaseEntry = await prisma.mapCacheEntry.findUnique({
      where: { key: databaseCacheKey },
    });
    if (
      databaseEntry &&
      databaseEntry.expiresAt.getTime() > Date.now()
    ) {
      try {
        const value = JSON.parse(
          databaseEntry.valueJson,
        ) as WeatherDistrictResolution;
        cache.set(cacheKey, {
          expiresAt: databaseEntry.expiresAt.getTime(),
          value: structuredClone(value),
        });
        return {
          ...value,
          cached: true,
          providerCalls: 0,
        };
      } catch {
        await prisma.mapCacheEntry.delete({
          where: { key: databaseCacheKey },
        });
      }
    }
  }

  const pending = getPendingDistricts();
  const existing = pending.get(cacheKey);
  if (existing) return existing;

  const resolution = (async () => {
    try {
      await options.beforeProviderCall?.();
      const geocoded = await geocodeBaiduAddress(
        { address: location },
        options,
      );
      await options.beforeProviderCall?.();
      const reversed = await reverseGeocodeBaiduLocation(
        {
          latitude: geocoded.latitude,
          longitude: geocoded.longitude,
        },
        options,
      );
      const districtId = reversed.districtId?.trim() || null;
      const administrativeName = [
        reversed.city,
        reversed.district,
      ]
        .filter(Boolean)
        .join("");
      const value: WeatherDistrictResolution = {
        districtId,
        displayName:
          reversed.formattedAddress ??
          (administrativeName || location),
        province: reversed.province,
        city: reversed.city,
        district: reversed.district,
        source: "geocode",
        cached: false,
        providerCalls: 2,
      };
      const ttlSeconds = positiveIntegerEnv(
        districtId
          ? "WEATHER_DISTRICT_CACHE_TTL_SECONDS"
          : "WEATHER_DISTRICT_MISS_CACHE_TTL_SECONDS",
        districtId ? 2_592_000 : 3_600,
      );
      const fetchedAt = new Date();
      const expiresAt = new Date(fetchedAt.getTime() + ttlSeconds * 1000);
      cache.set(cacheKey, {
        expiresAt: expiresAt.getTime(),
        value: structuredClone(value),
      });
      if (isDatabaseMode()) {
        await prisma.mapCacheEntry.upsert({
          where: { key: databaseCacheKey },
          create: {
            key: databaseCacheKey,
            kind: "weather_district",
            valueJson: JSON.stringify(value),
            fetchedAt,
            expiresAt,
            staleUntil: expiresAt,
          },
          update: {
            kind: "weather_district",
            valueJson: JSON.stringify(value),
            fetchedAt,
            expiresAt,
            staleUntil: expiresAt,
          },
        });
      }
      return value;
    } catch (error) {
      if (error instanceof MapProviderError) {
        throw weatherDistrictProviderError(error);
      }
      throw error;
    } finally {
      pending.delete(cacheKey);
    }
  })();

  pending.set(cacheKey, resolution);
  return resolution;
}

export function resetBaiduWeatherDistrictCacheForTests(): void {
  globalWeatherDistrict.__weekendWeatherDistrictCache = new Map();
  globalWeatherDistrict.__weekendWeatherDistrictPending = new Map();
}
