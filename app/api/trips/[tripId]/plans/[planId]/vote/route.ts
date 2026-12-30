import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import {
  revokeDatabasePlanVote,
  voteOnDatabasePlan,
} from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  findRejectionReasonTag,
  formatRejectionCommentFromTag,
} from "@/lib/fair-ranking";
import {
  revokeMockPlanVote,
  voteOnMockPlan,
} from "@/lib/mock-services/plan-service";
import { handleRouteError } from "@/lib/route-error";
import { planVoteStances } from "@/types/trip";

const voteSchema = z
  .object({
    stance: z.enum(planVoteStances),
    comment: z.string().trim().max(200).optional(),
    reasonTag: z.string().trim().max(60).optional(),
    onBehalfOfMemberId: z.string().trim().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    const matchedTag = findRejectionReasonTag(val.reasonTag);
    if (val.stance === "reject" && !val.comment?.trim() && !matchedTag) {
      ctx.addIssue({
        code: "custom",
        path: ["comment"],
        message: "选择无法接受时请填写一句话原因或选择原因标签",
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
    const matchedTag = findRejectionReasonTag(parsed.data.reasonTag);
    const resolvedComment =
      parsed.data.comment?.trim() ||
      (matchedTag ? formatRejectionCommentFromTag(matchedTag) : undefined);

    return apiSuccess(
      isDatabaseMode()
        ? await voteOnDatabasePlan({
            request,
            tripId,
            planId,
            stance: parsed.data.stance,
            comment: resolvedComment,
            onBehalfOfMemberId: parsed.data.onBehalfOfMemberId,
          })
        : voteOnMockPlan({
            request,
            tripId,
            planId,
            stance: parsed.data.stance,
            comment: resolvedComment,
            onBehalfOfMemberId: parsed.data.onBehalfOfMemberId,
          }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string; planId: string }> },
) {
  try {
    const { tripId, planId } = await context.params;
    const url = new URL(request.url);
    const targetMemberId = url.searchParams.get("memberId")?.trim() || undefined;
    return apiSuccess(
      isDatabaseMode()
        ? await revokeDatabasePlanVote({
            request,
            tripId,
            planId,
            targetMemberId,
          })
        : revokeMockPlanVote({
            request,
            tripId,
            planId,
            targetMemberId,
          }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
