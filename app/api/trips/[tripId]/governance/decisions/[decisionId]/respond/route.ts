import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  respondQuickDecision,
  revokeQuickDecisionResponse,
} from "@/lib/services/governance-service";
import { decisionResponseStances } from "@/types/trip";

const respondSchema = z.object({
  stance: z.enum(decisionResponseStances),
  reason: z.string().trim().max(200).optional(),
  onBehalfOfMemberId: z.string().trim().min(1).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; decisionId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = respondSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "表态参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId, decisionId } = await context.params;
    return apiSuccess(
      await respondQuickDecision({
        request,
        tripId,
        decisionId,
        stance: parsed.data.stance,
        reason: parsed.data.reason,
        onBehalfOfMemberId: parsed.data.onBehalfOfMemberId,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string; decisionId: string }> },
) {
  try {
    const { tripId, decisionId } = await context.params;
    const url = new URL(request.url);
    const targetMemberId = url.searchParams.get("memberId")?.trim() || undefined;
    return apiSuccess(
      await revokeQuickDecisionResponse({
        request,
        tripId,
        decisionId,
        targetMemberId,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
