import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { buildClearedSessionSetCookies } from "@/lib/auth/session";
import {
  deleteTripForOrganizer,
  isDatabaseMode,
} from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持移除多人计划",
    );
  }

  try {
    const { tripId } = await context.params;
    const result = await deleteTripForOrganizer({ request, tripId });
    return appendSetCookies(
      apiSuccess({ ...result, removed: true, mode: "deleted" as const }),
      buildClearedSessionSetCookies(request, tripId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
