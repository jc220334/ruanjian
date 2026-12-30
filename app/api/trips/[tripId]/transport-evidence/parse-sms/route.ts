import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { extractTransportEvidenceFromSms } from "@/lib/services/transport-evidence-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return handleRouteError(new Error("请求体必须是合法 JSON"));
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await extractTransportEvidenceFromSms({
        request,
        tripId,
        body,
      }),
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
