const { DEMO_MEMBERS, DEMO_TRIP_ID } = require("../../config");
const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const {
  CHANGE_TYPE_LABELS,
  formatDateTime,
  URGENCY_LABELS,
} = require("../../utils/format");

const TYPE_OPTIONS = [
  { key: "weather_rain", label: "突发降雨" },
  { key: "transport_delay", label: "交通延误" },
  { key: "attraction_closed", label: "景点闭馆" },
  { key: "member_delay", label: "成员晚点/离队" },
  { key: "booking_canceled", label: "预订取消" },
];

const URGENCY_OPTIONS = [
  { key: "within_2h", label: "2小时内" },
  { key: "within_15m", label: "15分钟内" },
  { key: "hours_away", label: "数小时后" },
];

Page({
  data: {
    tripId: "",
    activeTab: "changes", // changes | notifications
    typeOptions: TYPE_OPTIONS,
    urgencyOptions: URGENCY_OPTIONS,
    typeIdx: 0,
    urgencyIdx: 0,
    title: "",
    description: "",
    changes: [],
    notifications: [],
    currentVersion: 1,
    isOrganizer: false,
    busy: false,
    loading: true,
    error: "",
  },

  onLoad(options) {
    const tripId = options && options.tripId ? decodeURIComponent(options.tripId) : DEMO_TRIP_ID;
    const isRain = options && options.prefill === "rain";
    this.setData({
      tripId,
      title: isRain ? "预报下午有降雨，切换室内方案" : "",
      description: isRain ? "户外海边路段受降雨影响，希望替换为顺路的室内展馆或书店咖啡。" : "",
    });
    this.loadAll();
  },

  onPullDownRefresh() {
    this.loadAll().finally(() => wx.stopPullDownRefresh());
  },

  loadAll() {
    this.setData({ error: "" });
    const isDemo = this.data.tripId === DEMO_TRIP_ID;
    const demoMember =
      DEMO_MEMBERS.find((x) => x.id === sessionStore.getDemoMemberId()) ||
      DEMO_MEMBERS[0];
    const sessPromise = isDemo
      ? Promise.resolve({
          member: {
            memberId: demoMember.id,
            name: demoMember.name,
            role: demoMember.role,
          },
        })
      : api.getSession(this.data.tripId).catch(() => null);
    return Promise.all([
      api.listChanges(this.data.tripId).catch(() => ({ changes: [] })),
      api.listNotifications(this.data.tripId).catch(() => ({ notifications: [] })),
      api.getFinalPlan(this.data.tripId).catch(() => null),
      sessPromise,
    ])
      .then(([chRes, nRes, finalPlan, sessRes]) => {
        const changes = ((chRes && chRes.changes) || []).map((c) => {
          const ev = c.event || c;
          return Object.assign({}, c, {
            title: ev.title || c.title || "行中变更",
            typeLabel: CHANGE_TYPE_LABELS[ev.type] || ev.type || "变更",
            urgencyLabel: URGENCY_LABELS[ev.urgency] || ev.urgency || "",
            createdLabel: formatDateTime(c.createdAt || ev.occurredAt),
            options: (c.proposal && c.proposal.options) || [],
          });
        });
        const notifications = ((nRes && nRes.notifications) || []).map((n) =>
          Object.assign({}, n, {
            timeLabel: formatDateTime(n.createdAt),
          }),
        );
        this.setData({
          loading: false,
          changes,
          notifications,
          currentVersion: (finalPlan && finalPlan.version) || 1,
          isOrganizer: Boolean(
            sessRes && sessRes.member && sessRes.member.role === "organizer",
          ),
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: (err && err.message) || "加载变更记录失败",
        });
      });
  },

  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.tab });
  },

  onTypeChange(e) {
    this.setData({ typeIdx: Number(e.detail.value || 0) });
  },

  onUrgencyChange(e) {
    this.setData({ urgencyIdx: Number(e.detail.value || 0) });
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  onCreateChange() {
    const title = this.data.title.trim();
    const description = this.data.description.trim();
    if (!title || !description || this.data.busy) {
      wx.showToast({ title: "请填写变化标题和说明", icon: "none" });
      return;
    }
    this.setData({ busy: true });
    api
      .createChange(this.data.tripId, {
        type: TYPE_OPTIONS[this.data.typeIdx].key,
        urgency: URGENCY_OPTIONS[this.data.urgencyIdx].key,
        title,
        description,
        occurredAt: new Date().toISOString(),
        source: "estimated",
      })
      .then(() => {
        this.setData({ busy: false, title: "", description: "" });
        wx.showToast({ title: "已生成局部修复预案", icon: "success" });
        this.loadAll();
      })
      .catch((err) => {
        this.setData({ busy: false });
        wx.showToast({ title: (err && err.message) || "发起失败", icon: "none" });
      });
  },

  onConfirmOption(e) {
    const { changeid, optionid, decision } = e.currentTarget.dataset;
    api
      .confirmChange(this.data.tripId, changeid, { optionId: optionid, decision })
      .then(() => {
        wx.showToast({ title: decision === "accept" ? "已确认备选" : "已拒绝", icon: "success" });
        this.loadAll();
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "操作失败", icon: "none" });
      });
  },

  onPublishOption(e) {
    const { changeid, optionid, title } = e.currentTarget.dataset;
    wx.showModal({
      title: "发布新版本行程？",
      content: `将采用「${title || "该修复方案"}」发布为 v${this.data.currentVersion + 1}，未受影响的主干保持不变。`,
      success: (res) => {
        if (!res.confirm) return;
        api
          .publishChange(this.data.tripId, changeid, {
            optionId: optionid,
            baseVersion: this.data.currentVersion,
            userConfirmed: true,
          })
          .then(() => {
            wx.showToast({ title: "已发布新版本", icon: "success" });
            this.loadAll();
          })
          .catch((err) => {
            wx.showToast({ title: (err && err.message) || "发布失败", icon: "none" });
          });
      },
    });
  },

  onMarkRead(e) {
    const id = e.currentTarget.dataset.id;
    api
      .markNotificationRead(this.data.tripId, id)
      .then(() => this.loadAll())
      .catch(() => {});
  },
});
