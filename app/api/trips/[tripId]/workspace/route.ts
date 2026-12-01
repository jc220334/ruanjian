import { apiSuccess } from "@/lib/api-response";
import { getWorkspace } from "@/lib/mock-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  _request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(getWorkspace(tripId));
  } catch (error) {
    return handleRouteError(error);
  }
}
