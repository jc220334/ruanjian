import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { updateMemberGovernancePreference } from "@/lib/services/governance-service";
import { participationModes } from "@/types/trip";

const preferenceSchema = z.object({
  participationMode: z.enum(participationModes),
  proxyMemberId: z.string().trim().min(1).nullable().optional(),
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

  const parsed = preferenceSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "参与偏好参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await updateMemberGovernancePreference({
        request,
        tripId,
        participationMode: parsed.data.participationMode,
        proxyMemberId: parsed.data.proxyMemberId ?? null,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
