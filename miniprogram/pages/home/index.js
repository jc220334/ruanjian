const { DEMO_TRIP_ID } = require("../../config");
const api = require("../../services/api");
const { resolveAssetUrl } = require("../../utils/request");

const THEME_OPTIONS = [
  { key: "all", label: "全部" },
  { key: "coastal", label: "看海" },
  { key: "ancient", label: "古城" },
  { key: "food", label: "美食" },
  { key: "indoor", label: "避雨" },
];

const DAYS_OPTIONS = [
  { key: "all", label: "不限天数" },
  { key: "2", label: "2天" },
  { key: "3", label: "3天+" },
];

const BUDGET_OPTIONS = [
  { key: "all", label: "不限预算" },
  { key: "low", label: "¥800内" },
  { key: "mid", label: "¥800-1500" },
  { key: "high", label: "¥1500+" },
];

const ORIGIN_OPTIONS = ["all", "北京", "上海", "广州·深圳", "成都·重庆", "武汉·郑州"];

function decorateTrip(trip) {
  const stopCount = (trip.days || []).reduce(
    (sum, d) => sum + ((d.items && d.items.length) || 0),
    0,
  );
  const firstOrigin =
    trip.recommendedOrigins && trip.recommendedOrigins[0]
      ? `${trip.recommendedOrigins[0].city} · ${trip.recommendedOrigins[0].travelHint}`
      : "";
  return Object.assign({}, trip, {
    coverImage: resolveAssetUrl(trip.coverUrl),
    daysCount: (trip.days && trip.days.length) || 0,
    stopCount,
    originHint: firstOrigin,
    budgetLabel: trip.estimatedBudgetYuan ? `约 ¥${trip.estimatedBudgetYuan}/人` : "灵活预算",
  });
}

Page({
  data: {
    query: "",
    themeFilter: "all",
    daysFilter: "all",
    budgetFilter: "all",
    originFilter: "all",
    themeOptions: THEME_OPTIONS,
    daysOptions: DAYS_OPTIONS,
    budgetOptions: BUDGET_OPTIONS,
    originOptions: ORIGIN_OPTIONS,
    trips: [],
    featuredTrip: null,
    loading: true,
    error: "",
    demoTripId: DEMO_TRIP_ID,
    databaseMode: false,
  },

  onLoad() {
    this.loadTrips();
  },

  onShow() {
    if (!this.data.trips.length && !this.data.loading) {
      this.loadTrips();
    }
  },

  onPullDownRefresh() {
    this.loadTrips().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  loadTrips() {
    this.setData({ loading: true, error: "" });
    return api
      .listEditorialTrips({
        theme: this.data.themeFilter,
        days: this.data.daysFilter,
        budget: this.data.budgetFilter,
        origin: this.data.originFilter,
        q: this.data.query.trim(),
      })
      .then((res) => {
        const list = ((res && res.trips) || []).map(decorateTrip);
        this.setData({
          trips: list,
          featuredTrip: list[0] || null,
          demoTripId: (res && res.demoTripId) || DEMO_TRIP_ID,
          databaseMode: Boolean(res && res.databaseMode),
          loading: false,
        });
      })
      .catch((err) => {
        this.setData({
          loading: false,
          error: (err && err.message) || "加载灵感路线失败",
        });
      });
  },

  onQueryInput(e) {
    this.setData({ query: e.detail.value });
  },

  onSearchConfirm() {
    this.loadTrips();
  },

  onClearSearch() {
    this.setData({ query: "" });
    this.loadTrips();
  },

  onSelectTheme(e) {
    this.setData({ themeFilter: e.currentTarget.dataset.key });
    this.loadTrips();
  },

  onSelectDays(e) {
    this.setData({ daysFilter: e.currentTarget.dataset.key });
    this.loadTrips();
  },

  onSelectBudget(e) {
    this.setData({ budgetFilter: e.currentTarget.dataset.key });
    this.loadTrips();
  },

  onSelectOrigin(e) {
    this.setData({ originFilter: e.currentTarget.dataset.key });
    this.loadTrips();
  },

  onResetFilters() {
    this.setData({
      query: "",
      themeFilter: "all",
      daysFilter: "all",
      budgetFilter: "all",
      originFilter: "all",
    });
    this.loadTrips();
  },

  openEditorial(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({
      url: `/pages/editorial/index?id=${encodeURIComponent(id)}`,
    });
  },

  openDemoTrip() {
    wx.navigateTo({
      url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(this.data.demoTripId)}`,
    });
  },

  openCreateTab() {
    wx.switchTab({
      url: "/pages/trip-create/index",
    });
  },

  openSettings() {
    wx.navigateTo({
      url: "/pages/settings/index",
    });
  },

  onShareAppMessage() {
    return {
      title: "漫游志 · 和朋友高效策划一场周末短途旅行",
      path: "/pages/home/index",
    };
  },
});
