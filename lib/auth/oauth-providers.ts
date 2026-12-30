import { randomUUID } from "node:crypto";

import { redisCacheGetJson, redisCacheSetJson, redisCacheDelete } from "@/lib/infra/redis";

export type OAuthProviderKey = "wechat_open" | "github";

export type OAuthProfile = {
  provider: OAuthProviderKey | "wechat_mini";
  providerAccountId: string;
  unionId?: string;
  displayName: string;
  avatarUrl?: string;
  rawMetadata?: Record<string, unknown>;
};

type OAuthStatePayload = {
  provider: OAuthProviderKey;
  redirectTo: string;
  bindTripId?: string;
  mode: "login" | "bind";
  createdAt: number;
};

export function isOAuthProviderConfigured(provider: OAuthProviderKey): boolean {
  if (provider === "wechat_open") {
    return Boolean(
      process.env.WECHAT_OPEN_APP_ID?.trim() &&
        process.env.WECHAT_OPEN_APP_SECRET?.trim(),
    );
  }
  if (provider === "github") {
    return Boolean(
      process.env.GITHUB_OAUTH_CLIENT_ID?.trim() &&
        process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim(),
    );
  }
  return false;
}

export function isWechatMiniConfigured(): boolean {
  return Boolean(
    process.env.WECHAT_MINI_APP_ID?.trim() &&
      process.env.WECHAT_MINI_APP_SECRET?.trim(),
  );
}

function getAppBaseUrl(request?: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (request) {
    const url = new URL(request.url);
    return `${url.protocol}//${url.host}`;
  }
  return "http://localhost:3000";
}

export async function createOAuthAuthorizationUrl(params: {
  provider: OAuthProviderKey;
  redirectTo?: string;
  bindTripId?: string;
  mode?: "login" | "bind";
  request?: Request;
}): Promise<{ authorizationUrl: string; state: string }> {
  const state = randomUUID().replace(/-/g, "");
  const payload: OAuthStatePayload = {
    provider: params.provider,
    redirectTo:
      params.redirectTo && params.redirectTo.startsWith("/")
        ? params.redirectTo
        : "/",
    bindTripId: params.bindTripId,
    mode: params.mode ?? "login",
    createdAt: Date.now(),
  };
  await redisCacheSetJson(`oauth:state:${state}`, payload, 600, "oauth-state");

  const callbackUrl = `${getAppBaseUrl(params.request)}/api/auth/oauth/${params.provider}/callback`;

  if (params.provider === "wechat_open") {
    const appId = process.env.WECHAT_OPEN_APP_ID?.trim();
    if (!appId) throw new Error("未配置 WECHAT_OPEN_APP_ID");
    const q = new URLSearchParams({
      appid: appId,
      redirect_uri: callbackUrl,
      response_type: "code",
      scope: "snsapi_login",
      state,
    });
    return {
      authorizationUrl: `https://open.weixin.qq.com/connect/qrconnect?${q.toString()}#wechat_redirect`,
      state,
    };
  }

  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  if (!clientId) throw new Error("未配置 GITHUB_OAUTH_CLIENT_ID");
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: callbackUrl,
    scope: "read:user user:email",
    state,
  });
  return {
    authorizationUrl: `https://github.com/login/oauth/authorize?${q.toString()}`,
    state,
  };
}

export async function consumeOAuthState(
  state: string,
  expectedProvider: OAuthProviderKey,
): Promise<OAuthStatePayload | null> {
  if (!state) return null;
  const key = `oauth:state:${state}`;
  const payload = await redisCacheGetJson<OAuthStatePayload>(key, "oauth-state");
  await redisCacheDelete(key);
  if (!payload || payload.provider !== expectedProvider) return null;
  if (Date.now() - payload.createdAt > 10 * 60_000) return null;
  return payload;
}

