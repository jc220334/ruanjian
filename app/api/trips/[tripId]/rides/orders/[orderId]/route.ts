import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { getRideOrder } from "@/lib/services/travel-options-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string; orderId: string }> },
) {
  try {
    const { tripId, orderId } = await context.params;
    return apiSuccess(await getRideOrder({ request, tripId, orderId }));
  } catch (error) {
    return handleRouteError(error);
  }
}
