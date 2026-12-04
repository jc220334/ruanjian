import { apiSuccess } from "@/lib/api-response";
import { getOrganizerInviteLink } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(await getOrganizerInviteLink(request, tripId));
  } catch (error) {
    return handleRouteError(error);
  }
}
