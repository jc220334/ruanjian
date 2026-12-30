const { DEMO_TRIP_ID } = require("../../config");
const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const { parseInviteInput } = require("../../utils/invite-parser");
const { formatDateShort, TRIP_STATUS_LABELS } = require("../../utils/format");

Page({
  data: {
    trips: [],
    drafts: [],
    isDemoMode: false,
    loading: true,
    error: "",
    apiBaseUrl: "",
    inviteInput: "",
    demoTripId: DEMO_TRIP_ID,
  },

  onShow() {
    this.setData({
      apiBaseUrl: sessionStore.getApiBaseUrl(),
      drafts: sessionStore.listCanvasDrafts(),
    });
    this.loadTrips();
  },

  onPullDownRefresh() {
    this.setData({ drafts: sessionStore.listCanvasDrafts() });
    this.loadTrips().finally(() => wx.stopPullDownRefresh());
  },

  loadTrips() {
    this.setData({ loading: true, error: "" });
    return api
      .listMyTrips()
      .then((res) => {
        const list = ((res && res.trips) || []).map((t) =>
          Object.assign({}, t, {
            statusLabel: TRIP_STATUS_LABELS[t.status] || t.status,
            roleLabel: t.myRole === "organizer" ? "发起人" : "成员",
            dateRangeLabel: `${formatDateShort(t.startAt)} - ${formatDateShort(t.endAt)}`,
          }),
        );
        this.setData({
          trips: list,
          isDemoMode: Boolean(res && res.isDemo),
          loading: false,
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: (err && err.message) || "加载行程列表失败",
        });
      });
  },

  onInviteInput(e) {
    this.setData({ inviteInput: e.detail.value });
  },

  pasteFromClipboard() {
    wx.getClipboardData({
      success: (res) => {
        const text = (res && res.data) || "";
        this.setData({ inviteInput: text });
        const parsed = parseInviteInput(text);
        if (parsed && parsed.tripId) {
          this.goJoin(parsed.tripId, parsed.shareToken);
        } else if (text) {
          wx.showToast({ title: "已粘贴，请检查格式", icon: "none" });
        }
      },
      fail: () => {
        wx.showToast({ title: "无法读取剪贴板", icon: "none" });
      },
    });
  },

  submitInvite() {
    const parsed = parseInviteInput(this.data.inviteInput);
    if (!parsed || !parsed.tripId) {
      wx.showToast({
        title: "请粘贴有效的邀请链接或「tripId token」",
        icon: "none",
      });
      return;
    }
    this.goJoin(parsed.tripId, parsed.shareToken);
  },

  goJoin(tripId, shareToken) {
    const query = `tripId=${encodeURIComponent(tripId)}${shareToken ? `&token=${encodeURIComponent(shareToken)}` : ""}`;
    wx.navigateTo({ url: `/pages/trip-join/index?${query}` });
  },

  openTrip(e) {
    const { tripid, version } = e.currentTarget.dataset;
    if (!tripid) return;
    if (Number(version) > 0) {
      wx.navigateTo({
        url: `/pages/trip-plan/index?tripId=${encodeURIComponent(tripid)}`,
      });
    } else {
      wx.navigateTo({
        url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(tripid)}`,
      });
    }
  },

  openTripCollaborate(e) {
    const tripId = e.currentTarget.dataset.tripid || this.data.demoTripId;
    wx.navigateTo({
      url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(tripId)}`,
    });
  },

  openDraft(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({
      url: `/pages/editorial/index?id=${encodeURIComponent(id)}`,
    });
  },

  openSettings() {
    wx.navigateTo({ url: "/pages/settings/index" });
  },

  goCreate() {
    wx.switchTab({ url: "/pages/trip-create/index" });
  },
});
