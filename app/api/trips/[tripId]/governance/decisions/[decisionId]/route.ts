import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { updateQuickDecisionStatus } from "@/lib/services/governance-service";

const statusSchema = z.object({
  status: z.enum(["open", "adopted", "canceled"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; decisionId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "状态参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId, decisionId } = await context.params;
    return apiSuccess(
      await updateQuickDecisionStatus({
        request,
        tripId,
        decisionId,
        status: parsed.data.status,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export const PUT = PATCH;
