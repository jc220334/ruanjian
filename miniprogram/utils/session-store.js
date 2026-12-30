const { DEFAULT_API_BASE_URL, ACCENT_PALETTES } = require("../config");

const STORAGE_KEYS = {
  API_BASE_URL: "wj:apiBaseUrl",
  ACCENT_KEY: "wj:accentKey",
  DEMO_MEMBER_ID: "wj:demoMemberId",
  SESSIONS_MAP: "wj:tripSessions",
  RECOVERY_PREFIX: "wj:recovery:",
  INVITE_PREFIX: "wj:invite:",
  DRAFT_PREFIX: "wj:canvasDraft:",
  FINAL_CACHE_PREFIX: "wj:finalCache:",
};

const MAX_SESSIONS = 20;

let memoryStorage = {};
let activeAdapter = null;

function defaultAdapter() {
  if (activeAdapter) return activeAdapter;
  if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
    return {
      get: (key) => wx.getStorageSync(key),
      set: (key, val) => wx.setStorageSync(key, val),
      remove: (key) => wx.removeStorageSync(key),
      keys: () => {
        try {
          return wx.getStorageInfoSync().keys || [];
        } catch {
          return [];
        }
      },
    };
  }
  return {
    get: (key) => memoryStorage[key],
    set: (key, val) => {
      memoryStorage[key] = val;
    },
    remove: (key) => {
      delete memoryStorage[key];
    },
    keys: () => Object.keys(memoryStorage),
  };
}

function setStorageAdapter(adapter) {
  activeAdapter = adapter || null;
  memoryStorage = {};
}

function readJson(key, fallback) {
  try {
    const raw = defaultAdapter().get(key);
    if (raw === undefined || raw === null || raw === "") return fallback;
    if (typeof raw === "string") return JSON.parse(raw);
    return raw;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    defaultAdapter().set(key, JSON.stringify(value));
  } catch {
    // ignore quota error
  }
}

function removeKey(key) {
  try {
    defaultAdapter().remove(key);
  } catch {
    // ignore
  }
}

function getApiBaseUrl() {
  const custom = defaultAdapter().get(STORAGE_KEYS.API_BASE_URL);
  const raw =
    typeof custom === "string" && custom.trim()
      ? custom.trim()
      : DEFAULT_API_BASE_URL;
  return raw.replace(/\/+$/, "");
}

function setApiBaseUrl(url) {
  const cleaned = String(url || "").trim().replace(/\/+$/, "");
  if (!cleaned) {
    removeKey(STORAGE_KEYS.API_BASE_URL);
    return DEFAULT_API_BASE_URL;
  }
  defaultAdapter().set(STORAGE_KEYS.API_BASE_URL, cleaned);
  return cleaned;
}

function getAccentKey() {
  const key = defaultAdapter().get(STORAGE_KEYS.ACCENT_KEY);
  return ACCENT_PALETTES[key] ? key : "cobalt";
}

function setAccentKey(key) {
  const safe = ACCENT_PALETTES[key] ? key : "cobalt";
  defaultAdapter().set(STORAGE_KEYS.ACCENT_KEY, safe);
  return safe;
}

function getDemoMemberId() {
  const val = defaultAdapter().get(STORAGE_KEYS.DEMO_MEMBER_ID);
  return typeof val === "string" && val.trim() ? val.trim() : "member-a";
}

function setDemoMemberId(memberId) {
  defaultAdapter().set(STORAGE_KEYS.DEMO_MEMBER_ID, memberId || "member-a");
}

function getAllTripSessions() {
  const map = readJson(STORAGE_KEYS.SESSIONS_MAP, {});
  return map && typeof map === "object" ? map : {};
}

function getTripSession(tripId) {
  if (!tripId) return null;
  const map = getAllTripSessions();
  return map[tripId] || null;
}

function saveTripSession(tripId, entry) {
  if (!tripId || !entry || !entry.token) return;
  const map = getAllTripSessions();
  map[tripId] = {
    token: entry.token,
    expiresAt: entry.expiresAt || null,
    memberId: entry.memberId || null,
    memberName: entry.memberName || null,
    role: entry.role || null,
    updatedAt: Date.now(),
  };
  const keys = Object.keys(map);
  if (keys.length > MAX_SESSIONS) {
    keys
      .sort((a, b) => (map[a].updatedAt || 0) - (map[b].updatedAt || 0))
      .slice(0, keys.length - MAX_SESSIONS)
      .forEach((k) => {
        delete map[k];
      });
  }
  writeJson(STORAGE_KEYS.SESSIONS_MAP, map);
}

