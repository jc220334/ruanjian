import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { updateTransportBookingStatus } from "@/lib/services/transport-evidence-service";

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ tripId: string; evidenceId: string }>;
  },
) {
  try {
    const { tripId, evidenceId } = await context.params;
    return apiSuccess(
      await updateTransportBookingStatus({
        request,
        tripId,
        evidenceId,
        body: await request.json(),
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export const PUT = PATCH;
