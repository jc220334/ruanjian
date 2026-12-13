import { apiError, apiSuccess } from "@/lib/api-response";
import { transferDatabaseOrganizer } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; memberId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持转让发起人",
    );
  }

  try {
    const { tripId, memberId } = await context.params;
    return apiSuccess(
      await transferDatabaseOrganizer({
        request,
        tripId,
        targetMemberId: memberId,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
