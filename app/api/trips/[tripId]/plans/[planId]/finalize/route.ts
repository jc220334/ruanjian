import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { finalizeDatabasePlan } from "@/lib/db-services/plan-finalization-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

const finalizeInputSchema = z.object({
  baseVersion: z.number().int().nonnegative().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; planId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      409,
      "INVALID_REQUEST",
      "最终行程保存需要TRIP_DATA_MODE=db",
    );
  }

  let body: unknown = {};
  const rawBody = await request.text();
  if (rawBody.trim()) {
    try {
      body = JSON.parse(rawBody);
    } catch {
      return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
    }
  }
  const parsed = finalizeInputSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "最终行程生成参数不合法");
  }

  try {
    const { tripId, planId } = await context.params;
    return apiSuccess(
      await finalizeDatabasePlan({
        request,
        tripId,
        planId,
        baseVersion: parsed.data.baseVersion,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
