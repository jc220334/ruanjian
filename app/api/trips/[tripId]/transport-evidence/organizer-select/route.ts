import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { organizerSelectTransportEvidence } from "@/lib/services/transport-evidence-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await organizerSelectTransportEvidence({
        request,
        tripId,
        body: await request.json(),
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
