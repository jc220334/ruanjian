import { apiError, apiSuccess } from "@/lib/api-response";
import { MapAccessError } from "@/lib/maps/map-access";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  WeatherProviderError,
} from "@/lib/providers";
import { getAuthenticatedWeather } from "@/lib/services/weather-service";

function weatherError(error: unknown) {
  if (error instanceof MapAccessError) {
    const response = apiError(error.status, error.code, error.message);
    if (error.retryAfterSeconds) {
      response.headers.set(
        "Retry-After",
        String(error.retryAfterSeconds),
      );
    }
    return response;
  }
  if (error instanceof MockServiceError) {
    return apiError(error.status, error.code, error.message, error.field);
  }
  if (error instanceof WeatherProviderError) {
    const status =
      error.code === "WEATHER_PROVIDER_CONFIG" ||
      error.code === "WEATHER_PROVIDER_QUOTA_EXHAUSTED"
        ? 503
        : error.code === "WEATHER_DISTRICT_NOT_FOUND"
          ? 400
          : 502;
    return apiError(status, error.code, error.message);
  }
  if (error instanceof Error && error.name === "ZodError") {
    return apiError(400, "INVALID_REQUEST", error.message);
  }
  throw error;
}

export async function GET(request: Request) {
  try {
    return apiSuccess(
      await getAuthenticatedWeather({
        request,
        searchParams: new URL(request.url).searchParams,
      }),
    );
  } catch (error) {
    return weatherError(error);
  }
}
