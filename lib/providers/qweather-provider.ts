import { z } from "zod";

import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  WeatherProviderError,
  type WeatherForecastDay,
  type WeatherResult,
} from "./baidu-weather-provider";

const DEFAULT_GEO_BASE_URL = "https://geoapi.qweather.com";
const DEFAULT_WEATHER_BASE_URL = "https://devapi.qweather.com";

const QWeatherLocationItemSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    adm1: z.string().optional(),
    adm2: z.string().optional(),
    country: z.string().optional(),
  })
  .passthrough();

const QWeatherLookupResponseSchema = z
  .object({
    code: z.coerce.string(),
    location: z.array(QWeatherLocationItemSchema).optional(),
  })
  .passthrough();

const QWeatherNowSchema = z
  .object({
    obsTime: z.string().optional(),
    temp: z.coerce.number().optional(),
    feelsLike: z.coerce.number().optional(),
    text: z.string().optional(),
    windDir: z.string().optional(),
    windScale: z.string().optional(),
    humidity: z.coerce.number().optional(),
    precip: z.coerce.number().optional(),
    pressure: z.coerce.number().optional(),
    vis: z.coerce.number().optional(),
  })
  .passthrough();

const QWeatherNowResponseSchema = z
  .object({
    code: z.coerce.string(),
    updateTime: z.string().optional(),
    now: QWeatherNowSchema.optional(),
  })
  .passthrough();

const QWeatherDailySchema = z
  .object({
    fxDate: z.string(),
    tempMax: z.coerce.number(),
    tempMin: z.coerce.number(),
    textDay: z.string().optional(),
    textNight: z.string().optional(),
    windDirDay: z.string().optional(),
    windScaleDay: z.string().optional(),
    windDirNight: z.string().optional(),
    windScaleNight: z.string().optional(),
    precip: z.coerce.number().optional(),
    uvIndex: z.coerce.number().optional(),
  })
  .passthrough();

const QWeatherDailyResponseSchema = z
  .object({
    code: z.coerce.string(),
    updateTime: z.string().optional(),
    daily: z.array(QWeatherDailySchema).default([]),
  })
  .passthrough();

export type QWeatherOptions = {
  apiKey?: string;
  apiHost?: string;
  fetchFn?: typeof fetch;
  beforeProviderCall?: () => void | Promise<void>;
};

export type QWeatherLocationResolution = {
  locationId: string | null;
  name: string;
  province: string | null;
  city: string | null;
  country: string | null;
  cached: boolean;
  providerCalls: number;
};

type QWeatherLocationCacheEntry = {
  expiresAt: number;
  value: QWeatherLocationResolution;
};

const globalQWeather = globalThis as typeof globalThis & {
  __weekendQWeatherLocationCache?: Map<string, QWeatherLocationCacheEntry>;
  __weekendQWeatherLocationPending?: Map<
    string,
    Promise<QWeatherLocationResolution>
  >;
};

function getLocationCache(): Map<string, QWeatherLocationCacheEntry> {
  if (!globalQWeather.__weekendQWeatherLocationCache) {
    globalQWeather.__weekendQWeatherLocationCache = new Map();
  }
  return globalQWeather.__weekendQWeatherLocationCache;
}

function getPendingLocations(): Map<
  string,
  Promise<QWeatherLocationResolution>
> {
  if (!globalQWeather.__weekendQWeatherLocationPending) {
    globalQWeather.__weekendQWeatherLocationPending = new Map();
  }
  return globalQWeather.__weekendQWeatherLocationPending;
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function normalizeLocation(location: string): string {
  return location.trim().replace(/\s+/g, "").replace(/市$/, "");
}

function resolveApiKey(override: string | undefined): string {
  const key = (
    override !== undefined
      ? override
      : process.env.QWEATHER_API_KEY?.trim() ||
        process.env.WEATHER_API_KEY?.trim() ||
        ""
  ).trim();
  if (!key) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_CONFIG",
      "和风天气 QWEATHER_API_KEY / WEATHER_API_KEY 未配置",
    );
  }
  return key;
}

