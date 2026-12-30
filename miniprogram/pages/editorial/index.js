const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const { resolveAssetUrl } = require("../../utils/request");
const {
  buildWechatMapData,
  detectDayDetour,
  recalculateDayTransits,
  toGcj02Coords,
} = require("../../utils/geo");
const { CATEGORY_LABELS, TRANSIT_MODE_LABELS } = require("../../utils/format");

const QUICK_INTENTS = [
  { key: "slower", label: "放慢节奏", prompt: "帮我放慢今天节奏，增加咖啡歇脚" },
  { key: "indoor_rain", label: "雨天室内", prompt: "遇到下雨，换成室内展馆和书店" },
  { key: "budget", label: "省钱轻装", prompt: "降低今天的人均预算，优先免费景点" },
  { key: "food", label: "加口碑美食", prompt: "帮我在顺路位置加一家本地口碑美食" },
  { key: "photo", label: "日落机位", prompt: "追加一个日落蓝调拍照机位" },
];

Page({
  data: {
    tripId: "",
    trip: null,
    activeDayIndex: 1,
    activeDay: null,
    decoratedItems: [],
    mapExpanded: true,
    mapLatitude: 36.066,
    mapLongitude: 120.33,
    mapMarkers: [],
    mapPolyline: [],
    mapIncludePoints: [],
    weatherText: "",
    detourInfo: null,
    quickIntents: QUICK_INTENTS,
    aiPrompt: "",
    aiBusy: false,
    aiSummary: "",
    undoStack: [],
    selectedSpot: null,
    collabBusy: false,
    loading: true,
    error: "",
  },

  onLoad(options) {
    const id = options && options.id ? decodeURIComponent(options.id) : "";
    this.setData({ tripId: id });
    this.loadTrip(id);
  },

  loadTrip(id) {
    if (!id) {
      this.setData({ loading: false, error: "缺少路线 ID" });
      return;
    }
    this.setData({ loading: true, error: "" });
    const cached = sessionStore.loadCanvasDraft(id);
    if (cached) {
      this.applyTrip(cached, this.data.activeDayIndex, false);
      this.setData({ loading: false });
      this.fetchWeather(cached);
      this.fetchRoutesForCurrentDay(cached, this.data.activeDayIndex);
      return;
    }

    api
      .getEditorialTrip(id)
      .then((res) => {
        const trip = res && res.trip;
        if (!trip) throw new Error("找不到该路线");
        this.applyTrip(trip, 1, false);
        this.setData({ loading: false });
        this.fetchWeather(trip);
        this.fetchRoutesForCurrentDay(trip, 1);
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: (err && err.message) || "加载路线失败",
        });
      });
  },

  applyTrip(trip, dayIndex, saveDraft, routeLegs) {
    const days = trip.days || [];
    const targetDay =
      days.find((d) => d.dayIndex === dayIndex) || days[0] || { dayIndex: 1, items: [] };
    const items = targetDay.items || [];
    const accent = (trip.destination && trip.destination.themeAccent) || "#2563eb";
    const mapData = buildWechatMapData(items, routeLegs || [], accent);
    const detour = detectDayDetour(items);

    const decorated = items.map((item, idx) =>
      Object.assign({}, item, {
        indexLabel: idx + 1,
        coverImage: resolveAssetUrl(item.coverUrl),
        categoryLabel: CATEGORY_LABELS[item.category] || "地点",
        transitLabel: item.transitToNext
          ? `${TRANSIT_MODE_LABELS[item.transitToNext.mode] || "交通"} · 约${item.transitToNext.durationMin}分钟${item.transitToNext.distanceKm ? ` (${item.transitToNext.distanceKm}km)` : ""}`
          : "",
      }),
    );

    if (saveDraft) {
      sessionStore.saveCanvasDraft(trip);
    }

    this.setData({
      trip,
      activeDayIndex: targetDay.dayIndex,
      activeDay: targetDay,
      decoratedItems: decorated,
      mapLatitude: mapData.latitude,
      mapLongitude: mapData.longitude,
      mapMarkers: mapData.markers,
      mapPolyline: mapData.polyline,
      mapIncludePoints: mapData.includePoints,
      detourInfo: detour.isDetour ? detour : null,
    });
  },

  fetchWeather(trip) {
    if (!trip || !trip.destination) return;
    api
      .fetchWeather({
        tripId: trip.sourceTripId && !trip.isDemo ? trip.sourceTripId : "public-editorial",
        location: trip.destination.name,
        startDate: (trip.dateRange && trip.dateRange.start) || "",
        endDate: (trip.dateRange && trip.dateRange.end) || "",
      })
      .then((w) => {
        if (!w) return;
        const nowText =
          w.now && (w.now.text || w.now.temperatureC !== undefined)
            ? `${w.now.text || ""} ${w.now.temperatureC !== undefined ? w.now.temperatureC + "℃" : ""}`.trim()
            : "";
        const day0 = w.forecasts && w.forecasts[0];
        const fcText = day0
          ? `${day0.dayText || ""} ${day0.lowC}~${day0.highC}℃`
          : "";
        this.setData({
          weatherText: [nowText, fcText].filter(Boolean).join(" · "),
        });
      })
      .catch(() => {
        // 静默忽略天气失败
      });
  },

  fetchRoutesForCurrentDay(trip, dayIndex) {
    const day = (trip.days || []).find((d) => d.dayIndex === dayIndex);
    if (!day || !day.items || day.items.length < 2) return;
    const legs = [];
    for (let i = 0; i < day.items.length - 1; i += 1) {
      const from = day.items[i];
      const to = day.items[i + 1];
      legs.push({
        id: `${from.id}->${to.id}`,
        mode: "auto",
        from: {
          name: from.name,
          lng: from.coordinates[0],
          lat: from.coordinates[1],
          coordSystem: from.coordSystem,
        },
        to: {
          name: to.name,
          lng: to.coordinates[0],
          lat: to.coordinates[1],
          coordSystem: to.coordSystem,
        },
      });
    }
    api
      .fetchDayRoutes({
        city: trip.destination && trip.destination.name,
        legs,
      })
      .then((res) => {
        const resolved = (res && res.legs) || [];
        if (resolved.length) {
          this.applyTrip(this.data.trip, dayIndex, false, resolved);
        }
      })
      .catch(() => {
        // 降级为虚线估算折线
      });
  },

  onSwitchDay(e) {
    const dayIndex = Number(e.currentTarget.dataset.day);
    if (!this.data.trip || dayIndex === this.data.activeDayIndex) return;
    this.applyTrip(this.data.trip, dayIndex, false);
    this.fetchRoutesForCurrentDay(this.data.trip, dayIndex);
  },

  toggleMap() {
    this.setData({ mapExpanded: !this.data.mapExpanded });
  },

  onMarkerTap(e) {
    const markerId = Number(e.detail && e.detail.markerId);
    const item = this.data.decoratedItems[markerId - 1];
    if (item) {
      this.setData({ selectedSpot: item });
    }
  },

  openSpotDetail(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item = this.data.decoratedItems[idx];
    if (item) {
      this.setData({ selectedSpot: item });
    }
  },

  noop() {},

  closeSpotDetail() {
    this.setData({ selectedSpot: null });
  },

  navigateToSpot(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const item =
      Number.isFinite(idx) && this.data.decoratedItems[idx]
        ? this.data.decoratedItems[idx]
        : this.data.selectedSpot;
    if (!item || !item.coordinates) return;
    const gcj = toGcj02Coords(item.coordinates, item.coordSystem);
    wx.openLocation({
      latitude: Number(gcj[1]),
      longitude: Number(gcj[0]),
      name: item.name,
      address: item.address || item.name,
      scale: 15,
    });
  },

  pushUndo(label, prevTrip) {
    const stack = this.data.undoStack.slice(-5);
    stack.push({ label, snapshot: JSON.parse(JSON.stringify(prevTrip)) });
    this.setData({ undoStack: stack });
  },

  onUndo() {
    const stack = this.data.undoStack.slice();
    const last = stack.pop();
    if (!last) return;
    this.setData({ undoStack: stack, aiSummary: `已撤销：${last.label}` });
    this.applyTrip(last.snapshot, this.data.activeDayIndex, true);
    this.fetchRoutesForCurrentDay(last.snapshot, this.data.activeDayIndex);
  },

  moveItem(e) {
    const { idx, dir } = e.currentTarget.dataset;
    const i = Number(idx);
    const j = i + Number(dir);
    const trip = this.data.trip;
    const day = this.data.activeDay;
    if (!trip || !day || j < 0 || j >= day.items.length) return;

    this.pushUndo("调整站点顺序", trip);
    const nextTrip = JSON.parse(JSON.stringify(trip));
    const targetDay = nextTrip.days.find((d) => d.dayIndex === day.dayIndex);
    const tmp = targetDay.items[i];
    targetDay.items[i] = targetDay.items[j];
    targetDay.items[j] = tmp;
    targetDay.items = recalculateDayTransits(targetDay.items);
    this.applyTrip(nextTrip, day.dayIndex, true);
    this.fetchRoutesForCurrentDay(nextTrip, day.dayIndex);
  },

  deleteItem(e) {
    const i = Number(e.currentTarget.dataset.idx);
    const trip = this.data.trip;
    const day = this.data.activeDay;
    if (!trip || !day || day.items.length <= 1) {
      wx.showToast({ title: "每天至少保留 1 个站点", icon: "none" });
      return;
    }
    this.pushUndo(`删除「${day.items[i].name}」`, trip);
    const nextTrip = JSON.parse(JSON.stringify(trip));
    const targetDay = nextTrip.days.find((d) => d.dayIndex === day.dayIndex);
    targetDay.items.splice(i, 1);
    targetDay.items = recalculateDayTransits(targetDay.items);
    this.applyTrip(nextTrip, day.dayIndex, true);
    this.fetchRoutesForCurrentDay(nextTrip, day.dayIndex);
  },

  applyDetourOptimize() {
    if (!this.data.detourInfo || !this.data.trip) return;
    this.pushUndo("一键顺路优化", this.data.trip);
    const nextTrip = JSON.parse(JSON.stringify(this.data.trip));
    const targetDay = nextTrip.days.find(
      (d) => d.dayIndex === this.data.activeDayIndex,
    );
    targetDay.items = this.data.detourInfo.optimizedItems;
    this.applyTrip(nextTrip, this.data.activeDayIndex, true);
    this.fetchRoutesForCurrentDay(nextTrip, this.data.activeDayIndex);
    wx.showToast({
      title: `已减少约 ${this.data.detourInfo.savedKm}km 绕路`,
      icon: "success",
    });
  },

  onAiPromptInput(e) {
    this.setData({ aiPrompt: e.detail.value });
  },

  onQuickIntent(e) {
    const { key, prompt } = e.currentTarget.dataset;
    this.runAiAdjust(prompt, key);
  },

  onSubmitAiPrompt() {
    const prompt = this.data.aiPrompt.trim();
    if (!prompt) {
      wx.showToast({ title: "请输入想怎么调整路线", icon: "none" });
      return;
    }
    this.runAiAdjust(prompt, undefined);
  },

  runAiAdjust(prompt, quickIntent) {
    if (this.data.aiBusy || !this.data.trip) return;
    this.setData({ aiBusy: true, aiSummary: "" });
    const prevTrip = this.data.trip;

    api
      .adjustCanvasAi({
        trip: {
          id: prevTrip.id,
          title: prevTrip.title,
          destination: prevTrip.destination,
          days: prevTrip.days,
        },
        prompt,
        quickIntent,
        targetDayIndex: this.data.activeDayIndex,
      })
      .then((res) => {
        this.pushUndo(prompt.slice(0, 12), prevTrip);
        const nextTrip = JSON.parse(JSON.stringify(prevTrip));
        const targetDay = nextTrip.days.find(
          (d) => d.dayIndex === (res.targetDayIndex || this.data.activeDayIndex),
        );
        if (targetDay) {
          if (res.mode === "replace") {
            targetDay.items = res.items || targetDay.items;
            if (res.daySummary) targetDay.summary = res.daySummary;
          } else {
            targetDay.items = recalculateDayTransits(
              (targetDay.items || []).concat(res.items || []),
            );
          }
        }
        this.setData({
          aiBusy: false,
          aiPrompt: "",
          aiSummary: res.summary || "已完成 AI 路线微调",
        });
        this.applyTrip(nextTrip, targetDay ? targetDay.dayIndex : this.data.activeDayIndex, true);
        this.fetchRoutesForCurrentDay(nextTrip, targetDay ? targetDay.dayIndex : this.data.activeDayIndex);
      })
      .catch((err) => {
        this.setData({ aiBusy: false });
        wx.showToast({
          title: (err && err.message) || "AI 调整失败",
          icon: "none",
        });
      });
  },

  onConvertToCollab() {
    if (this.data.collabBusy || !this.data.trip) return;
    const trip = this.data.trip;
    this.setData({ collabBusy: true });
    const fallbackStart = (trip.dateRange && trip.dateRange.start) || "2026-12-05";
    const fallbackEnd = (trip.dateRange && trip.dateRange.end) || fallbackStart;

    const daysPayload = (trip.days || []).map((d, idx) => {
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(d.date)
        ? d.date
        : idx === 0
          ? fallbackStart
          : fallbackEnd;
      return {
        dayIndex: d.dayIndex,
        date: dateStr,
        summary: d.summary || "",
        items: (d.items || []).map((it) => ({
          id: it.id,
          name: it.name,
          category: it.category || "sight",
          startTime: it.startTime,
          durationMin: it.durationMin || 75,
          address: it.address,
          estimatedCostYuan: it.estimatedCostYuan,
          tags: it.tags || [],
        })),
      };
    });

    api
      .createTripFromCanvas({
        title: trip.title,
        origin: "北京",
        destination: (trip.destination && trip.destination.name) || "青岛",
        startDate: fallbackStart,
        endDate: fallbackEnd,
        organizerName: "行程发起人",
        expectedMemberCount: 4,
        estimatedBudgetYuan: trip.estimatedBudgetYuan,
        days: daysPayload,
      })
      .then((res) => {
        this.setData({ collabBusy: false });
        if (res.shareToken) {
          sessionStore.saveInviteToken(res.tripId, res.shareToken);
        }
        if (res.recoveryCode) {
          sessionStore.saveRecoveryCode(res.tripId, res.recoveryCode);
        }
        wx.navigateTo({
          url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(res.tripId)}`,
        });
      })
      .catch((err) => {
        this.setData({ collabBusy: false });
        wx.showToast({
          title: (err && err.message) || "转多人共创失败",
          icon: "none",
        });
      });
  },

  onShareAppMessage() {
    const trip = this.data.trip;
    return {
      title: trip ? `${trip.title} · ${trip.destination.name}路线` : "漫游志路线",
      path: `/pages/editorial/index?id=${encodeURIComponent(this.data.tripId)}`,
    };
  },
});
