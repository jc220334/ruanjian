import { apiSuccess } from "@/lib/api-response";
import { getDatabasePlans } from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { getPlans } from "@/lib/mock-services/plan-service";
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
        ? await getDatabasePlans({ request: _request, tripId })
        : getPlans(tripId, _request),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
