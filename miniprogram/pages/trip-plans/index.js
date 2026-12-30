const { DEMO_MEMBERS, DEMO_TRIP_ID } = require("../../config");
const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const {
  CONFIDENCE_LABELS,
  formatMoney,
  PLAN_TYPE_LABELS,
  VOTE_STANCE_LABELS,
} = require("../../utils/format");

const VOTE_OPTIONS = [
  { key: "love", label: "很想体验" },
  { key: "acceptable", label: "可以接受" },
  { key: "reluctant", label: "勉强接受" },
  { key: "reject", label: "无法接受" },
];

Page({
  data: {
    tripId: "",
    isDemo: false,
    member: null,
    isOrganizer: false,
    plans: [],
    currentVersion: 0,
    voteOptions: VOTE_OPTIONS,
    generating: false,
    publishingId: "",
    loading: true,
    error: "",
  },

  onLoad(options) {
    const tripId = options && options.tripId ? decodeURIComponent(options.tripId) : DEMO_TRIP_ID;
    this.setData({ tripId, isDemo: tripId === DEMO_TRIP_ID });
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  loadData() {
    this.setData({ error: "" });
    const demoMember =
      DEMO_MEMBERS.find((x) => x.id === sessionStore.getDemoMemberId()) ||
      DEMO_MEMBERS[0];
    const sessPromise = this.data.isDemo
      ? Promise.resolve({
          member: {
            memberId: demoMember.id,
            role: demoMember.role,
            name: demoMember.name,
          },
        })
      : api.getSession(this.data.tripId);

    return Promise.all([api.getPlans(this.data.tripId), sessPromise])
      .then(([res, sessRes]) => {
        const me = (sessRes && sessRes.member) || null;
        const votesByPlanId = (res && res.votesByPlanId) || {};
        const decorated = ((res && res.plans) || []).map((p) => {
          const voteSummary = votesByPlanId[p.id] || {};
          const myVote = voteSummary.myVote || null;
          return Object.assign({}, p, {
            typeLabel: PLAN_TYPE_LABELS[p.type] || p.type,
            totalLabel: formatMoney(p.estimatedTotalCostCents || 0),
            perPersonLabel: p.estimatedPerPersonRangeCents
              ? `${formatMoney(p.estimatedPerPersonRangeCents.min)} - ${formatMoney(p.estimatedPerPersonRangeCents.max)}`
              : "",
            confidenceLabel:
              CONFIDENCE_LABELS[p.dataConfidence || "estimated"] || "参考估算",
            constraintStatusLabel:
              p.hardConstraintStatus === "passed"
                ? "硬约束通过"
                : p.hardConstraintStatus === "failed"
                  ? "硬约束冲突"
                  : "待确认约束",
            myVoteStance: myVote ? myVote.stance : "",
            myVoteLabel: myVote ? VOTE_STANCE_LABELS[myVote.stance] || myVote.stance : "",
            counts: voteSummary.counts || {
              love: 0,
              acceptable: 0,
              reluctant: 0,
              reject: 0,
            },
          });
        });

        this.setData({
          loading: false,
          member: me,
          isOrganizer: Boolean(me && me.role === "organizer"),
          plans: decorated,
          currentVersion:
            (res && res.sharedState && res.sharedState.currentVersion) ||
            (res && res.currentVersion) ||
            0,
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: (err && err.message) || "加载候选方案失败",
        });
      });
  },

  onGeneratePlans() {
    if (this.data.generating) return;
    this.setData({ generating: true });
    api
      .generateAiPlans(this.data.tripId, {})
      .then(() => {
        this.setData({ generating: false });
        wx.showToast({ title: "已生成 3 套候选方案", icon: "success" });
        this.loadData();
      })
      .catch((err) => {
        this.setData({ generating: false });
        wx.showToast({ title: (err && err.message) || "生成失败", icon: "none" });
      });
  },

  onVote(e) {
    const { planid, stance } = e.currentTarget.dataset;
    if (stance === "reject") {
      wx.showModal({
        title: "填写无法接受的原因",
        editable: true,
        placeholderText: "如：返程太晚 / 超预算",
        success: (modalRes) => {
          if (!modalRes.confirm) return;
          const comment = (modalRes.content || "").trim();
          if (!comment) {
            wx.showToast({ title: "请填写一句话原因", icon: "none" });
            return;
          }
          this.submitVote(planid, stance, comment);
        },
      });
      return;
    }
    this.submitVote(planid, stance, undefined);
  },

  submitVote(planId, stance, comment) {
    api
      .votePlan(this.data.tripId, planId, Object.assign({ stance }, comment ? { comment } : {}))
      .then(() => {
        wx.showToast({ title: "已记录投票", icon: "success" });
        this.loadData();
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "投票失败", icon: "none" });
      });
  },

  onFinalizeAndPublish(e) {
    const planId = e.currentTarget.dataset.planid;
    const title = e.currentTarget.dataset.title || "该方案";
    if (!this.data.member || this.data.publishingId) return;

    if (this.data.isDemo) {
      wx.showModal({
        title: "确认发布该方案？",
        content: `演示模式下将把「${title}」设为最终共享行程。`,
        success: (res) => {
          if (!res.confirm) return;
          this.setData({ publishingId: planId });
          api
            .selectPlan(this.data.tripId, planId, {
              selectedByMemberId: this.data.member.memberId,
              userConfirmed: true,
            })
            .then(() => {
              this.setData({ publishingId: "" });
              wx.navigateTo({
                url: `/pages/trip-plan/index?tripId=${encodeURIComponent(this.data.tripId)}`,
              });
            })
            .catch((err) => {
              this.setData({ publishingId: "" });
              wx.showToast({ title: (err && err.message) || "发布失败", icon: "none" });
            });
        },
      });
      return;
    }

    this.setData({ publishingId: planId });
    api
      .finalizePlan(this.data.tripId, planId, {
        baseVersion: this.data.currentVersion,
        branches: [],
        selectedPlaces: [],
      })
      .then((preview) => {
        this.setData({ publishingId: "" });
        const segCount = (preview && preview.sharedSegments && preview.sharedSegments.length) || 0;
        wx.showModal({
          title: `定稿预览 · 发布「${title}」？`,
          content: `已整理 ${segCount} 个共同主干片段。确认后将发布为正式共享版本 v${this.data.currentVersion + 1}。`,
          confirmText: "确认发布",
          success: (res) => {
            if (!res.confirm) return;
            this.setData({ publishingId: planId });
            api
              .selectPlan(this.data.tripId, planId, {
                selectedByMemberId: this.data.member.memberId,
                userConfirmed: true,
                baseVersion: this.data.currentVersion,
                finalizationId: preview.finalizationId,
              })
              .then(() => {
                this.setData({ publishingId: "" });
                wx.showToast({ title: "已发布共享行程", icon: "success" });
                wx.navigateTo({
                  url: `/pages/trip-plan/index?tripId=${encodeURIComponent(this.data.tripId)}`,
                });
              })
              .catch((err) => {
                this.setData({ publishingId: "" });
                wx.showToast({ title: (err && err.message) || "发布失败", icon: "none" });
              });
          },
        });
      })
      .catch((err) => {
        this.setData({ publishingId: "" });
        wx.showToast({ title: (err && err.message) || "生成定稿预览失败", icon: "none" });
      });
  },
});
