import { apiError, apiSuccess } from "@/lib/api-response";
import { resolveEditorialTripServer } from "@/lib/editorial-trip-resolver";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!id || !id.trim()) {
    return apiError(400, "INVALID_REQUEST", "行程ID不能为空", "id");
  }

  const trip = await resolveEditorialTripServer(id.trim());
  if (!trip) {
    return apiError(404, "TRIP_NOT_FOUND", "找不到该行程游记");
  }

  return apiSuccess({ trip });
}
