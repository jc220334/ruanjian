const { LONG_TIMEOUT_MS } = require("../config");
const { apiRequest } = require("../utils/request");

function encode(v) {
  return encodeURIComponent(String(v || ""));
}

function buildQuery(params) {
  const parts = [];
  Object.keys(params || {}).forEach((k) => {
    const v = params[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      parts.push(`${encode(k)}=${encode(v)}`);
    }
  });
  return parts.length ? `?${parts.join("&")}` : "";
}

module.exports = {
  // 健康检查与微信登录桥接
  checkHealth() {
    return apiRequest({ path: "/api/health" });
  },
  getWechatAuthStatus() {
    return apiRequest({ path: "/api/wechat/session" });
  },
  exchangeWechatLoginCode(code) {
    return apiRequest({
      path: "/api/wechat/session",
      method: "POST",
      data: { code },
      includeAllSessions: true,
    });
  },

  // 灵感首页与空间游记
  listEditorialTrips(filters) {
    return apiRequest({
      path: `/api/editorial/trips${buildQuery(filters)}`,
    });
  },
  getEditorialTrip(id) {
    return apiRequest({
      path: `/api/editorial/trips/${encode(id)}`,
    });
  },
  adjustCanvasAi(payload) {
    return apiRequest({
      path: "/api/canvas/stream?format=json",
      method: "POST",
      data: Object.assign({}, payload, { responseMode: "json" }),
      timeout: LONG_TIMEOUT_MS.canvasAi,
    });
  },
  createTripFromCanvas(payload) {
    return apiRequest({
      path: "/api/trips/from-canvas",
      method: "POST",
      data: payload,
    });
  },
  fetchDayRoutes(payload) {
    return apiRequest({
      path: "/api/maps/day-routes",
      method: "POST",
      tripId: payload.tripId || "",
      data: payload,
    });
  },
  fetchWeather(params) {
    return apiRequest({
      path: `/api/weather${buildQuery(params)}`,
      tripId: params.tripId || "",
    });
  },
  geocodeAddress(params) {
    return apiRequest({
      path: `/api/maps/geocode${buildQuery(params)}`,
      tripId: params.tripId || "",
    });
  },

  // 旅行与身份会话
  listMyTrips() {
    return apiRequest({
      path: "/api/trips",
      includeAllSessions: true,
    });
  },
  createTrip(payload) {
    return apiRequest({
      path: "/api/trips",
      method: "POST",
      data: payload,
    });
  },
  recommendDestinations(payload) {
    return apiRequest({
      path: "/api/destination-recommendations",
      method: "POST",
      data: payload,
      timeout: LONG_TIMEOUT_MS.recommend,
    });
  },
  getInvitePreview(tripId, shareToken) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/invitations/${encode(shareToken)}`,
    });
  },
  joinTrip(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/members`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  recoverSession(tripId, recoveryCode) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/session/recover`,
      method: "POST",
      tripId,
      data: { recoveryCode },
    });
  },
  rotateRecoveryCode(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/session/recovery-code`,
      method: "POST",
      tripId,
    });
  },
  getSession(tripId) {
    return apiRequest({
      path: `/api/session${buildQuery({ tripId })}`,
      tripId,
    });
  },
  signOut(tripId) {
    return apiRequest({
      path: `/api/session${buildQuery(tripId ? { tripId } : {})}`,
      method: "DELETE",
      tripId: tripId || "",
    });
  },
  getInvitation(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/invitation`,
      tripId,
    });
  },
  rotateInvitation(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/invitation`,
      method: "POST",
      tripId,
    });
  },

  // 协作共识板与材料提取
  getWorkspace(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/workspace`,
      tripId,
    });
  },
  getLiveSnapshot(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/events?mode=snapshot`,
      tripId,
    });
  },
  updateSignal(tripId, signalId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/signals/${encode(signalId)}`,
      method: "PATCH",
      tripId,
      data: payload,
    });
  },
  confirmConflict(tripId, conflictId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/conflicts/${encode(conflictId)}/confirm`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  extractMaterials(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/extract`,
      method: "POST",
      tripId,
      data: payload,
      timeout: LONG_TIMEOUT_MS.extract,
    });
  },
  applyMaterials(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/materials/apply`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  createQuickDecision(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/governance/decisions`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  respondQuickDecision(tripId, decisionId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/governance/decisions/${encode(decisionId)}/respond`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  updateLodging(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/lodging`,
      method: "PUT",
      tripId,
      data: payload,
    });
  },

  // 候选方案、投票、定稿发布
  getPlans(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/plans`,
      tripId,
    });
  },
  generateAiPlans(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/ai/plans/generate`,
      method: "POST",
      tripId,
      data: payload || {},
      timeout: LONG_TIMEOUT_MS.plans,
    });
  },
  votePlan(tripId, planId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/plans/${encode(planId)}/vote`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  revokePlanVote(tripId, planId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/plans/${encode(planId)}/vote`,
      method: "DELETE",
      tripId,
    });
  },
  finalizePlan(tripId, planId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/plans/${encode(planId)}/finalize`,
      method: "POST",
      tripId,
      data: payload,
      timeout: LONG_TIMEOUT_MS.plans,
    });
  },
  selectPlan(tripId, planId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/plans/${encode(planId)}/select`,
      method: "POST",
      tripId,
      data: payload,
    });
  },

  // 已发布行程与版本
  getFinalPlan(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/final`,
      tripId,
    });
  },
  getVersions(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/versions`,
      tripId,
    });
  },

  // 任务看板
  listTasks(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/tasks`,
      tripId,
    });
  },
  createTask(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/tasks`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  updateTask(tripId, taskId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/tasks/${encode(taskId)}`,
      method: "PATCH",
      tripId,
      data: payload,
    });
  },
  deleteTask(tripId, taskId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/tasks/${encode(taskId)}`,
      method: "DELETE",
      tripId,
    });
  },

  // 费用账本与小票 OCR
  getCosts(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/costs`,
      tripId,
    });
  },
  createCost(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/costs`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  deleteCost(tripId, costId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/costs/${encode(costId)}`,
      method: "DELETE",
      tripId,
    });
  },
  extractReceipt(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/costs/extract-receipt`,
      method: "POST",
      tripId,
      data: payload,
      timeout: LONG_TIMEOUT_MS.extract,
    });
  },
  toggleSettlement(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/costs/settlements`,
      method: "POST",
      tripId,
      data: payload,
    });
  },

  // 行中变更与通知
  listChanges(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/changes`,
      tripId,
    });
  },
  createChange(tripId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/changes`,
      method: "POST",
      tripId,
      data: payload,
      timeout: LONG_TIMEOUT_MS.changes,
    });
  },
  confirmChange(tripId, changeId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/changes/${encode(changeId)}/confirm`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  publishChange(tripId, changeId, payload) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/changes/${encode(changeId)}/publish`,
      method: "POST",
      tripId,
      data: payload,
    });
  },
  listNotifications(tripId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/notifications`,
      tripId,
    });
  },
  markNotificationRead(tripId, notificationId) {
    return apiRequest({
      path: `/api/trips/${encode(tripId)}/notifications/${encode(notificationId)}/read`,
      method: "POST",
      tripId,
    });
  },
};
