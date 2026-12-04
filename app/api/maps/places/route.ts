import { apiError, apiSuccess } from "@/lib/api-response";
import {
  BaiduPlaceSearchInputSchema,
  MapProviderError,
  searchBaiduPlaces,
} from "@/lib/providers";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = BaiduPlaceSearchInputSchema.safeParse({
    query: url.searchParams.get("query") ?? "",
    region: url.searchParams.get("region") ?? "",
    page: url.searchParams.get("page") ?? undefined,
    pageSize: url.searchParams.get("pageSize") ?? undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "地点搜索参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    return apiSuccess(await searchBaiduPlaces(parsed.data));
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
