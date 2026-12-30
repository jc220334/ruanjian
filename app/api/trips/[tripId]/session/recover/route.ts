import { z } from "zod";

import {
  apiError,
  apiSuccess,
  appendSetCookies,
} from "@/lib/api-response";
import {
  buildMiniProgramSessionPayload,
  buildSessionSetCookies,
} from "@/lib/auth/session";
import { recoverMemberSession } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

const recoverSchema = z.object({
  recoveryCode: z.string().trim().min(1).max(64),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持身份恢复码",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = recoverSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "请输入有效的身份恢复码",
      "recoveryCode",
    );
  }

  try {
    const { tripId } = await context.params;
    const recovered = await recoverMemberSession({
      tripId,
      recoveryCode: parsed.data.recoveryCode,
    });
    const response = apiSuccess({
      member: recovered.member,
      nextPage: `/trips/${tripId}/collaborate`,
      ...buildMiniProgramSessionPayload(
        request,
        recovered.token,
        recovered.expiresAt,
      ),
    });

    return appendSetCookies(
      response,
      buildSessionSetCookies(
        request,
        tripId,
        recovered.token,
        recovered.expiresAt,
      ),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
