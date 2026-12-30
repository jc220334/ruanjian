import { NextResponse } from "next/server";

import { apiError } from "@/lib/api-response";
import {
  createOAuthAuthorizationUrl,
  isOAuthProviderConfigured,
  type OAuthProviderKey,
} from "@/lib/auth/oauth-providers";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

function isValidProvider(raw: string): raw is OAuthProviderKey {
  return raw === "wechat_open" || raw === "github";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ provider: string }> },
) {
  const { provider } = await context.params;
  if (!isValidProvider(provider)) {
    return apiError(400, "INVALID_REQUEST", "不支持的第三方登录渠道");
  }
  if (!isOAuthProviderConfigured(provider)) {
    return apiError(
      503,
      "INTERNAL_ERROR",
      `当前环境尚未配置 ${provider} 登录凭据`,
    );
  }

  try {
    const url = new URL(request.url);
    const redirectTo = url.searchParams.get("redirectTo") ?? "/";
    const bindTripId = url.searchParams.get("bindTripId") ?? undefined;
    const mode = url.searchParams.get("mode") === "bind" ? "bind" : "login";

    const { authorizationUrl } = await createOAuthAuthorizationUrl({
      provider,
      redirectTo,
      bindTripId,
      mode,
      request,
    });
    return NextResponse.redirect(authorizationUrl);
  } catch (error) {
    return handleRouteError(error);
  }
}
