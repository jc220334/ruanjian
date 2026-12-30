const { ACCENT_PALETTES, DEFAULT_API_BASE_URL } = require("../../config");
const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");

Page({
  data: {
    apiBaseUrl: "",
    defaultUrl: DEFAULT_API_BASE_URL,
    accentKey: "cobalt",
    accentList: Object.keys(ACCENT_PALETTES).map((k) => ACCENT_PALETTES[k]),
    sessionCount: 0,
    checking: false,
    healthInfo: null,
    wechatInfo: null,
    checkError: "",
  },

  onShow() {
    const sessions = sessionStore.getAllTripSessions();
    this.setData({
      apiBaseUrl: sessionStore.getApiBaseUrl(),
      accentKey: sessionStore.getAccentKey(),
      sessionCount: Object.keys(sessions).length,
    });
  },

  onUrlInput(e) {
    this.setData({ apiBaseUrl: e.detail.value });
  },

  useDefaultUrl() {
    this.setData({ apiBaseUrl: DEFAULT_API_BASE_URL });
  },

  saveAndCheck() {
    const saved = sessionStore.setApiBaseUrl(this.data.apiBaseUrl);
    const app = getApp();
    if (app && app.globalData) app.globalData.apiBaseUrl = saved;
    this.setData({ apiBaseUrl: saved, checking: true, checkError: "", healthInfo: null, wechatInfo: null });

    Promise.all([api.checkHealth(), api.getWechatAuthStatus()])
      .then(([health, wechat]) => {
        this.setData({
          checking: false,
          healthInfo: health,
          wechatInfo: wechat,
        });
        wx.showToast({ title: "连接成功", icon: "success" });
      })
      .catch((err) => {
        this.setData({
          checking: false,
          checkError: (err && err.message) || "连接失败",
        });
      });
  },

  onSelectAccent(e) {
    const key = e.currentTarget.dataset.key;
    const saved = sessionStore.setAccentKey(key);
    const app = getApp();
    if (app && app.globalData) {
      app.globalData.accentKey = saved;
      app.globalData.accentHex = ACCENT_PALETTES[saved].hex;
    }
    this.setData({ accentKey: saved });
    wx.showToast({ title: `已切换为${ACCENT_PALETTES[saved].label}`, icon: "none" });
  },

  onClearCaches() {
    wx.showModal({
      title: "清理本地会话与缓存？",
      content: "清理后将移除本地保存的成员会话令牌、画布草稿与离线行程快照。请确保已保存你的 12 位恢复码。",
      confirmColor: "#b91c1c",
      success: (res) => {
        if (!res.confirm) return;
        sessionStore.clearAllSessionsAndCaches();
        this.setData({ sessionCount: 0 });
        wx.showToast({ title: "已清理", icon: "success" });
      },
    });
  },
});
