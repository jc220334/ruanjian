import { apiSuccess } from "@/lib/api-response";
import { getDatabaseVersions } from "@/lib/db-services/plan-service";
import { handleRouteError } from "@/lib/route-error";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess({
      versions: await getDatabaseVersions({ request, tripId }),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