function removeTripSession(tripId) {
  if (!tripId) return;
  const map = getAllTripSessions();
  if (map[tripId]) {
    delete map[tripId];
    writeJson(STORAGE_KEYS.SESSIONS_MAP, map);
  }
}

function buildTripSessionsHeader() {
  const map = getAllTripSessions();
  const pairs = [];
  Object.keys(map).forEach((tripId) => {
    const entry = map[tripId];
    if (entry && entry.token) {
      pairs.push(`${tripId}:${entry.token}`);
    }
  });
  return pairs.slice(-MAX_SESSIONS).join(",");
}

function saveRecoveryCode(tripId, code) {
  if (!tripId || !code) return;
  defaultAdapter().set(`${STORAGE_KEYS.RECOVERY_PREFIX}${tripId}`, String(code));
}

function getRecoveryCode(tripId) {
  if (!tripId) return "";
  const val = defaultAdapter().get(`${STORAGE_KEYS.RECOVERY_PREFIX}${tripId}`);
  return typeof val === "string" ? val : "";
}

function saveInviteToken(tripId, token) {
  if (!tripId || !token) return;
  defaultAdapter().set(`${STORAGE_KEYS.INVITE_PREFIX}${tripId}`, String(token));
}

function getInviteToken(tripId) {
  if (!tripId) return "";
  const val = defaultAdapter().get(`${STORAGE_KEYS.INVITE_PREFIX}${tripId}`);
  return typeof val === "string" ? val : "";
}

function saveCanvasDraft(trip) {
  if (!trip || !trip.id) return;
  writeJson(`${STORAGE_KEYS.DRAFT_PREFIX}${trip.id}`, {
    savedAt: new Date().toISOString(),
    trip,
  });
}

function loadCanvasDraft(tripId) {
  if (!tripId) return null;
  const data = readJson(`${STORAGE_KEYS.DRAFT_PREFIX}${tripId}`, null);
  return data && data.trip ? data.trip : null;
}

function listCanvasDrafts() {
  const keys = defaultAdapter().keys();
  const list = [];
  keys.forEach((k) => {
    if (typeof k === "string" && k.indexOf(STORAGE_KEYS.DRAFT_PREFIX) === 0) {
      const data = readJson(k, null);
      if (data && data.trip) {
        list.push({
          id: data.trip.id,
          title: data.trip.title,
          destinationName:
            (data.trip.destination && data.trip.destination.name) || "",
          savedAt: data.savedAt,
          daysCount: Array.isArray(data.trip.days) ? data.trip.days.length : 0,
        });
      }
    }
  });
  return list.sort((a, b) =>
    String(b.savedAt || "").localeCompare(String(a.savedAt || "")),
  );
}

function saveFinalPlanCache(tripId, payload) {
  if (!tripId || !payload) return;
  writeJson(`${STORAGE_KEYS.FINAL_CACHE_PREFIX}${tripId}`, {
    cachedAt: new Date().toISOString(),
    ...payload,
  });
}

function loadFinalPlanCache(tripId) {
  if (!tripId) return null;
  return readJson(`${STORAGE_KEYS.FINAL_CACHE_PREFIX}${tripId}`, null);
}

function clearAllSessionsAndCaches() {
  const keys = defaultAdapter().keys().slice();
  keys.forEach((k) => {
    if (
      typeof k === "string" &&
      k.indexOf("wj:") === 0 &&
      k !== STORAGE_KEYS.API_BASE_URL &&
      k !== STORAGE_KEYS.ACCENT_KEY
    ) {
      removeKey(k);
    }
  });
}

module.exports = {
  STORAGE_KEYS,
  setStorageAdapter,
  getApiBaseUrl,
  setApiBaseUrl,
  getAccentKey,
  setAccentKey,
  getDemoMemberId,
  setDemoMemberId,
  getAllTripSessions,
  getTripSession,
  saveTripSession,
  removeTripSession,
  buildTripSessionsHeader,
  saveRecoveryCode,
  getRecoveryCode,
  saveInviteToken,
  getInviteToken,
  saveCanvasDraft,
  loadCanvasDraft,
  listCanvasDrafts,
  saveFinalPlanCache,
  loadFinalPlanCache,
  clearAllSessionsAndCaches,
};
