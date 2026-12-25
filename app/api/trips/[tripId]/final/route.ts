import { apiSuccess } from "@/lib/api-response";
import { getDatabaseFinalPlan } from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { getFinalPlan } from "@/lib/mock-services/plan-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  _request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(
      isDatabaseMode() && tripId !== DEMO_TRIP_ID
        ? await getDatabaseFinalPlan({ request: _request, tripId })
        : getFinalPlan(tripId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
