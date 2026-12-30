const { ACCENT_PALETTES, DEFAULT_API_BASE_URL } = require("./config");
const sessionStore = require("./utils/session-store");
const api = require("./services/api");

App({
  globalData: {
    apiBaseUrl: DEFAULT_API_BASE_URL,
    accentKey: "cobalt",
    accentHex: ACCENT_PALETTES.cobalt.hex,
    wechatAuth: {
      checked: false,
      configured: false,
      mode: "mock",
    },
  },

  onLaunch() {
    const apiBaseUrl = sessionStore.getApiBaseUrl();
    const accentKey = sessionStore.getAccentKey();
    const palette = ACCENT_PALETTES[accentKey] || ACCENT_PALETTES.cobalt;
    this.globalData.apiBaseUrl = apiBaseUrl;
    this.globalData.accentKey = palette.key;
    this.globalData.accentHex = palette.hex;

    this.bootstrapWechatSession();
  },

  bootstrapWechatSession() {
    if (typeof wx === "undefined" || typeof wx.login !== "function") {
      return;
    }
    wx.login({
      success: (res) => {
        if (!res || !res.code) return;
        api
          .exchangeWechatLoginCode(res.code)
          .then((data) => {
            this.globalData.wechatAuth = {
              checked: true,
              configured: Boolean(data && data.configured),
              mode: (data && data.mode) || "mock",
            };
          })
          .catch(() => {
            // 静默降级为本地成员会话令牌模式，不阻断首屏体验
            this.globalData.wechatAuth = {
              checked: true,
              configured: false,
              mode: "mock",
            };
          });
      },
      fail: () => {
        this.globalData.wechatAuth = {
          checked: true,
          configured: false,
          mode: "mock",
        };
      },
    });
  },
});
