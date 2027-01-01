import { z } from "zod";

import {
  apiError,
  apiSuccess,
  appendSetCookies,
} from "@/lib/api-response";
import {
  buildMobileSessionPayload,
  buildSessionSetCookies,
} from "@/lib/auth/session";
import {
  recoverMemberSession,
  recoverMemberSessionByPin,
} from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

const recoverByCodeSchema = z.object({
  recoveryCode: z.string().trim().min(1).max(64),
});

const recoverByPinSchema = z.object({
  memberName: z.string().trim().min(1).max(20),
  pin: z.string().trim().regex(/^\d{4}$/, "个人口令必须是 4 位数字"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持身份恢复码或个人口令找回",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const byPin = recoverByPinSchema.safeParse(body);
  const byCode = recoverByCodeSchema.safeParse(body);
  if (!byPin.success && !byCode.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "请输入有效的 12 位恢复码，或「成员昵称 + 4 位个人口令」",
      "recoveryCode",
    );
  }

  try {
    const { tripId } = await context.params;
    const recovered = byPin.success
      ? await recoverMemberSessionByPin({
          tripId,
          memberName: byPin.data.memberName,
          pin: byPin.data.pin,
        })
      : await recoverMemberSession({
          tripId,
          recoveryCode: byCode.data!.recoveryCode,
        });
    const response = apiSuccess({
      member: recovered.member,
      nextPage: `/trips/${tripId}/collaborate`,
      ...buildMobileSessionPayload(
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
