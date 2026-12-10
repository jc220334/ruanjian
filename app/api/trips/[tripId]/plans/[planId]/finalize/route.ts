import { apiError, apiSuccess } from "@/lib/api-response";
import {
  finalizeDatabaseCandidate,
  finalizeRequestSchema,
} from "@/lib/db-services/finalize-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; planId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      409,
      "INVALID_REQUEST",
      "最终行程保存需要TRIP_DATA_MODE=db",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = finalizeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "最终行程请求不合法");
  }

  try {
    const { tripId, planId } = await context.params;
    return apiSuccess(
      await finalizeDatabaseCandidate(request, tripId, planId, parsed.data),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