export async function exchangeOAuthCodeForProfile(params: {
  provider: OAuthProviderKey;
  code: string;
  request?: Request;
  fetchFn?: typeof fetch;
}): Promise<OAuthProfile> {
  const fetchFn = params.fetchFn ?? globalThis.fetch;

  if (params.provider === "wechat_open") {
    const appId = process.env.WECHAT_OPEN_APP_ID?.trim();
    const secret = process.env.WECHAT_OPEN_APP_SECRET?.trim();
    if (!appId || !secret) {
      throw new Error("微信开放平台 OAuth 配置不完整");
    }
    const tokenRes = await fetchFn(
      `https://api.weixin.qq.com/sns/oauth2/access_token?appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}&code=${encodeURIComponent(params.code)}&grant_type=authorization_code`,
      { signal: AbortSignal.timeout(8_000) },
    );
    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      openid?: string;
      unionid?: string;
      errcode?: number;
      errmsg?: string;
    };
    if (!tokenData.access_token || !tokenData.openid) {
      throw new Error(`微信授权换取令牌失败：${tokenData.errmsg || tokenData.errcode}`);
    }

    const userRes = await fetchFn(
      `https://api.weixin.qq.com/sns/userinfo?access_token=${encodeURIComponent(tokenData.access_token)}&openid=${encodeURIComponent(tokenData.openid)}&lang=zh_CN`,
      { signal: AbortSignal.timeout(8_000) },
    );
    const userData = (await userRes.json()) as {
      nickname?: string;
      headimgurl?: string;
      unionid?: string;
    };

    return {
      provider: "wechat_open",
      providerAccountId: tokenData.openid,
      unionId: userData.unionid ?? tokenData.unionid,
      displayName: userData.nickname?.trim() || "微信用户",
      avatarUrl: userData.headimgurl?.trim() || undefined,
    };
  }

  // GitHub OAuth2
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("GitHub OAuth 配置不完整");
  }
  const callbackUrl = `${getAppBaseUrl(params.request)}/api/auth/oauth/github/callback`;
  const tokenRes = await fetchFn("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code: params.code,
      redirect_uri: callbackUrl,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    error_description?: string;
  };
  if (!tokenData.access_token) {
    throw new Error(`GitHub 授权换取令牌失败：${tokenData.error_description || "unknown"}`);
  }

  const userRes = await fetchFn("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "weekend-trip-assistant",
    },
    signal: AbortSignal.timeout(8_000),
  });
  const userData = (await userRes.json()) as {
    id?: number;
    login?: string;
    name?: string;
    avatar_url?: string;
  };
  if (!userData.id) {
    throw new Error("获取 GitHub 用户信息失败");
  }

  return {
    provider: "github",
    providerAccountId: String(userData.id),
    displayName: userData.name?.trim() || userData.login?.trim() || "GitHub 用户",
    avatarUrl: userData.avatar_url?.trim() || undefined,
  };
}

export async function exchangeWechatMiniCode(params: {
  code: string;
  displayName?: string;
  fetchFn?: typeof fetch;
}): Promise<OAuthProfile> {
  const appId = process.env.WECHAT_MINI_APP_ID?.trim();
  const secret = process.env.WECHAT_MINI_APP_SECRET?.trim();
  if (!appId || !secret) {
    throw new Error("微信小程序登录未配置 WECHAT_MINI_APP_ID / WECHAT_MINI_APP_SECRET");
  }
  const fetchFn = params.fetchFn ?? globalThis.fetch;
  const res = await fetchFn(
    `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}&js_code=${encodeURIComponent(params.code)}&grant_type=authorization_code`,
    { signal: AbortSignal.timeout(8_000) },
  );
  const data = (await res.json()) as {
    openid?: string;
    unionid?: string;
    errcode?: number;
    errmsg?: string;
  };
  if (!data.openid) {
    throw new Error(`微信小程序登录失败：${data.errmsg || data.errcode}`);
  }
  return {
    provider: "wechat_mini",
    providerAccountId: data.openid,
    unionId: data.unionid,
    displayName: params.displayName?.trim() || "微信用户",
  };
}
