import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  isolateMemberToPendingBranch,
  rejoinFromPendingBranch,
} from "@/lib/services/governance-service";

const isolateSchema = z.object({
  targetMemberId: z.string().trim().min(1),
  confirmed: z.boolean(),
  reason: z.string().trim().max(200).optional(),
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

  const parsed = isolateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "待定分支参数不合法");
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await isolateMemberToPendingBranch({
        request,
        tripId,
        targetMemberId: parsed.data.targetMemberId,
        confirmed: parsed.data.confirmed,
        reason: parsed.data.reason,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    const targetMemberId =
      new URL(request.url).searchParams.get("memberId")?.trim() || undefined;
    return apiSuccess(
      await rejoinFromPendingBranch({
        request,
        tripId,
        targetMemberId,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
