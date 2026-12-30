import { z } from "zod";

import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { loginWithOAuthIdentity } from "@/lib/auth/account-service";
import { exchangeWechatMiniCode } from "@/lib/auth/oauth-providers";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const miniSchema = z.object({
  code: z.string().trim().min(1),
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
  const parsed = miniSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "缺少微信小程序登录 code");
  }

  try {
    const profile = await exchangeWechatMiniCode({
      code: parsed.data.code,
      displayName: parsed.data.displayName,
    });
    const result = await loginWithOAuthIdentity({
      profile,
      bindTripId: parsed.data.bindTripId,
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
