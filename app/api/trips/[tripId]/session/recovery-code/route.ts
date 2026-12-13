import { apiError, apiSuccess } from "@/lib/api-response";
import { rotateMemberRecoveryCode } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持身份恢复码",
    );
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(await rotateMemberRecoveryCode(request, tripId));
  } catch (error) {
    return handleRouteError(error);
  }
}