function normalizeApiHost(override: string | undefined): string | null {
  const raw = (
    override !== undefined ? override : process.env.QWEATHER_API_HOST?.trim() || ""
  ).trim();
  if (!raw) return null;
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/+$/, "");
}

function buildGeoUrl(
  location: string,
  apiKey: string,
  apiHost: string | null,
): URL {
  const url = apiHost
    ? new URL("/geo/v2/city/lookup", apiHost)
    : new URL("/v2/city/lookup", DEFAULT_GEO_BASE_URL);
  url.searchParams.set("location", location);
  url.searchParams.set("number", "1");
  url.searchParams.set("lang", "zh");
  if (!apiHost) {
    url.searchParams.set("key", apiKey);
  }
  return url;
}

function buildWeatherUrl(
  path: "/v7/weather/now" | "/v7/weather/7d",
  locationId: string,
  apiKey: string,
  apiHost: string | null,
): URL {
  const base = apiHost ?? DEFAULT_WEATHER_BASE_URL;
  const url = new URL(path, base);
  url.searchParams.set("location", locationId);
  url.searchParams.set("lang", "zh");
  if (!apiHost) {
    url.searchParams.set("key", apiKey);
  }
  return url;
}

function mapQWeatherStatusError(
  status: number,
  qweatherCode?: string,
): WeatherProviderError {
  const code = qweatherCode ?? String(status);
  if (code === "401" || code === "403") {
    return new WeatherProviderError(
      "WEATHER_PROVIDER_CONFIG",
      `和风天气鉴权失败（code ${code}）`,
    );
  }
  if (code === "402" || code === "429") {
    return new WeatherProviderError(
      "WEATHER_PROVIDER_QUOTA_EXHAUSTED",
      `和风天气接口额度不足或请求受限（code ${code}）`,
    );
  }
  if (code === "204" || code === "404") {
    return new WeatherProviderError(
      "WEATHER_DISTRICT_NOT_FOUND",
      "未在和风天气找到对应目的地城市编码",
    );
  }
  return new WeatherProviderError(
    "WEATHER_PROVIDER_ERROR",
    `和风天气服务返回异常（code ${code}）`,
  );
}

async function fetchQWeatherJson(
  url: URL,
  apiKey: string,
  fetchFn: typeof fetch,
  hasCustomHost = false,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "GET",
      cache: "no-store",
      headers: {
        "X-QW-Api-Key": apiKey,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new WeatherProviderError(
      error instanceof Error && error.name === "TimeoutError"
        ? "WEATHER_PROVIDER_TIMEOUT"
        : "WEATHER_PROVIDER_ERROR",
      error instanceof Error && error.name === "TimeoutError"
        ? "和风天气服务请求超时"
        : "和风天气服务连接失败",
    );
  }

  if (!response.ok) {
    if (response.status === 404 && !hasCustomHost) {
      throw new WeatherProviderError(
        "WEATHER_PROVIDER_CONFIG",
        "和风天气公共域名已停用，请配置 QWEATHER_API_HOST",
      );
    }
    throw mapQWeatherStatusError(response.status);
  }

  try {
    return await response.json();
  } catch {
    throw new WeatherProviderError(
      "WEATHER_INVALID_RESPONSE",
      "和风天气返回了无法解析的数据",
    );
  }
}

