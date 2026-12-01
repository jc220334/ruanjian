import { apiSuccess } from "@/lib/api-response";
import { getFinalPlan } from "@/lib/mock-services/plan-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  _request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(getFinalPlan(tripId));
  } catch (error) {
    return handleRouteError(error);
  }
}
