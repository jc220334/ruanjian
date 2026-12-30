const api = require("../../services/api");
const sessionStore = require("../../utils/session-store");
const {
  formatMoney,
  getDefaultWeekendRange,
  toBeijingIso,
} = require("../../utils/format");

const PRESET_PREFS = ["看海放松", "地道美食", "拍照出片", "古镇漫步", "室内避雨", "轻松不赶路"];
const PRESET_CONSTRAINTS = ["周日20点前到家", "不想爬太多山", "少换乘", "接受高铁不坐飞机"];

Page({
  data: {
    title: "",
    origin: "北京",
    destinationPreference: "",
    startDate: "",
    endDate: "",
    expectedMemberCount: 4,
    organizerName: "",
    budgetYuan: "800",
    selectedPrefs: [],
    selectedPrefsMap: {},
    customPref: "",
    selectedConstraints: [],
    selectedConstraintsMap: {},
    customConstraint: "",
    presetPrefs: PRESET_PREFS,
    presetConstraints: PRESET_CONSTRAINTS,
    mustTravelTogether: false,
    recommending: false,
    recommendError: "",
    recommendSummary: "",
    recommendations: [],
    busy: false,
    error: "",
  },

  onLoad(options) {
    const range = getDefaultWeekendRange();
    const dest = options && options.destination ? decodeURIComponent(options.destination) : "";
    this.setData({
      startDate: range.start,
      endDate: range.end,
      destinationPreference: dest,
      title: dest ? `一起周末去${dest}` : "",
    });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [field]: e.detail.value });
  },

  onStartDateChange(e) {
    this.setData({ startDate: e.detail.value });
  },

  onEndDateChange(e) {
    this.setData({ endDate: e.detail.value });
  },

  changeMemberCount(e) {
    const delta = Number(e.currentTarget.dataset.delta || 0);
    const next = Math.max(1, Math.min(20, this.data.expectedMemberCount + delta));
    this.setData({ expectedMemberCount: next });
  },

  togglePref(e) {
    const item = e.currentTarget.dataset.item;
    const list = this.data.selectedPrefs.slice();
    const map = Object.assign({}, this.data.selectedPrefsMap);
    const idx = list.indexOf(item);
    if (idx >= 0) {
      list.splice(idx, 1);
      delete map[item];
    } else {
      list.push(item);
      map[item] = true;
    }
    this.setData({ selectedPrefs: list, selectedPrefsMap: map });
  },

  toggleConstraint(e) {
    const item = e.currentTarget.dataset.item;
    const list = this.data.selectedConstraints.slice();
    const map = Object.assign({}, this.data.selectedConstraintsMap);
    const idx = list.indexOf(item);
    if (idx >= 0) {
      list.splice(idx, 1);
      delete map[item];
    } else {
      list.push(item);
      map[item] = true;
    }
    this.setData({ selectedConstraints: list, selectedConstraintsMap: map });
  },

  toggleMustTogether(e) {
    this.setData({ mustTravelTogether: Boolean(e.detail.value) });
  },

  buildPreferencesList() {
    const out = this.data.selectedPrefs.slice();
    if (this.data.customPref.trim()) {
      this.data.customPref
        .split(/[,，、;；]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => {
          if (out.indexOf(s) === -1) out.push(s);
        });
    }
    return out;
  },

  buildHardConstraintText() {
    const parts = this.data.selectedConstraints.slice();
    if (this.data.customConstraint.trim()) {
      parts.push(this.data.customConstraint.trim());
    }
    return parts.join("；");
  },

  onRecommendDestinations() {
    if (this.data.recommending) return;
    if (!this.data.origin.trim()) {
      this.setData({ recommendError: "请先填写出发城市" });
      return;
    }
    const startAt = toBeijingIso(this.data.startDate, "09:00");
    const endAt = toBeijingIso(this.data.endDate, "20:00");
    if (Date.parse(endAt) <= Date.parse(startAt)) {
      this.setData({ recommendError: "返程日期必须晚于或等于出发日期" });
      return;
    }
    const budgetNum = Number(this.data.budgetYuan);
    const prefs = this.buildPreferencesList();
    this.setData({
      recommending: true,
      recommendError: "",
      recommendSummary: "",
      recommendations: [],
    });

    api
      .recommendDestinations({
        origin: this.data.origin.trim(),
        startAt,
        endAt,
        expectedMemberCount: this.data.expectedMemberCount,
        ...(Number.isFinite(budgetNum) && budgetNum > 0
          ? { perPersonBudgetCents: Math.round(budgetNum * 100) }
          : {}),
        preferences: prefs.length ? prefs : ["轻松休闲"],
        ...(this.buildHardConstraintText()
          ? { hardConstraint: this.buildHardConstraintText() }
          : {}),
      })
      .then((res) => {
        const list = ((res && res.destinations) || []).map((d) =>
          Object.assign({}, d, {
            totalLabel: formatMoney(d.estimatedTotalPerPersonCents),
            transportLabel: formatMoney(d.estimatedTransportPerPersonCents),
          }),
        );
        this.setData({
          recommending: false,
          recommendSummary: (res && res.summary) || "",
          recommendations: list,
        });
      })
      .catch((err) => {
        this.setData({
          recommending: false,
          recommendError: (err && err.message) || "AI 推荐目的地失败",
        });
      });
  },

  selectRecommendedCity(e) {
    const city = e.currentTarget.dataset.city;
    if (!city) return;
    this.setData({
      destinationPreference: city,
      title: this.data.title.trim() || `一起周末去${city}`,
    });
    wx.showToast({ title: `已填入：${city}`, icon: "success" });
  },

  onSubmit() {
    if (this.data.busy) return;
    const origin = this.data.origin.trim();
    const organizerName = this.data.organizerName.trim();
    const dest = this.data.destinationPreference.trim();
    const title = this.data.title.trim() || (dest ? `一起周末去${dest}` : "周末共创旅行");

    if (!origin) {
      this.setData({ error: "请填写出发城市" });
      return;
    }
    if (!organizerName) {
      this.setData({ error: "请填写你的昵称（发起人）" });
      return;
    }
    const startAt = toBeijingIso(this.data.startDate, "09:00");
    const endAt = toBeijingIso(this.data.endDate, "20:00");
    if (Date.parse(endAt) <= Date.parse(startAt)) {
      this.setData({ error: "返回时间必须晚于出发时间" });
      return;
    }

    const budgetNum = Number(this.data.budgetYuan);
    const prefs = this.buildPreferencesList();
    const constraintText = this.buildHardConstraintText();

    this.setData({ busy: true, error: "" });
    api
      .createTrip({
        title,
        origin,
        ...(dest ? { destinationPreference: dest } : {}),
        expectedMemberCount: this.data.expectedMemberCount,
        startAt,
        endAt,
        organizer: {
          name: organizerName,
          ...(Number.isFinite(budgetNum) && budgetNum > 0
            ? { maxBudgetCents: Math.round(budgetNum * 100) }
            : {}),
        },
        sharedPreferences: prefs,
        initialConstraints: constraintText
          ? [
              {
                memberName: organizerName,
                content: constraintText,
                hardness: "hard",
              },
            ]
          : [],
        mustTravelTogether: this.data.mustTravelTogether,
      })
      .then((res) => {
        this.setData({ busy: false });
        if (res.shareToken) {
          sessionStore.saveInviteToken(res.tripId, res.shareToken);
        }
        if (res.recoveryCode) {
          sessionStore.saveRecoveryCode(res.tripId, res.recoveryCode);
          wx.showModal({
            title: "行程已创建！请保存恢复码",
            content: `你的 12 位发起人身份恢复码：\n${res.recoveryCode}\n\n更换手机或清理缓存后可用此码找回身份。`,
            confirmText: "复制并进入",
            cancelText: "直接进入",
            success: (modalRes) => {
              if (modalRes.confirm) {
                wx.setClipboardData({ data: res.recoveryCode });
              }
              wx.navigateTo({
                url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(res.tripId)}`,
              });
            },
          });
          return;
        }
        wx.navigateTo({
          url: `/pages/trip-collaborate/index?tripId=${encodeURIComponent(res.tripId)}`,
        });
      })
      .catch((err) => {
        this.setData({
          busy: false,
          error: (err && err.message) || "创建行程失败",
        });
      });
  },
});
