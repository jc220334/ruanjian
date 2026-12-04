import { apiError, apiSuccess } from "@/lib/api-response";
import {
  BaiduGeocodeInputSchema,
  geocodeBaiduAddress,
  MapProviderError,
} from "@/lib/providers";

export async function GET(request: Request) {
  const url = new URL(request.url);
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
    return apiSuccess(await geocodeBaiduAddress(parsed.data));
  } catch (error) {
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
