import { apiError, apiSuccess } from "@/lib/api-response";
import { resolveEditorialTripServer } from "@/lib/editorial-trip-resolver";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const trip = await resolveEditorialTripServer(id);

  if (!trip) {
    return apiError(404, "TRIP_NOT_FOUND", "找不到对应路线");
  }

  return apiSuccess({ trip });
}
