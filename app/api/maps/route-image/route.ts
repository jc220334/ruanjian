import { apiError } from "@/lib/api-response";
import { MapAccessError } from "@/lib/maps/map-access";
import { MapProviderError } from "@/lib/providers";
import { renderAuthenticatedMapRouteImage } from "@/lib/services/map-route-image-service";

function mapImageError(error: unknown) {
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
  if (error instanceof Error && error.name === "ZodError") {
    return apiError(400, "INVALID_REQUEST", "路线截图参数不合法");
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
    const image = await renderAuthenticatedMapRouteImage({
      request,
      body,
    });
    return new Response(image.bytes, {
      status: 200,
      headers: {
        "Content-Type": image.contentType,
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    return mapImageError(error);
  }
}
