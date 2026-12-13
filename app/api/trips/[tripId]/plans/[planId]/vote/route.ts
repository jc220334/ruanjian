import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { voteOnDatabasePlan } from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { voteOnMockPlan } from "@/lib/mock-services/plan-service";
import { handleRouteError } from "@/lib/route-error";
import { planVoteStances } from "@/types/trip";

const voteSchema = z
  .object({
    stance: z.enum(planVoteStances),
    comment: z.string().trim().max(200).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.stance === "reject" && !val.comment?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["comment"],
        message: "选择无法接受时请填写一句话原因",
      });
    }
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

  const parsed = voteSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "方案表态参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId, planId } = await context.params;
    return apiSuccess(
      isDatabaseMode()
        ? await voteOnDatabasePlan({
            request,
            tripId,
            planId,
            stance: parsed.data.stance,
            comment: parsed.data.comment,
          })
        : voteOnMockPlan({
            request,
            tripId,
            planId,
            stance: parsed.data.stance,
            comment: parsed.data.comment,
          }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
