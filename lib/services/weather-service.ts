import { z } from "zod";

import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  isRedisConfigured,
  redisCacheGetJson,
  redisCacheSetJson,
} from "@/lib/infra/redis";
import {
  fetchBaiduWeather,
  fetchQWeather,
  getConfiguredWeatherProviderName,
  resolveBaiduWeatherDistrictId,
  resolveQWeatherLocation,
  type WeatherProviderName,
  type WeatherResult,
  WeatherProviderError,
} from "@/lib/providers";
import {
  authorizeMapAccess,
  consumeMapQuota,
  consumePublicMapQuota,
} from "@/lib/maps/map-access";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式必须为YYYY-MM-DD");

export const WeatherQuerySchema = z
  .object({
    tripId: z.string().trim().min(1),
    districtId: z.string().regex(/^\d{6}$/).optional(),
    location: z.string().trim().min(1).max(80).optional(),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.districtId && !value.location) {
      ctx.addIssue({
        code: "custom",
        path: ["districtId"],
        message: "districtId与location至少提供一个",
      });
    }
    if (
      value.startDate &&
      value.endDate &&
      value.endDate < value.startDate
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "endDate不能早于startDate",
      });
    }
  });

type WeatherCacheEntry = {
  expiresAt: number;
  value: WeatherResult;
};

const globalWeather = globalThis as typeof globalThis & {
  __weekendWeatherCache?: Map<string, WeatherCacheEntry>;
};

function getCache(): Map<string, WeatherCacheEntry> {
  if (!globalWeather.__weekendWeatherCache) {
    globalWeather.__weekendWeatherCache = new Map();
  }
  return globalWeather.__weekendWeatherCache;
}

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

async function readPersistentWeatherCache(
  cacheKey: string,
): Promise<WeatherResult | null> {
  if (isRedisConfigured()) {
    const cachedRedis = await redisCacheGetJson<WeatherResult>(
      `cache:weather:${cacheKey}`,
      "weather",
    );
    if (cachedRedis) return cachedRedis;
    return null;
  }
  const cache = getCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return structuredClone(cached.value);
  }
  if (!isDatabaseMode()) {
    return null;
  }
  const dbEntry = await prisma.mapCacheEntry.findUnique({
    where: { key: cacheKey },
  });
  if (!dbEntry || dbEntry.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  try {
    const parsed = JSON.parse(dbEntry.valueJson) as WeatherResult;
    cache.set(cacheKey, {
      expiresAt: dbEntry.expiresAt.getTime(),
      value: structuredClone(parsed),
    });
    return parsed;
  } catch {
    await prisma.mapCacheEntry.delete({ where: { key: cacheKey } });
    return null;
  }
}

async function writePersistentWeatherCache(
  cacheKey: string,
  value: WeatherResult,
): Promise<void> {
  const ttlSeconds = positiveInteger("WEATHER_CACHE_TTL_SECONDS", 1200);
  if (isRedisConfigured()) {
    await redisCacheSetJson(`cache:weather:${cacheKey}`, value, ttlSeconds, "weather");
    return;
  }
  const staleTtlSeconds = positiveInteger("MAP_STALE_CACHE_TTL_SECONDS", 86_400);
  const fetchedAt = new Date();
  const expiresAt = new Date(fetchedAt.getTime() + ttlSeconds * 1000);
  const staleUntil = new Date(expiresAt.getTime() + staleTtlSeconds * 1000);
  const cache = getCache();
  cache.set(cacheKey, {
    expiresAt: expiresAt.getTime(),
    value: structuredClone(value),
  });
  if (isDatabaseMode()) {
    await prisma.mapCacheEntry.upsert({
      where: { key: cacheKey },
      create: {
        key: cacheKey,
        kind: "weather_forecast",
        valueJson: JSON.stringify(value),
        fetchedAt,
        expiresAt,
        staleUntil,
      },
      update: {
        kind: "weather_forecast",
        valueJson: JSON.stringify(value),
        fetchedAt,
        expiresAt,
        staleUntil,
      },
    });
  }
}

function filterForecastsByRange(
  value: WeatherResult,
  startDate?: string,
  endDate?: string,
): WeatherResult {
  const forecasts = value.forecasts.filter(
    (forecast) =>
      (!startDate || forecast.date >= startDate) &&
      (!endDate || forecast.date <= endDate),
  );
  return {
    ...value,
    forecasts,
  };
}

function hasBaiduKey(): boolean {
  const providerName =
    process.env.WEATHER_PROVIDER_NAME?.trim().toLowerCase() ?? "";
  return Boolean(
    process.env.BAIDU_WEATHER_API_KEY?.trim() ||
      process.env.MAP_API_KEY?.trim() ||
      (providerName !== "auto" && providerName !== "qweather"
        ? process.env.WEATHER_API_KEY?.trim()
        : ""),
  );
}

function hasQWeatherKey(): boolean {
  return Boolean(
    process.env.QWEATHER_API_KEY?.trim() ||
      process.env.WEATHER_API_KEY?.trim(),
  );
}

function isPublicEditorialWeatherTripId(tripId: string): boolean {
  return (
    tripId === "public-editorial" ||
    tripId.startsWith("curated-") ||
    tripId.startsWith("local-")
  );
}

