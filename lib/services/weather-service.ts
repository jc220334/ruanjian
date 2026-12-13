import { z } from "zod";

import {
  fetchBaiduWeather,
  resolveBaiduWeatherDistrictId,
  type WeatherResult,
  WeatherProviderError,
} from "@/lib/providers";
import {
  authorizeMapAccess,
  consumeMapQuota,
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
  if (
    process.env.WEATHER_PROVIDER_NAME &&
    process.env.WEATHER_PROVIDER_NAME !== "baidu"
  ) {
    throw new WeatherProviderError(
      "WEATHER_PROVIDER_CONFIG",
      "当前仅配置了百度天气Provider",
    );
  }

  const access = await authorizeMapAccess({
    request: params.request,
    tripId: parsed.tripId,
  });

  let districtId = parsed.districtId ?? null;
  if (!districtId && parsed.location) {
    const resolution = await resolveBaiduWeatherDistrictId(
      parsed.location,
      {
        beforeProviderCall: () => {
          return consumeMapQuota({
            tripId: parsed.tripId,
            memberId: access.memberId,
          });
        },
      },
    );
    districtId = resolution.districtId;
  }
  if (!districtId) {
    throw new WeatherProviderError(
      "WEATHER_DISTRICT_NOT_FOUND",
      "无法识别目的地的百度行政区编码，请选择更明确的市或区县后重试",
    );
  }

  const cacheKey = JSON.stringify([
    districtId,
    parsed.startDate ?? "",
    parsed.endDate ?? "",
  ]);
  const cache = getCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...structuredClone(cached.value),
      cached: true,
    };
  }

  await consumeMapQuota({
    tripId: parsed.tripId,
    memberId: access.memberId,
  });
  const value = await fetchBaiduWeather({ districtId });
  const forecasts = value.forecasts.filter(
    (forecast) =>
      (!parsed.startDate || forecast.date >= parsed.startDate) &&
      (!parsed.endDate || forecast.date <= parsed.endDate),
  );
  const result: WeatherResult = {
    ...value,
    forecasts,
  };
  cache.set(cacheKey, {
    expiresAt:
      Date.now() +
      positiveInteger("WEATHER_CACHE_TTL_SECONDS", 1200) * 1000,
    value: structuredClone(result),
  });

  return {
    ...result,
    cached: false,
  };
}

export function resetWeatherCacheForTests(): void {
  globalWeather.__weekendWeatherCache = new Map();
}
