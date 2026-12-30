import { NextResponse } from "next/server";

import { appendSetCookies } from "@/lib/api-response";
import {
  bindIdentityToUser,
  loginWithOAuthIdentity,
  resolveAuthenticatedUser,
} from "@/lib/auth/account-service";
import {
  consumeOAuthState,
  exchangeOAuthCodeForProfile,
  type OAuthProviderKey,
} from "@/lib/auth/oauth-providers";
import { logger } from "@/lib/infra/logger";

export const dynamic = "force-dynamic";

function isValidProvider(raw: string): raw is OAuthProviderKey {
  return raw === "wechat_open" || raw === "github";
}

function redirectToAuthError(request: Request, message: string) {
  const url = new URL("/auth", request.url);
  url.searchParams.set("error", message);
  return NextResponse.redirect(url);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  if (!isValidProvider(provider)) {
    return redirectToAuthError(request, "不支持的登录渠道");
  }

  const reqUrl = new URL(request.url);
  const code = reqUrl.searchParams.get("code") ?? "";
  const state = reqUrl.searchParams.get("state") ?? "";
  if (!code || !state) {
    return redirectToAuthError(request, "第三方授权回调缺少参数");
  }

  try {
    const statePayload = await consumeOAuthState(state, provider);
    if (!statePayload) {
      return redirectToAuthError(request, "授权状态已过期，请重试");
    }

    const profile = await exchangeOAuthCodeForProfile({
      provider,
      code,
      request,
    });

    if (statePayload.mode === "bind") {
      const currentUser = await resolveAuthenticatedUser(request);
      if (!currentUser) {
        return redirectToAuthError(request, "绑定前请先登录");
      }
      await bindIdentityToUser({
        userId: currentUser.id,
        provider: profile.provider,
        providerAccountId: profile.providerAccountId,
        unionId: profile.unionId,
      });
      return NextResponse.redirect(new URL(statePayload.redirectTo, request.url));
    }

    const result = await loginWithOAuthIdentity({
      profile,
      bindTripId: statePayload.bindTripId,
      request,
    });
    const response = NextResponse.redirect(
      new URL(statePayload.redirectTo, request.url),
    );
    return appendSetCookies(response, [result.cookieHeader]);
  } catch (err) {
    logger.warn({ err, provider }, "OAuth callback failed");
    return redirectToAuthError(
      request,
      err instanceof Error ? err.message : "第三方登录失败",
    );
  }
}
