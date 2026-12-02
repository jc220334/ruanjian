import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { getChange } from "@/lib/services/change-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string; changeId: string }> },
) {
  try {
    const { tripId, changeId } = await context.params;
    return apiSuccess({
      change: await getChange(request, tripId, changeId),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
