import { apiError, apiSuccess } from "@/lib/api-response";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  authorizeMapAccess,
  consumeMapQuota,
  MapAccessError,
} from "@/lib/maps/map-access";
import {
  BaiduGeocodeInputSchema,
  geocodeBaiduAddress,
  MapProviderError,
} from "@/lib/providers";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const tripId = url.searchParams.get("tripId")?.trim();
  if (!tripId) {
    return apiError(400, "INVALID_REQUEST", "缺少tripId", "tripId");
  }
  const parsed = BaiduGeocodeInputSchema.safeParse({
    address: url.searchParams.get("address") ?? "",
    city: url.searchParams.get("city") ?? undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "地址解析参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const access = await authorizeMapAccess({ request, tripId });
    await consumeMapQuota({ tripId, memberId: access.memberId });
    return apiSuccess(await geocodeBaiduAddress(parsed.data));
  } catch (error) {
    if (error instanceof MockServiceError) {
      return apiError(error.status, error.code, error.message, error.field);
    }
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
    if (error instanceof MapProviderError) {
      return apiError(
        error.code === "MAP_PROVIDER_CONFIG" ? 503 : 502,
        error.code,
        error.message,
      );
    }
    throw error;
  }
}
