const { DEMO_MEMBERS, DEMO_TRIP_ID } = require("../../config");
const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const { buildWechatBroadcastText, chooseAndEncodeImages } = require("../../utils/request");
const { buildWechatMapData, toGcj02Coords } = require("../../utils/geo");
const {
  COST_SCOPE_LABELS,
  formatDateTime,
  formatMoney,
  TASK_CATEGORY_LABELS,
  TASK_STATUS_LABELS,
} = require("../../utils/format");

Page({
  data: {
    tripId: "",
    isDemo: false,
    activeTab: "itinerary", // itinerary | tasks | costs | share
    mineOnly: false,
    offlineMode: false,
    cachedAt: "",
    member: null,
    workspace: null,
    finalPlan: null,
    decoratedSegments: [],
    mapLatitude: 36.066,
    mapLongitude: 120.33,
    mapMarkers: [],
    mapPolyline: [],
    mapIncludePoints: [],
    weatherText: "",
    hasRainRisk: false,
    // 任务看板
    tasks: [],
    newTaskTitle: "",
    taskBusy: false,
    // 费用账本与小票 OCR
    ledger: null,
    costItems: [],
    transfers: [],
    costTitle: "",
    costAmountYuan: "",
    costScope: "shared",
    costBusy: false,
    ocrBusy: false,
    // 播报
    broadcastText: "",
    loading: true,
    error: "",
  },

  onLoad(options) {
    const tripId = options && options.tripId ? decodeURIComponent(options.tripId) : DEMO_TRIP_ID;
    this.setData({ tripId, isDemo: tripId === DEMO_TRIP_ID });
    this.loadAll();
  },

  onPullDownRefresh() {
    this.loadAll().finally(() => wx.stopPullDownRefresh());
  },

  loadAll() {
    const tripId = this.data.tripId;
    this.setData({ error: "" });
    const demoMember =
      DEMO_MEMBERS.find((x) => x.id === sessionStore.getDemoMemberId()) ||
      DEMO_MEMBERS[0];
    const sessPromise = this.data.isDemo
      ? Promise.resolve({
          member: {
            memberId: demoMember.id,
            name: demoMember.name,
            role: demoMember.role,
          },
        })
      : api.getSession(tripId);

    return Promise.all([
      api.getFinalPlan(tripId),
      api.getWorkspace(tripId).catch(() => null),
      sessPromise.catch(() => null),
    ])
      .then(([finalPlan, ws, sessRes]) => {
        const me = (sessRes && sessRes.member) || null;
        this.applyFinalState(finalPlan, ws, me, false, "");
        sessionStore.saveFinalPlanCache(tripId, { finalPlan, workspace: ws, member: me });
        this.loadWeather(finalPlan, ws);
        return Promise.all([this.loadTasks(), this.loadCosts()]);
      })
      .catch((err) => {
        const cached = sessionStore.loadFinalPlanCache(tripId);
        if (cached && cached.finalPlan) {
          this.applyFinalState(
            cached.finalPlan,
            cached.workspace,
            cached.member,
            true,
            formatDateTime(cached.cachedAt),
          );
          return;
        }
        this.setData({
          loading: false,
          error: (err && err.message) || "加载已发布行程失败",
        });
      });
  },

  applyFinalState(finalPlan, ws, me, offlineMode, cachedAt) {
    const segments = (finalPlan && finalPlan.sharedSegments) || [];
    const filteredSegs =
      this.data.mineOnly && me
        ? segments.filter(
            (s) =>
              !s.participantIds ||
              !s.participantIds.length ||
              s.participantIds.indexOf(me.memberId) >= 0,
          )
        : segments;

    const mapItems = filteredSegs
      .filter(
        (s) =>
          Array.isArray(s.coordinates) &&
          s.coordinates.length === 2 &&
          Number.isFinite(Number(s.coordinates[0])) &&
          Number.isFinite(Number(s.coordinates[1])),
      )
      .map((s) => ({
        id: s.id,
        name: s.title,
        coordinates: [Number(s.coordinates[0]), Number(s.coordinates[1])],
        coordSystem: s.coordSystem || "gcj02",
        address: s.location || s.title,
      }));
    const mapData = buildWechatMapData(mapItems, [], "#2563eb");

    const decoratedSegments = filteredSegs.map((s, idx) =>
      Object.assign({}, s, {
        indexLabel: idx + 1,
        timeRangeLabel: `${formatDateTime(s.startAt)}`,
        hasCoords:
          Array.isArray(s.coordinates) &&
          s.coordinates.length === 2 &&
          Number.isFinite(Number(s.coordinates[0])) &&
          Number.isFinite(Number(s.coordinates[1])),
      }),
    );

    const broadcastText = buildWechatBroadcastText(
      finalPlan,
      ws,
      this.data.tasks,
      this.data.ledger,
    );

    this.setData({
      loading: false,
      offlineMode,
      cachedAt,
      member: me,
      workspace: ws,
      finalPlan,
      decoratedSegments,
      mapLatitude: mapData.latitude,
      mapLongitude: mapData.longitude,
      mapMarkers: mapData.markers,
      mapPolyline: mapData.polyline,
      mapIncludePoints: mapData.includePoints,
      broadcastText,
    });
  },

  loadWeather(finalPlan, ws) {
    const loc =
      (ws && ws.trip && ws.trip.destinationPreference) ||
      (finalPlan && finalPlan.destination) ||
      "青岛";
    api
      .fetchWeather({
        tripId: this.data.tripId,
        location: loc,
        startDate: ws && ws.trip ? ws.trip.startAt.slice(0, 10) : "",
        endDate: ws && ws.trip ? ws.trip.endAt.slice(0, 10) : "",
      })
      .then((w) => {
        if (!w) return;
        const fc = w.forecasts || [];
        const rain = fc.some((d) => /雨|雷|雪/.test(d.dayText || "") || /雨/.test(d.nightText || ""));
        const nowStr = w.now ? `${w.now.text || ""} ${w.now.temperatureC || ""}℃`.trim() : "";
        const dayStr = fc[0] ? `${fc[0].dayText || ""} ${fc[0].lowC}~${fc[0].highC}℃` : "";
        this.setData({
          weatherText: [nowStr, dayStr].filter(Boolean).join(" · "),
          hasRainRisk: rain,
        });
      })
      .catch(() => {});
  },

  loadTasks() {
    return api
      .listTasks(this.data.tripId)
      .then((res) => {
        const list = ((res && res.tasks) || []).map((t) =>
          Object.assign({}, t, {
            categoryLabel: TASK_CATEGORY_LABELS[t.category] || "其他",
            statusLabel: TASK_STATUS_LABELS[t.status] || t.status,
          }),
        );
        this.setData({
          tasks: list,
          broadcastText: buildWechatBroadcastText(
            this.data.finalPlan,
            this.data.workspace,
            list,
            this.data.ledger,
          ),
        });
      })
      .catch(() => {});
  },

  loadCosts() {
    return api
      .getCosts(this.data.tripId)
      .then((ledger) => {
        const nameMap = {};
        const wsMembers = (this.data.workspace && this.data.workspace.members) || [];
        wsMembers.forEach((m) => {
          nameMap[m.id] = m.name;
        });
        ((ledger && ledger.memberBudgets) || []).forEach((m) => {
          if (m.memberId && m.name && !nameMap[m.memberId]) {
            nameMap[m.memberId] = m.name;
          }
        });

        const rawItems = (ledger && ledger.items) || [];
        const items = rawItems.map((it) =>
          Object.assign({}, it, {
            amountLabel: formatMoney(it.amountCents),
            scopeLabel: COST_SCOPE_LABELS[it.scope] || it.scope,
          }),
        );
        const sharedTotalCents = rawItems
          .filter((it) => it.scope === "shared")
          .reduce((sum, it) => sum + Number(it.amountCents || 0), 0);
        const totalCents =
          ledger && typeof ledger.teamTotalCents === "number"
            ? ledger.teamTotalCents
            : rawItems.reduce((sum, it) => sum + Number(it.amountCents || 0), 0);

        const settledKeys = (ledger && ledger.settledTransferKeys) || [];
        const transfers = ((ledger && ledger.settlement && ledger.settlement.transfers) || []).map((tr) => {
          const transferKey = `${tr.fromMemberId}->${tr.toMemberId}:${tr.amountCents}`;
          return Object.assign({}, tr, {
            key: transferKey,
            transferKey,
            fromName: nameMap[tr.fromMemberId] || tr.fromMemberId,
            toName: nameMap[tr.toMemberId] || tr.toMemberId,
            settled: settledKeys.indexOf(transferKey) >= 0,
            amountLabel: formatMoney(tr.amountCents),
          });
        });

        this.setData({
          ledger: Object.assign({}, ledger, {
            totalLabel: formatMoney(totalCents),
            sharedLabel: formatMoney(sharedTotalCents),
          }),
          costItems: items,
          transfers,
          broadcastText: buildWechatBroadcastText(
            this.data.finalPlan,
            this.data.workspace,
            this.data.tasks,
            ledger,
          ),
        });
      })
      .catch(() => {});
  },

  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.tab });
  },

  toggleMine() {
    const next = !this.data.mineOnly;
    this.setData({ mineOnly: next });
    if (this.data.finalPlan) {
      this.applyFinalState(
        this.data.finalPlan,
        this.data.workspace,
        this.data.member,
        this.data.offlineMode,
        this.data.cachedAt,
      );
    }
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  openSegmentLocation(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const seg = this.data.decoratedSegments[idx];
    if (!seg || !seg.hasCoords) return;
    const gcj = toGcj02Coords(
      [Number(seg.coordinates[0]), Number(seg.coordinates[1])],
      seg.coordSystem || "gcj02",
    );
    wx.openLocation({
      latitude: gcj[1],
      longitude: gcj[0],
      name: seg.title,
      address: seg.location || seg.title,
      scale: 15,
    });
  },

  // 任务操作
  onCreateTask() {
    const title = this.data.newTaskTitle.trim();
    if (!title || this.data.taskBusy) return;
    this.setData({ taskBusy: true });
    api
      .createTask(this.data.tripId, { title, category: "other" })
      .then(() => {
        this.setData({ taskBusy: false, newTaskTitle: "" });
        this.loadTasks();
      })
      .catch((err) => {
        this.setData({ taskBusy: false });
        wx.showToast({ title: (err && err.message) || "新增任务失败", icon: "none" });
      });
  },

  onCycleTaskStatus(e) {
    const { id, status } = e.currentTarget.dataset;
    const next = status === "todo" ? "in_progress" : status === "in_progress" ? "done" : "todo";
    api
      .updateTask(this.data.tripId, id, { status: next })
      .then(() => this.loadTasks())
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "更新失败", icon: "none" });
      });
  },

  onDeleteTask(e) {
    const id = e.currentTarget.dataset.id;
    api
      .deleteTask(this.data.tripId, id)
      .then(() => this.loadTasks())
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "删除失败", icon: "none" });
      });
  },

  // 费用与小票 OCR
  selectCostScope(e) {
    this.setData({ costScope: e.currentTarget.dataset.scope });
  },

  onScanReceipt() {
    if (this.data.ocrBusy) return;
    chooseAndEncodeImages(1)
      .then((imgs) => {
        if (!imgs.length) return;
        this.setData({ ocrBusy: true });
        return api
          .extractReceipt(this.data.tripId, {
            mimeType: imgs[0].mimeType,
            dataUrl: imgs[0].dataUrl,
            fileName: imgs[0].fileName,
          })
          .then((res) => {
            this.setData({
              ocrBusy: false,
              costTitle: res.title || "",
              costAmountYuan: String(((res.amountCents || 0) / 100).toFixed(2)),
            });
            wx.showToast({ title: "已识别小票，请核对后保存", icon: "success" });
          });
      })
      .catch((err) => {
        this.setData({ ocrBusy: false });
        if (err && err.message) {
          wx.showToast({ title: err.message, icon: "none" });
        }
      });
  },

  onCreateCost() {
    const title = this.data.costTitle.trim();
    const yuan = Number(this.data.costAmountYuan);
    if (!title || !Number.isFinite(yuan) || yuan < 0) {
      wx.showToast({ title: "请填写消费项目和金额", icon: "none" });
      return;
    }
    const members = (this.data.workspace && this.data.workspace.members) || [];
    const meId = (this.data.member && this.data.member.memberId) || (members[0] && members[0].id);
    const participantIds =
      this.data.costScope === "personal"
        ? meId ? [meId] : []
        : members.length ? members.map((m) => m.id) : meId ? [meId] : [];
    if (!participantIds.length) {
      wx.showToast({ title: "缺少分摊成员信息", icon: "none" });
      return;
    }

    this.setData({ costBusy: true });
    api
      .createCost(this.data.tripId, {
        title,
        amountCents: Math.round(yuan * 100),
        scope: this.data.costScope,
        participantIds,
        payerId: meId || undefined,
        status: "paid",
      })
      .then(() => {
        this.setData({ costBusy: false, costTitle: "", costAmountYuan: "" });
        wx.showToast({ title: "已记账", icon: "success" });
        this.loadCosts();
      })
      .catch((err) => {
        this.setData({ costBusy: false });
        wx.showToast({ title: (err && err.message) || "记账失败", icon: "none" });
      });
  },

  onToggleTransfer(e) {
    const { key, settled } = e.currentTarget.dataset;
    const nextSettled = !(settled === true || settled === "true");
    api
      .toggleSettlement(this.data.tripId, {
        transferKey: key,
        settled: nextSettled,
      })
      .then(() => this.loadCosts())
      .catch((err) => {
        wx.showToast({ title: (err && err.message) || "标记失败", icon: "none" });
      });
  },

  copyBroadcast() {
    if (!this.data.broadcastText) return;
    wx.setClipboardData({ data: this.data.broadcastText });
  },

  goLiveChanges() {
    const rainQuery = this.data.hasRainRisk ? "&prefill=rain" : "";
    wx.navigateTo({
      url: `/pages/trip-live/index?tripId=${encodeURIComponent(this.data.tripId)}${rainQuery}`,
    });
  },

  onShareAppMessage() {
    const title = (this.data.finalPlan && this.data.finalPlan.title) || "最终共享行程";
    return {
      title: `${title} · 点击查看完整路线与分工`,
      path: `/pages/trip-plan/index?tripId=${encodeURIComponent(this.data.tripId)}`,
    };
  },
});
