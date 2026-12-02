import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { searchTransportOptions } from "@/lib/services/travel-options-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await searchTransportOptions({ request, tripId, body }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