export async function resolveQWeatherLocation(
  location: string,
  options: QWeatherOptions = {},
): Promise<QWeatherLocationResolution> {
  const normalized = normalizeLocation(location);
  if (/^\d{6,12}$/.test(normalized)) {
    return {
      locationId: normalized,
      name: normalized,
      province: null,
      city: normalized,
      country: null,
      cached: true,
      providerCalls: 0,
    };
  }

  const cacheKey = normalized.toLocaleLowerCase("zh-CN");
  const cache = getLocationCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...structuredClone(cached.value),
      cached: true,
      providerCalls: 0,
    };
  }

  const databaseCacheKey = `qweather-location:${cacheKey}`;
  if (isDatabaseMode()) {
    const dbEntry = await prisma.mapCacheEntry.findUnique({
      where: { key: databaseCacheKey },
    });
    if (dbEntry && dbEntry.expiresAt.getTime() > Date.now()) {
      try {
        const value = JSON.parse(
          dbEntry.valueJson,
        ) as QWeatherLocationResolution;
        cache.set(cacheKey, {
          expiresAt: dbEntry.expiresAt.getTime(),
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

  const pending = getPendingLocations();
  const existing = pending.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<QWeatherLocationResolution> => {
    try {
      const apiKey = resolveApiKey(options.apiKey);
      const apiHost = normalizeApiHost(options.apiHost);
      const fetchFn = options.fetchFn ?? fetch;

      await options.beforeProviderCall?.();
      const payload = await fetchQWeatherJson(
        buildGeoUrl(normalized, apiKey, apiHost),
        apiKey,
        fetchFn,
        Boolean(apiHost),
      );
      const parsed = QWeatherLookupResponseSchema.safeParse(payload);
      if (!parsed.success) {
        throw new WeatherProviderError(
          "WEATHER_INVALID_RESPONSE",
          "和风天气城市查询响应格式异常",
        );
      }
      if (parsed.data.code === "204" || parsed.data.code === "404") {
        const missValue: QWeatherLocationResolution = {
          locationId: null,
          name: location,
          province: null,
          city: null,
          country: null,
          cached: false,
          providerCalls: 1,
        };
        const missTtl = positiveIntegerEnv(
          "WEATHER_DISTRICT_MISS_CACHE_TTL_SECONDS",
          3_600,
        );
        const now = new Date();
        const expiresAt = new Date(now.getTime() + missTtl * 1000);
        cache.set(cacheKey, {
          expiresAt: expiresAt.getTime(),
          value: structuredClone(missValue),
        });
        if (isDatabaseMode()) {
          await prisma.mapCacheEntry.upsert({
            where: { key: databaseCacheKey },
            create: {
              key: databaseCacheKey,
              kind: "qweather_location",
              valueJson: JSON.stringify(missValue),
              fetchedAt: now,
              expiresAt,
              staleUntil: expiresAt,
            },
            update: {
              kind: "qweather_location",
              valueJson: JSON.stringify(missValue),
              fetchedAt: now,
              expiresAt,
              staleUntil: expiresAt,
            },
          });
        }
        return missValue;
      }
      if (parsed.data.code !== "200") {
        throw mapQWeatherStatusError(200, parsed.data.code);
      }

      const first = parsed.data.location?.[0];
      const value: QWeatherLocationResolution = first
        ? {
            locationId: first.id,
            name: first.name,
            province: first.adm1 ?? null,
            city: first.adm2 ?? first.name,
            country: first.country ?? null,
            cached: false,
            providerCalls: 1,
          }
        : {
            locationId: null,
            name: location,
            province: null,
            city: null,
            country: null,
            cached: false,
            providerCalls: 1,
          };

      const ttlSeconds = positiveIntegerEnv(
        value.locationId
          ? "WEATHER_DISTRICT_CACHE_TTL_SECONDS"
          : "WEATHER_DISTRICT_MISS_CACHE_TTL_SECONDS",
        value.locationId ? 2_592_000 : 3_600,
      );
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
      cache.set(cacheKey, {
        expiresAt: expiresAt.getTime(),
        value: structuredClone(value),
      });
      if (isDatabaseMode()) {
        await prisma.mapCacheEntry.upsert({
          where: { key: databaseCacheKey },
          create: {
            key: databaseCacheKey,
            kind: "qweather_location",
            valueJson: JSON.stringify(value),
            fetchedAt: now,
            expiresAt,
            staleUntil: expiresAt,
          },
          update: {
            kind: "qweather_location",
            valueJson: JSON.stringify(value),
            fetchedAt: now,
            expiresAt,
            staleUntil: expiresAt,
          },
        });
      }
      return value;
    } finally {
      pending.delete(cacheKey);
    }
  })();

  pending.set(cacheKey, task);
  return task;
}

function weekLabelFromDate(dateStr: string): string | null {
  const parsed = new Date(`${dateStr}T12:00:00+08:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const labels = [
    "星期日",
    "星期一",
    "星期二",
    "星期三",
    "星期四",
    "星期五",
    "星期六",
  ];
  return labels[parsed.getUTCDay()] ?? null;
}

function formatWindScale(scale: string | undefined): string | null {
  if (!scale) return null;
  return scale.endsWith("级") ? scale : `${scale}级`;
}

export async function fetchQWeather(
  input: {
    locationId: string;
    locationMeta?: Partial<WeatherResult["location"]>;
  },
  options: QWeatherOptions = {},
): Promise<WeatherResult> {
  const apiKey = resolveApiKey(options.apiKey);
  const apiHost = normalizeApiHost(options.apiHost);
  const fetchFn = options.fetchFn ?? fetch;

  const [nowRaw, dailyRaw] = await Promise.all([
    fetchQWeatherJson(
      buildWeatherUrl("/v7/weather/now", input.locationId, apiKey, apiHost),
      apiKey,
      fetchFn,
      Boolean(apiHost),
    ),
    fetchQWeatherJson(
      buildWeatherUrl("/v7/weather/7d", input.locationId, apiKey, apiHost),
      apiKey,
      fetchFn,
      Boolean(apiHost),
    ),
  ]);

  const parsedNow = QWeatherNowResponseSchema.safeParse(nowRaw);
  const parsedDaily = QWeatherDailyResponseSchema.safeParse(dailyRaw);
  if (!parsedNow.success || !parsedDaily.success) {
    throw new WeatherProviderError(
      "WEATHER_INVALID_RESPONSE",
      "和风天气预报响应格式异常",
    );
  }
  if (parsedNow.data.code !== "200") {
    throw mapQWeatherStatusError(200, parsedNow.data.code);
  }
  if (parsedDaily.data.code !== "200") {
    throw mapQWeatherStatusError(200, parsedDaily.data.code);
  }

  const nowData = parsedNow.data.now;
  const forecasts: WeatherForecastDay[] = parsedDaily.data.daily.map(
    (day) => ({
      date: day.fxDate,
      week: weekLabelFromDate(day.fxDate),
      dayText: day.textDay ?? null,
      nightText: day.textNight ?? null,
      highC: day.tempMax,
      lowC: day.tempMin,
      dayWindDirection: day.windDirDay ?? null,
      dayWindClass: formatWindScale(day.windScaleDay),
      nightWindDirection: day.windDirNight ?? null,
      nightWindClass: formatWindScale(day.windScaleNight),
      precipitationProbability:
        day.precip !== undefined && day.precip > 0 ? 70 : 0,
    }),
  );

  return {
    location: {
      districtId: input.locationId,
      name: input.locationMeta?.name ?? input.locationId,
      country: input.locationMeta?.country ?? null,
      province: input.locationMeta?.province ?? null,
      city: input.locationMeta?.city ?? null,
    },
    now: nowData
      ? {
          text: nowData.text ?? null,
          temperatureC: nowData.temp ?? null,
          feelsLikeC: nowData.feelsLike ?? null,
          humidityPercent: nowData.humidity ?? null,
          windDirection: nowData.windDir ?? null,
          windClass: formatWindScale(nowData.windScale),
          precipitationMmLastHour: nowData.precip ?? null,
          visibilityMeters:
            nowData.vis !== undefined ? Math.round(nowData.vis * 1000) : null,
          aqi: null,
          uvi: parsedDaily.data.daily[0]?.uvIndex ?? null,
          pressureHpa: nowData.pressure ?? null,
          observedAt: nowData.obsTime ?? parsedNow.data.updateTime ?? null,
        }
      : null,
    forecasts,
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
}

export function resetQWeatherLocationCacheForTests(): void {
  globalQWeather.__weekendQWeatherLocationCache = new Map();
  globalQWeather.__weekendQWeatherLocationPending = new Map();
}
