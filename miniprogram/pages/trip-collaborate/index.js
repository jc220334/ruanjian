const { DEMO_MEMBERS, DEMO_TRIP_ID } = require("../../config");
const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const { chooseAndEncodeImages } = require("../../utils/request");
const {
  createClientId,
  formatDateTime,
  parseBudgetCents,
  SIGNAL_KIND_LABELS,
  SIGNAL_STATUS_LABELS,
} = require("../../utils/format");

Page({
  data: {
    tripId: "",
    isDemo: false,
    demoMembers: DEMO_MEMBERS,
    demoMemberId: "member-a",
    activeTab: "board", // board | materials | decisions | lodging
    workspace: null,
    member: null,
    isOrganizer: false,
    memberNameMap: {},
    inviteInfo: null,
    recoveryCode: "",
    // 材料提取
    rawChatText: "",
    pickedImages: [],
    extractBusy: false,
    extractResult: null,
    applyCandidates: [],
    applyBusy: false,
    applyMessage: "",
    // 快决
    decisionTitle: "",
    decisionProposal: "",
    decisionCategory: "dining",
    decisionBusy: false,
    // 住宿
    lodgingName: "",
    lodgingAddress: "",
    lodgingBusy: false,
    // 轮询状态
    lastRevision: "",
    loading: true,
    error: "",
  },

  _pollTimer: null,

  onLoad(options) {
    const tripId = options && options.tripId ? decodeURIComponent(options.tripId) : DEMO_TRIP_ID;
    const isDemo = tripId === DEMO_TRIP_ID;
    this.setData({
      tripId,
      isDemo,
      demoMemberId: sessionStore.getDemoMemberId(),
      recoveryCode: sessionStore.getRecoveryCode(tripId),
    });
    this.loadAll();
  },

  onShow() {
    this.startPolling();
  },

  onHide() {
    this.stopPolling();
  },

  onUnload() {
    this.stopPolling();
  },

  onPullDownRefresh() {
    this.loadAll().finally(() => wx.stopPullDownRefresh());
  },

  startPolling() {
    this.stopPolling();
    if (this.data.isDemo) return;
    this._pollTimer = setInterval(() => {
      api
        .getLiveSnapshot(this.data.tripId)
        .then((res) => {
          const snap = res && res.snapshot;
          if (!snap) return;
          if (this.data.lastRevision && snap.revision !== this.data.lastRevision) {
            this.loadAll();
          } else {
            this.setData({ lastRevision: snap.revision });
          }
        })
        .catch(() => {
          // 轮询失败静默忽略
        });
    }, 5000);
  },

  stopPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  },

  loadAll() {
    const tripId = this.data.tripId;
    this.setData({ error: "" });
    const sessionPromise = this.data.isDemo
      ? Promise.resolve({
          member: (() => {
            const m =
              DEMO_MEMBERS.find((x) => x.id === this.data.demoMemberId) ||
              DEMO_MEMBERS[0];
            return { memberId: m.id, name: m.name, role: m.role };
          })(),
        })
      : api.getSession(tripId);

    return Promise.all([api.getWorkspace(tripId), sessionPromise])
      .then(([ws, sessRes]) => {
        const me = (sessRes && sessRes.member) || null;
        const map = {};
        (ws.members || []).forEach((m) => {
          map[m.id] = m.name;
        });

        const decoratedSignals = (ws.signals || []).map((s) =>
          Object.assign({}, s, {
            kindLabel: SIGNAL_KIND_LABELS[s.kind] || s.kind,
            statusLabel: SIGNAL_STATUS_LABELS[s.status] || s.status,
            ownerName: s.memberId ? map[s.memberId] || "成员" : "团队共性",
            canAct: Boolean(me && s.memberId === me.memberId),
          }),
        );

        const decoratedConflicts = ((ws.consensus && ws.consensus.conflicts) || []).map((c) => {
          const accepted = c.confirmedByMemberIds || [];
          const declined = c.declinedByMemberIds || [];
          return Object.assign({}, c, {
            myAccepted: Boolean(me && accepted.indexOf(me.memberId) >= 0),
            myDeclined: Boolean(me && declined.indexOf(me.memberId) >= 0),
            statusLabel:
              c.resolutionStatus === "resolved"
                ? "已达成"
                : c.resolutionStatus === "declined"
                  ? "有成员拒绝"
                  : c.resolutionStatus === "partially_resolved"
                    ? "部分确认"
                    : "待协调",
          });
        });

        const quickDecisions = ((ws.governance && ws.governance.quickDecisions) || []).map((d) => {
          const mine = me ? (d.responses || []).find((r) => r.memberId === me.memberId) : null;
          return Object.assign({}, d, {
            myStance: mine ? mine.stance : "",
            responseCount: (d.responses || []).length,
            targetCount: (d.targetMemberIds || []).length,
          });
        });

        const lodging = ws.lodging || null;
        const isOrganizer = Boolean(me && me.role === "organizer");

        this.setData({
          loading: false,
          member: me,
          isOrganizer,
          memberNameMap: map,
          workspace: Object.assign({}, ws, {
            timeLabel: ws.trip
              ? `${formatDateTime(ws.trip.startAt)} — ${formatDateTime(ws.trip.endAt)}`
              : "",
            decoratedSignals,
            decoratedConflicts,
            quickDecisions,
          }),
          lodgingName: lodging && !this.data.lodgingName ? lodging.name : this.data.lodgingName,
          lodgingAddress: lodging && !this.data.lodgingAddress ? lodging.address : this.data.lodgingAddress,
        });

        if (!this.data.isDemo && isOrganizer) {
          api
            .getInvitation(tripId)
            .then((inv) => {
              this.setData({ inviteInfo: inv });
              if (inv && inv.shareToken) {
                sessionStore.saveInviteToken(tripId, inv.shareToken);
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: (err && err.message) || "加载协作空间失败",
        });
      });
  },

  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.tab });
  },

  onDemoMemberChange(e) {
    const idx = Number(e.detail.value || 0);
    const chosen = DEMO_MEMBERS[idx] || DEMO_MEMBERS[0];
    sessionStore.setDemoMemberId(chosen.id);
    this.setData({ demoMemberId: chosen.id });
    this.loadAll();
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  copyInviteText() {
    const inv = this.data.inviteInfo;
    const token = (inv && inv.shareToken) || sessionStore.getInviteToken(this.data.tripId);
    const text = token
      ? `快来一起策划「${(this.data.workspace && this.data.workspace.trip.title) || "周末旅行"}」：tripId=${this.data.tripId} token=${token}`
      : `行程 ID：${this.data.tripId}`;
    wx.setClipboardData({ data: text });
  },

  rotateInviteLink() {
    api
      .rotateInvitation(this.data.tripId)
      .then((inv) => {
        this.setData({ inviteInfo: inv });
        if (inv && inv.shareToken) {
          sessionStore.saveInviteToken(this.data.tripId, inv.shareToken);
        }
        wx.showToast({ title: "已生成新邀请码", icon: "success" });
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "轮换失败", icon: "none" });
      });
  },

  copyRecoveryCode() {
    if (!this.data.recoveryCode) return;
    wx.setClipboardData({ data: this.data.recoveryCode });
  },

  rotateRecoveryCode() {
    api
      .rotateRecoveryCode(this.data.tripId)
      .then((res) => {
        if (res && res.recoveryCode) {
          sessionStore.saveRecoveryCode(this.data.tripId, res.recoveryCode);
          this.setData({ recoveryCode: res.recoveryCode });
          wx.setClipboardData({ data: res.recoveryCode });
        }
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "轮换恢复码失败", icon: "none" });
      });
  },

  onSignalAction(e) {
    const { id, action } = e.currentTarget.dataset;
    api
      .updateSignal(this.data.tripId, id, { action })
      .then(() => {
        wx.showToast({ title: action === "confirm" ? "已确认" : "已否定", icon: "success" });
        this.loadAll();
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "操作失败", icon: "none" });
      });
  },

  onConflictDecision(e) {
    const { id, decision } = e.currentTarget.dataset;
    if (!this.data.member) return;
    api
      .confirmConflict(this.data.tripId, id, {
        memberId: this.data.member.memberId,
        decision,
      })
      .then(() => {
        wx.showToast({ title: decision === "accept" ? "已接受协调" : "已拒绝协调", icon: "success" });
        this.loadAll();
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "确认失败", icon: "none" });
      });
  },

  // 材料提取
  onPickScreenshots() {
    chooseAndEncodeImages(3)
      .then((imgs) => {
        if (!imgs.length) return;
        this.setData({
          pickedImages: this.data.pickedImages.concat(imgs).slice(0, 6),
        });
      })
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "选图失败", icon: "none" });
      });
  },

  removePickedImage(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const list = this.data.pickedImages.slice();
    list.splice(idx, 1);
    this.setData({ pickedImages: list });
  },

  onExtractMaterials() {
    const rawText = this.data.rawChatText.trim();
    const images = this.data.pickedImages;
    if (!rawText && !images.length) {
      wx.showToast({ title: "请粘贴聊天文本或选择截图", icon: "none" });
      return;
    }
    const ws = this.data.workspace;
    this.setData({ extractBusy: true, applyMessage: "" });
    api
      .extractMaterials(this.data.tripId, {
        origin: ws && ws.trip ? ws.trip.origin : undefined,
        startAt: ws && ws.trip ? ws.trip.startAt : undefined,
        endAt: ws && ws.trip ? ws.trip.endAt : undefined,
        images: images.map((img) => ({
          sourceId: img.sourceId,
          imageUri: img.dataUrl,
          mimeType: img.mimeType,
        })),
        textMaterials: rawText
          ? [
              {
                sourceId: `chat-${Date.now()}`,
                sourceType: "chat",
                rawText,
              },
            ]
          : [],
      })
      .then((res) => {
        const me = this.data.member;
        const isOrg = this.data.isOrganizer;
        const candidates = ((res && res.signals) || []).map((s, idx) => {
          const isMine = Boolean(me && s.memberId === me.memberId);
          const isTeam = s.memberId === null && isOrg;
          const canStage = Boolean(isOrg && s.memberId && (!me || s.memberId !== me.memberId));
          const action = isMine || isTeam ? "confirm" : canStage ? "stage_pending" : "skip";
          const budgetCents =
            s.type === "budget"
              ? parseBudgetCents(`${s.content} ${(s.evidence && s.evidence[0] && s.evidence[0].quote) || ""}`)
              : undefined;
          return {
            candidateId: s.id || `candidate-${idx}`,
            checked: action !== "skip",
            action,
            targetMemberId: s.memberId || null,
            kind: s.type,
            kindLabel: SIGNAL_KIND_LABELS[s.type] || s.type,
            polarity: s.polarity,
            hardness: s.hardness,
            content: s.content,
            source: {
              type: s.sourceType || "chat",
              label: s.sourceType === "screenshot" ? "截图识别 · 待核对" : "材料原文",
              quote: s.evidence && s.evidence[0] && s.evidence[0].quote,
              sourceId: s.evidence && s.evidence[0] && s.evidence[0].sourceId,
            },
            evidence: s.evidence || [
              { sourceId: `ev-${idx}`, quote: s.content },
            ],
            confidence: s.confidence,
            budgetMaxCents: budgetCents,
            securityFlags: (res && res.securityFlags) || [],
          };
        });
        this.setData({
          extractBusy: false,
          extractResult: res,
          applyCandidates: candidates,
        });
      })
      .catch((err) => {
        this.setData({ extractBusy: false });
        wx.showToast({ title: (err && err.message) || "提取失败", icon: "none" });
      });
  },

  toggleCandidate(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const list = this.data.applyCandidates.slice();
    const item = list[idx];
    if (!item) return;
    item.checked = !item.checked;
    this.setData({ applyCandidates: list });
  },

  onApplyMaterials() {
    const selected = this.data.applyCandidates.filter((c) => c.checked);
    if (!selected.length) {
      wx.showToast({ title: "请至少勾选一条待写回信号", icon: "none" });
      return;
    }
    this.setData({ applyBusy: true, applyMessage: "" });
    const decisions = selected.map((c) => {
      const obj = {
        candidateId: c.candidateId,
        action: c.action === "skip" ? "confirm" : c.action,
        targetMemberId: c.targetMemberId,
        kind: c.kind,
        polarity: c.polarity,
        hardness: c.hardness,
        content: c.content,
        source: c.source,
        evidence: c.evidence,
        securityFlags: c.securityFlags || [],
      };
      if (typeof c.confidence === "number") obj.confidence = c.confidence;
      if (c.kind === "budget" && c.action === "confirm" && typeof c.budgetMaxCents === "number") {
        obj.budgetMaxCents = c.budgetMaxCents;
      }
      return obj;
    });

    api
      .applyMaterials(this.data.tripId, {
        idempotencyKey: createClientId(),
        decisions,
        retainRawMedia: false,
      })
      .then((res) => {
        this.setData({
          applyBusy: false,
          applyCandidates: [],
          extractResult: null,
          rawChatText: "",
          pickedImages: [],
          applyMessage: `已写回 ${(res.appliedSignalIds || []).length} 条新信号，合并 ${(res.mergedSignalIds || []).length} 条。`,
        });
        this.loadAll();
      })
      .catch((err) => {
        this.setData({ applyBusy: false });
        wx.showToast({ title: (err && err.message) || "写回失败", icon: "none" });
      });
  },

  // 15 秒快决
  onCreateDecision() {
    const title = this.data.decisionTitle.trim();
    const proposal = this.data.decisionProposal.trim();
    if (!title || !proposal) {
      wx.showToast({ title: "请填写提议标题与内容", icon: "none" });
      return;
    }
    this.setData({ decisionBusy: true });
    api
      .createQuickDecision(this.data.tripId, {
        title,
        proposal,
        category: this.data.decisionCategory,
      })
      .then(() => {
        this.setData({ decisionBusy: false, decisionTitle: "", decisionProposal: "" });
        wx.showToast({ title: "已发起快决", icon: "success" });
        this.loadAll();
      })
      .catch((err) => {
        this.setData({ decisionBusy: false });
        wx.showToast({ title: (err && err.message) || "发起失败", icon: "none" });
      });
  },

  onRespondDecision(e) {
    const { id, stance } = e.currentTarget.dataset;
    const submit = (reason) => {
      const payload = { stance };
      if (reason) payload.reason = reason;
      api
        .respondQuickDecision(this.data.tripId, id, payload)
        .then(() => {
          wx.showToast({ title: "已记录表态", icon: "success" });
          this.loadAll();
        })
        .catch((err) => {
          wx.showToast({ title: (err && err.message) || "表态失败", icon: "none" });
        });
    };

    if (stance === "veto") {
      wx.showModal({
        title: "暂缓或反对该提议",
        editable: true,
        placeholderText: "可填写一句原因（选填）",
        confirmText: "提交表态",
        success: (modalRes) => {
          if (!modalRes.confirm) return;
          submit((modalRes.content || "").trim());
        },
      });
      return;
    }
    submit("");
  },

  // 共同住宿
  onSaveLodging() {
    const name = this.data.lodgingName.trim();
    const address = this.data.lodgingAddress.trim();
    if (!name || address.length < 2) {
      wx.showToast({ title: "请填写酒店名称和地址", icon: "none" });
      return;
    }
    this.setData({ lodgingBusy: true });
    const city =
      (this.data.workspace &&
        this.data.workspace.trip &&
        this.data.workspace.trip.destinationPreference) ||
      "";
    api
      .geocodeAddress({
        tripId: this.data.tripId,
        address,
        city,
      })
      .then((geo) =>
        api.updateLodging(this.data.tripId, {
          name,
          address,
          latitude: geo.latitude,
          longitude: geo.longitude,
        }),
      )
      .then(() => {
        this.setData({ lodgingBusy: false });
        wx.showToast({ title: "已保存住宿锚点", icon: "success" });
        this.loadAll();
      })
      .catch((err) => {
        this.setData({ lodgingBusy: false });
        wx.showToast({ title: (err && err.message) || "保存住宿失败", icon: "none" });
      });
  },

  goPlans() {
    wx.navigateTo({
      url: `/pages/trip-plans/index?tripId=${encodeURIComponent(this.data.tripId)}`,
    });
  },

  goFinalPlan() {
    wx.navigateTo({
      url: `/pages/trip-plan/index?tripId=${encodeURIComponent(this.data.tripId)}`,
    });
  },

  goJoinByCode() {
    wx.navigateTo({
      url: `/pages/trip-join/index?tripId=${encodeURIComponent(this.data.tripId)}`,
    });
  },

  onShareAppMessage() {
    const inv = this.data.inviteInfo;
    const token = (inv && inv.shareToken) || sessionStore.getInviteToken(this.data.tripId);
    const title = (this.data.workspace && this.data.workspace.trip.title) || "周末共创旅行";
    if (token && !this.data.isDemo) {
      return {
        title: `邀请你加入「${title}」，30 秒填偏好`,
        path: `/pages/trip-join/index?tripId=${encodeURIComponent(this.data.tripId)}&token=${encodeURIComponent(token)}`,
      };
    }
    return {
      title: `查看「${title}」协作共识板`,
      path: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(this.data.tripId)}`,
    };
  },
});
