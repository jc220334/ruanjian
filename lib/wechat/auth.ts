import { createHash } from "node:crypto";

import { readWechatMiniProgramConfig } from "@/lib/wechat/config";

export type WechatCodeExchangeResult = {
  configured: boolean;
  mode: "live" | "mock";
  openidHash: string | null;
  message: string;
};

type WechatJsCodeResponse = {
  openid?: string;
  session_key?: string;
  unionid?: string;
  errcode?: number;
  errmsg?: string;
};

function hashOpenId(openid: string, secret: string): string {
  const salt =
    process.env.CONFIRMATION_TOKEN_SECRET?.trim() ||
    secret ||
    "wechat-openid-default-salt";
  return createHash("sha256")
    .update(`wechat-mp:${salt}:${openid}`)
    .digest("hex");
}

export async function exchangeWechatMiniProgramCode(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WechatCodeExchangeResult> {
  const config = readWechatMiniProgramConfig();
  const hasCredentials = Boolean(config.appId && config.appSecret);

  if (config.mode === "mock" || !hasCredentials) {
    return {
      configured: hasCredentials,
      mode: "mock",
      openidHash: null,
      message: "未配置微信小程序 AppID/AppSecret，当前使用本地成员会话令牌模式",
    };
  }

  const params = new URLSearchParams({
    appid: config.appId,
    secret: config.appSecret,
    js_code: code,
    grant_type: "authorization_code",
  });
  const response = await fetchImpl(
    `https://api.weixin.qq.com/sns/jscode2session?${params.toString()}`,
    {
      method: "GET",
      signal: AbortSignal.timeout(8_000),
    },
  );

  if (!response.ok) {
    throw new Error(`微信登录服务 HTTP ${response.status}`);
  }

  const payload = (await response.json()) as WechatJsCodeResponse;
  if (payload.errcode && payload.errcode !== 0) {
    throw new Error(payload.errmsg || `微信登录换取失败（${payload.errcode}）`);
  }
  if (!payload.openid) {
    throw new Error("微信登录响应缺少 openid");
  }

  return {
    configured: true,
    mode: "live",
    openidHash: hashOpenId(payload.openid, config.appSecret),
    message: "已完成微信登录态校验",
  };
}
