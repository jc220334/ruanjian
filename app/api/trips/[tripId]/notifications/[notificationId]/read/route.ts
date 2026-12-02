import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { markNotificationRead } from "@/lib/services/change-service";

export async function POST(
  request: Request,
  context: {
    params: Promise<{ tripId: string; notificationId: string }>;
  },
) {
  try {
    const { tripId, notificationId } = await context.params;
    return apiSuccess({
      notification: await markNotificationRead(
        request,
        tripId,
        notificationId,
      ),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
