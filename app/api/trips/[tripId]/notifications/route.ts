import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { listNotifications } from "@/lib/services/change-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess({
      notifications: await listNotifications(request, tripId),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
