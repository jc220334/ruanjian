import { apiError, apiSuccess } from "@/lib/api-response";
import {
  MapAccessError,
} from "@/lib/maps/map-access";
import {
  MapProviderError,
} from "@/lib/providers";
import { MockServiceError } from "@/lib/mock-services/errors";
import { searchAuthenticatedMapRoutes } from "@/lib/services/map-route-service";

function routeError(error: unknown) {
  if (error instanceof MapAccessError) {
    const response = apiError(error.status, error.code, error.message);
    if (error.retryAfterSeconds) {
      response.headers.set("Retry-After", String(error.retryAfterSeconds));
    }
    return response;
  }
  if (error instanceof MapProviderError) {
    return apiError(
      error.code === "MAP_PROVIDER_CONFIG" ||
        error.code === "MAP_PROVIDER_QUOTA_EXHAUSTED"
        ? 503
        : 502,
      error.code,
      error.message,
    );
  }
  if (error instanceof MockServiceError) {
    return apiError(error.status, error.code, error.message, error.field);
  }
  if (error instanceof Error && error.name === "ZodError") {
    return apiError(400, "INVALID_REQUEST", error.message);
  }
  throw error;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  try {
    return apiSuccess(
      await searchAuthenticatedMapRoutes({
        request,
        body,
      }),
    );
  } catch (error) {
    return routeError(error);
  }
}
