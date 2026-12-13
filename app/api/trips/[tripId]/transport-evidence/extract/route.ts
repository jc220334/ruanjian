import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { extractTransportEvidence } from "@/lib/services/transport-evidence-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    const body: unknown = await request.json();
    return apiSuccess(
      await extractTransportEvidence({
        request,
        tripId,
        body,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
