import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { confirmRideOrder } from "@/lib/services/travel-options-service";

const confirmSchema = z.object({
  draftId: z.string().min(1),
  userConfirmationToken: z.string().min(1),
  confirmedPriceCents: z.number().int().nonnegative(),
});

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

  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "叫车确认参数不合法");
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await confirmRideOrder({
        request,
        tripId,
        body: parsed.data,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
