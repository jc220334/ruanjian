import { z } from "zod";

import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { loginWithVerificationCode } from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const verifySchema = z.object({
  channel: z.enum(["sms", "email"]),
  target: z.string().trim().min(3).max(120),
  code: z.string().trim().regex(/^\d{4,8}$/, "请输入正确的数字验证码"),
  displayName: z.string().trim().max(40).optional(),
  bindTripId: z.string().trim().min(1).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "验证码参数不合法",
    );
  }

  try {
    const result = await loginWithVerificationCode({
      ...parsed.data,
      request,
    });
    return appendSetCookies(
      apiSuccess({
        user: result.user,
        upgradedGuest: result.upgradedGuest,
      }),
      [result.cookieHeader],
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
