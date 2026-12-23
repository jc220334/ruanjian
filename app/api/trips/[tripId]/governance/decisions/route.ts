import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { createQuickDecision } from "@/lib/services/governance-service";
import { decisionCategories } from "@/types/trip";

const createDecisionSchema = z.object({
  title: z.string().trim().min(1).max(80),
  proposal: z.string().trim().min(1).max(300),
  category: z.enum(decisionCategories),
  estimatedDeltaCents: z.number().int().nonnegative().nullable().optional(),
  involvesPrivacy: z.boolean().optional(),
  targetMemberIds: z.array(z.string().trim().min(1)).optional(),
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

  const parsed = createDecisionSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "决定提议参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await createQuickDecision({
        request,
        tripId,
        ...parsed.data,
      }),
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
