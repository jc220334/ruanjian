const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const { parseQueryString } = require("../../utils/invite-parser");
const { formatDateTime } = require("../../utils/format");

const PARTICIPATION_MODES = [
  {
    mode: "follow_group",
    label: "日常随大家",
    desc: "选餐厅、排座位随大家安排，涉及额外费用或隐私会提醒你确认。",
  },
  {
    mode: "delegated",
    label: "请发起人帮忙定日常",
    desc: "常规小事可由发起人代为确认，费用与个人隐私仍需本人确认。",
  },
  {
    mode: "active",
    label: "每项都自己看",
    desc: "喜欢一起参与商量每一个细节。",
  },
];

Page({
  data: {
    tripId: "",
    shareToken: "",
    preview: null,
    modeTab: "join", // join | recover
    name: "",
    budgetYuan: "",
    age: "",
    participationMode: "follow_group",
    modes: PARTICIPATION_MODES,
    recoveryCode: "",
    loading: true,
    busy: false,
    error: "",
  },

  onLoad(options) {
    let tripId = options && options.tripId ? decodeURIComponent(options.tripId) : "";
    let shareToken =
      options && (options.token || options.shareToken)
        ? decodeURIComponent(options.token || options.shareToken)
        : "";

    if (options && options.scene) {
      const q = parseQueryString(decodeURIComponent(options.scene));
      tripId = tripId || q.t || "";
      shareToken = shareToken || q.k || "";
    }

    this.setData({
      tripId,
      shareToken,
      modeTab: shareToken ? "join" : "recover",
    });

    if (tripId && shareToken) {
      this.loadPreview(tripId, shareToken);
    } else {
      this.setData({ loading: false });
    }
  },

  loadPreview(tripId, shareToken) {
    this.setData({ loading: true, error: "" });
    api
      .getInvitePreview(tripId, shareToken)
      .then((preview) => {
        this.setData({
          loading: false,
          preview: Object.assign({}, preview, {
            timeLabel: `${formatDateTime(preview.startAt)} — ${formatDateTime(preview.endAt)}`,
          }),
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          modeTab: "recover",
          error: (err && err.message) || "邀请链接无效或已过期，可尝试使用恢复码找回",
        });
      });
  },

  switchTab(e) {
    this.setData({ modeTab: e.currentTarget.dataset.tab, error: "" });
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  selectParticipationMode(e) {
    this.setData({ participationMode: e.currentTarget.dataset.mode });
  },

  onJoin() {
    if (this.data.busy) return;
    const name = this.data.name.trim();
    if (!name) {
      this.setData({ error: "请填写你的昵称" });
      return;
    }
    const payload = {
      shareToken: this.data.shareToken,
      name,
      participationMode: this.data.participationMode,
    };
    const budgetNum = Number(this.data.budgetYuan);
    if (this.data.budgetYuan.trim() && Number.isFinite(budgetNum) && budgetNum >= 0) {
      payload.maxBudgetCents = Math.round(budgetNum * 100);
    }
    const ageNum = Number(this.data.age);
    if (this.data.age.trim() && Number.isInteger(ageNum) && ageNum >= 6 && ageNum <= 100) {
      payload.age = ageNum;
    }

    this.setData({ busy: true, error: "" });
    api
      .joinTrip(this.data.tripId, payload)
      .then((res) => {
        this.setData({ busy: false });
        if (res.recoveryCode) {
          sessionStore.saveRecoveryCode(this.data.tripId, res.recoveryCode);
          wx.showModal({
            title: "加入成功！请保存恢复码",
            content: `你的 12 位身份恢复码：\n${res.recoveryCode}\n\n换设备或清缓存后可用此码找回。`,
            confirmText: "复制并进入",
            cancelText: "直接进入",
            success: (modalRes) => {
              if (modalRes.confirm) {
                wx.setClipboardData({ data: res.recoveryCode });
              }
              wx.redirectTo({
                url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(this.data.tripId)}`,
              });
            },
          });
          return;
        }
        wx.redirectTo({
          url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(this.data.tripId)}`,
        });
      })
      .catch((err) => {
        this.setData({
          busy: false,
          error: (err && err.message) || "加入失败，请检查邀请链接",
        });
      });
  },

  onRecover() {
    if (this.data.busy) return;
    if (!this.data.tripId.trim()) {
      this.setData({ error: "请输入行程 ID" });
      return;
    }
    if (!this.data.recoveryCode.trim()) {
      this.setData({ error: "请输入 12 位身份恢复码" });
      return;
    }
    this.setData({ busy: true, error: "" });
    api
      .recoverSession(this.data.tripId.trim(), this.data.recoveryCode.trim())
      .then(() => {
        this.setData({ busy: false });
        wx.showToast({ title: "身份已恢复", icon: "success" });
        wx.redirectTo({
          url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(this.data.tripId.trim())}`,
        });
      })
      .catch((err) => {
        this.setData({
          busy: false,
          error: (err && err.message) || "恢复码无效",
        });
      });
  },
});
