import {
  fetchBaiduWeather,
  resolveBaiduWeatherDistrictId,
  WeatherProviderError,
  type WeatherResult,
} from "./baidu-weather-provider";
import { fetchQWeather, resolveQWeatherLocation } from "./qweather-provider";

export type WeatherProviderName = "baidu" | "qweather" | "auto";

export function getConfiguredWeatherProviderName(): WeatherProviderName {
  const raw = process.env.WEATHER_PROVIDER_NAME?.trim().toLowerCase() ?? "";
  if (!raw || raw === "baidu") return "baidu";
  if (raw === "qweather") return "qweather";
  if (raw === "auto") return "auto";
  throw new WeatherProviderError(
    "WEATHER_PROVIDER_CONFIG",
    `不支持的天气Provider配置：${raw}`,
  );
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

export type WeatherFetchQuery = {
  districtId?: string;
  location?: string;
  beforeProviderCall?: () => void | Promise<void>;
  fetchFn?: typeof fetch;
};

async function fetchViaBaidu(query: WeatherFetchQuery): Promise<WeatherResult> {
  let districtId = query.districtId ?? null;
  if (!districtId && query.location) {
    const resolution = await resolveBaiduWeatherDistrictId(query.location, {
      beforeProviderCall: query.beforeProviderCall,
      fetchFn: query.fetchFn,
    });
    districtId = resolution.districtId;
  }
  if (!districtId) {
    throw new WeatherProviderError(
      "WEATHER_DISTRICT_NOT_FOUND",
      "无法识别目的地的百度行政区编码，请选择更明确的市或区县后重试",
    );
  }
  await query.beforeProviderCall?.();
  return fetchBaiduWeather({ districtId }, { fetchFn: query.fetchFn });
}

async function fetchViaQWeather(
  query: WeatherFetchQuery,
): Promise<WeatherResult> {
  if (!query.districtId && !query.location) {
    throw new WeatherProviderError(
      "WEATHER_DISTRICT_NOT_FOUND",
      "请提供目的地名称或和风天气城市编码",
    );
  }

  let locationId = query.districtId ?? null;
  let locationMeta: Partial<WeatherResult["location"]> | undefined;
  if (!locationId && query.location) {
    const resolution = await resolveQWeatherLocation(query.location, {
      beforeProviderCall: query.beforeProviderCall,
      fetchFn: query.fetchFn,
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
      "未能在和风天气识别目的地编码，请选择更明确的市或区县后重试",
    );
  }
  await query.beforeProviderCall?.();
  return fetchQWeather(
    { locationId, locationMeta },
    { fetchFn: query.fetchFn },
  );
}

export async function fetchWeatherForQuery(
  query: WeatherFetchQuery,
): Promise<WeatherResult> {
  const provider = getConfiguredWeatherProviderName();
  if (provider === "baidu") {
    return fetchViaBaidu(query);
  }
  if (provider === "qweather") {
    if (!process.env.QWEATHER_API_HOST?.trim() && hasBaiduKey()) {
      return fetchViaBaidu(query);
    }
    try {
      return await fetchViaQWeather(query);
    } catch (error) {
      if (error instanceof WeatherProviderError && hasBaiduKey()) {
        return fetchViaBaidu(query);
      }
      throw error;
    }
  }

  // auto mode: prefer baidu when configured, fall back to qweather when applicable
  const order: Array<"baidu" | "qweather"> = hasBaiduKey()
    ? ["baidu", "qweather"]
    : ["qweather", "baidu"];

  let lastError: unknown;
  for (const candidate of order) {
    if (candidate === "baidu" && !hasBaiduKey()) continue;
    if (candidate === "qweather" && !hasQWeatherKey()) continue;
    try {
      return candidate === "baidu"
        ? await fetchViaBaidu(query)
        : await fetchViaQWeather(query);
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
