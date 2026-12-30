import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { softenHardConflictForSelf } from "@/lib/services/governance-service";

const softenSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; conflictId: string }> },
) {
  let body: unknown = {};
  try {
    const text = await request.text();
    body = text.trim() ? JSON.parse(text) : {};
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = softenSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "软化调解参数不合法");
  }

  try {
    const { tripId, conflictId } = await context.params;
    return apiSuccess(
      await softenHardConflictForSelf({
        request,
        tripId,
        conflictId,
        reason: parsed.data.reason,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
