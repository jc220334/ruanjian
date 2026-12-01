import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { selectPlan } from "@/lib/mock-services/plan-service";
import { handleRouteError } from "@/lib/route-error";

const selectPlanSchema = z.object({
  selectedByMemberId: z.string().trim().min(1),
  userConfirmed: z.boolean(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; planId: string }> },
) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = selectPlanSchema.safeParse(body);

  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "方案选择参数不合法");
  }

  if (!parsed.data.userConfirmed) {
    return apiError(
      400,
      "USER_CONFIRMATION_REQUIRED",
      "必须由用户明确确认后才能发布方案",
      "userConfirmed",
    );
  }

  try {
    const { tripId, planId } = await context.params;
    return apiSuccess(
      selectPlan(
        request,
        tripId,
        planId,
        parsed.data.selectedByMemberId,
      ),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
