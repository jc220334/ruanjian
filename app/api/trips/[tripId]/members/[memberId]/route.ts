import {
  apiError,
  apiSuccess,
  appendSetCookies,
} from "@/lib/api-response";
import { buildClearedSessionSetCookies } from "@/lib/auth/session";
import { removeOrLeaveDatabaseMember } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string; memberId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持成员治理",
    );
  }

  try {
    const { tripId, memberId } = await context.params;
    const result = await removeOrLeaveDatabaseMember({
      request,
      tripId,
      targetMemberId: memberId,
    });
    const response = apiSuccess(result);
    if (result.selfLeft) {
      return appendSetCookies(
        response,
        buildClearedSessionSetCookies(request, tripId),
      );
    }
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
