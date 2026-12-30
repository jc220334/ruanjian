export type WechatAuthMode = "auto" | "live" | "mock";

export type WechatMiniProgramConfig = {
  appId: string;
  appSecret: string;
  mode: WechatAuthMode;
};

export function readWechatMiniProgramConfig(): WechatMiniProgramConfig {
  const rawMode = (process.env.WECHAT_AUTH_MODE ?? "auto").trim().toLowerCase();
  const mode: WechatAuthMode =
    rawMode === "live" || rawMode === "mock" ? rawMode : "auto";
  return {
    appId: process.env.WECHAT_MINIPROGRAM_APP_ID?.trim() ?? "",
    appSecret: process.env.WECHAT_MINIPROGRAM_APP_SECRET?.trim() ?? "",
    mode,
  };
}

export function isWechatMiniProgramConfigured(): boolean {
  const config = readWechatMiniProgramConfig();
  return Boolean(config.appId && config.appSecret);
}
