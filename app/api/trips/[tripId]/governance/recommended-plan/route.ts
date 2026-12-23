import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { setRecommendedPlan } from "@/lib/services/governance-service";

const recommendedPlanSchema = z.object({
  planId: z.string().trim().min(1).nullable(),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = recommendedPlanSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "主推方案参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await setRecommendedPlan({
        request,
        tripId,
        planId: parsed.data.planId,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