async function fetchWeatherByProvider(params: {
  provider: Exclude<WeatherProviderName, "auto">;
  tripId: string;
  memberId: string;
  isPublicEditorial?: boolean;
  districtId?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
}): Promise<WeatherResult & { cached: boolean }> {
  const beforeProviderCall = () =>
    params.isPublicEditorial
      ? consumePublicMapQuota({ scopeKey: "editorial-weather" })
      : consumeMapQuota({
          tripId: params.tripId,
          memberId: params.memberId,
        });

  if (params.provider === "baidu") {
    let districtId = params.districtId ?? null;
    if (!districtId && params.location) {
      const resolution = await resolveBaiduWeatherDistrictId(
        params.location,
        { beforeProviderCall },
      );
      districtId = resolution.districtId;
    }
    if (!districtId) {
      throw new WeatherProviderError(
        "WEATHER_DISTRICT_NOT_FOUND",
        "无法识别目的地的百度行政区编码，请选择更明确的市或区县后重试",
      );
    }

    const cacheKey = `weather:baidu:${JSON.stringify([
      districtId,
      params.startDate ?? "",
      params.endDate ?? "",
    ])}`;
    const cached = await readPersistentWeatherCache(cacheKey);
    if (cached) {
      return { ...cached, cached: true };
    }

    await beforeProviderCall();
    const raw = await fetchBaiduWeather({ districtId });
    const result = filterForecastsByRange(
      raw,
      params.startDate,
      params.endDate,
    );
    await writePersistentWeatherCache(cacheKey, result);
    return { ...result, cached: false };
  }

  let locationId = params.districtId ?? null;
  let locationMeta: Partial<WeatherResult["location"]> | undefined;
  if (!locationId && params.location) {
    const resolution = await resolveQWeatherLocation(params.location, {
      beforeProviderCall,
    });
    locationId = resolution.locationId;
    locationMeta = {
      name: resolution.name,
      country: resolution.country,
      province: resolution.province,
      city: resolution.city,
    };
  }
  if (!locationId) {
    throw new WeatherProviderError(
      "WEATHER_DISTRICT_NOT_FOUND",
      "无法识别目的地的和风天气城市编码，请选择更明确的市或区县后重试",
    );
  }

  const cacheKey = `weather:qweather:${JSON.stringify([
    locationId,
    params.startDate ?? "",
    params.endDate ?? "",
  ])}`;
  const cached = await readPersistentWeatherCache(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  await beforeProviderCall();
  const raw = await fetchQWeather({ locationId, locationMeta });
  const result = filterForecastsByRange(
    raw,
    params.startDate,
    params.endDate,
  );
  await writePersistentWeatherCache(cacheKey, result);
  return { ...result, cached: false };
}

export async function getAuthenticatedWeather(params: {
  request: Request;
  searchParams: URLSearchParams;
}) {
  const parsed = WeatherQuerySchema.parse({
    tripId: params.searchParams.get("tripId") ?? "",
    districtId: params.searchParams.get("districtId") ?? undefined,
    location: params.searchParams.get("location") ?? undefined,
    startDate: params.searchParams.get("startDate") ?? undefined,
    endDate: params.searchParams.get("endDate") ?? undefined,
  });

  if (
    process.env.WEATHER_PROVIDER_MODE &&
    process.env.WEATHER_PROVIDER_MODE !== "live"
  ) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_CONFIG",
      "真实天气Provider尚未启用",
    );
  }
  const providerName = getConfiguredWeatherProviderName();

  const isPublicEditorial = isPublicEditorialWeatherTripId(parsed.tripId);
  const access = isPublicEditorial
    ? { memberId: "public-editorial", role: "guest" }
    : await authorizeMapAccess({
        request: params.request,
        tripId: parsed.tripId,
      });

  if (providerName === "baidu") {
    return fetchWeatherByProvider({
      provider: "baidu",
      tripId: parsed.tripId,
      memberId: access.memberId,
      isPublicEditorial,
      districtId: parsed.districtId,
      location: parsed.location,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
    });
  }

  if (providerName === "qweather") {
    if (!process.env.QWEATHER_API_HOST?.trim() && hasBaiduKey()) {
      return fetchWeatherByProvider({
        provider: "baidu",
        tripId: parsed.tripId,
        memberId: access.memberId,
        isPublicEditorial,
        districtId: parsed.districtId,
        location: parsed.location,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
      });
    }
    try {
      return await fetchWeatherByProvider({
        provider: "qweather",
        tripId: parsed.tripId,
        memberId: access.memberId,
        isPublicEditorial,
        districtId: parsed.districtId,
        location: parsed.location,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
      });
    } catch (error) {
      if (error instanceof WeatherProviderError && hasBaiduKey()) {
        return fetchWeatherByProvider({
          provider: "baidu",
          tripId: parsed.tripId,
          memberId: access.memberId,
          isPublicEditorial,
          districtId: parsed.districtId,
          location: parsed.location,
          startDate: parsed.startDate,
          endDate: parsed.endDate,
        });
      }
      throw error;
    }
  }

  const candidates: Array<"baidu" | "qweather"> = hasBaiduKey()
    ? ["baidu", "qweather"]
    : ["qweather", "baidu"];
  let lastError: unknown;
  for (const candidate of candidates) {
    if (candidate === "baidu" && !hasBaiduKey()) continue;
    if (candidate === "qweather" && !hasQWeatherKey()) continue;
    try {
      return await fetchWeatherByProvider({
        provider: candidate,
        tripId: parsed.tripId,
        memberId: access.memberId,
        isPublicEditorial,
        districtId: parsed.districtId,
        location: parsed.location,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
      });
    } catch (error) {
      lastError = error;
      if (
        error instanceof WeatherProviderError &&
        (error.code === "WEATHER_DISTRICT_NOT_FOUND" ||
          error.code === "WEATHER_PROVIDER_CONFIG")
      ) {
        continue;
      }
      throw error;
    }
  }
  if (lastError) {
    throw lastError;
  }
  throw new WeatherProviderError(
    "WEATHER_PROVIDER_CONFIG",
    "未配置可用的天气Provider密钥",
  );
}

export function resetWeatherCacheForTests(): void {
  globalWeather.__weekendWeatherCache = new Map();
}
