import { apiSuccess } from "@/lib/api-response";
import { getInvitePreview } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  _request: Request,
  context: { params: Promise<{ tripId: string; shareToken: string }> },
) {
  try {
    const { tripId, shareToken } = await context.params;
    return apiSuccess(await getInvitePreview(tripId, shareToken));
  } catch (error) {
    return handleRouteError(error);
  }
}
