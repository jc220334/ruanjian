import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { listTransportEvidence } from "@/lib/services/transport-evidence-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess({
      tripId,
      evidence: await listTransportEvidence({ request, tripId }),
      transactionBoundary:
        "交通选择仅用于方案记录；购票、付款和退改由使用者自行完成。",
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
