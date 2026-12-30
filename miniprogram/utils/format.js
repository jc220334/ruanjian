function pad2(n) {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * 兼容 iOS 微信 JSCore 的 ISO / 日期字符串解析（统一按 Asia/Shanghai UTC+8 输出）。
 */
function parseIsoSafe(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  const s = String(raw).trim();
  if (!s) return null;
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s)
    ? s.replace(" ", "T")
    : s;
  const ts = Date.parse(normalized);
  if (!Number.isNaN(ts)) return new Date(ts);
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (parts) {
    return new Date(`${parts[1]}-${parts[2]}-${parts[3]}T00:00:00+08:00`);
  }
  return null;
}

function toBeijingParts(raw) {
  const d = parseIsoSafe(raw);
  if (!d) return null;
  const bj = new Date(d.getTime() + 8 * 3600 * 1000);
  return {
    year: bj.getUTCFullYear(),
    month: bj.getUTCMonth() + 1,
    day: bj.getUTCDate(),
    hour: bj.getUTCHours(),
    minute: bj.getUTCMinutes(),
  };
}

function formatMoney(cents) {
  const value = Number(cents || 0) / 100;
  if (!Number.isFinite(value)) return "¥0";
  const fixed = value.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
  return `¥${fixed}`;
}

function formatDateTime(iso) {
  const p = toBeijingParts(iso);
  if (!p) return "";
  return `${p.month}月${p.day}日 ${pad2(p.hour)}:${pad2(p.minute)}`;
}

function formatDateShort(iso) {
  const p = toBeijingParts(iso);
  if (!p) return "";
  return `${p.month}月${p.day}日`;
}

function getDefaultWeekendRange(nowInput) {
  const now = nowInput ? parseIsoSafe(nowInput) || new Date() : new Date();
  const bj = new Date(now.getTime() + 8 * 3600 * 1000);
  const dow = bj.getUTCDay(); // 0 Sun ... 6 Sat
  let daysToSat = (6 - dow + 7) % 7;
  if (daysToSat === 0 && bj.getUTCHours() >= 16) {
    daysToSat = 7;
  }
  const sat = new Date(bj.getTime() + daysToSat * 86400 * 1000);
  const sun = new Date(sat.getTime() + 86400 * 1000);
  return {
    start: `${sat.getUTCFullYear()}-${pad2(sat.getUTCMonth() + 1)}-${pad2(sat.getUTCDate())}`,
    end: `${sun.getUTCFullYear()}-${pad2(sun.getUTCMonth() + 1)}-${pad2(sun.getUTCDate())}`,
  };
}

function toBeijingIso(dateStr, timeStr) {
  const cleanDate = String(dateStr || "").trim();
  const cleanTime = String(timeStr || "09:00").trim();
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(cleanTime);
  const hh = timeMatch ? pad2(Number(timeMatch[1])) : "09";
  const mm = timeMatch ? pad2(Number(timeMatch[2])) : "00";
  return `${cleanDate}T${hh}:${mm}:00+08:00`;
}

/** 纯 JS UUID v4（不依赖微信环境缺少的 crypto.randomUUID） */
function createClientId() {
  const hex = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      out += "-";
    } else if (i === 14) {
      out += "4";
    } else {
      const r = Math.floor(Math.random() * 16);
      out += i === 19 ? hex[(r & 0x3) | 0x8] : hex[r];
    }
  }
  return out;
}

function parseBudgetCents(text) {
  const s = String(text || "");
  const patterns = [
    /[¥￥]\s*(\d+(?:\.\d+)?)\s*(万|[kK千])?/,
    /(\d+(?:\.\d+)?)\s*(?:(万|[kK千])\s*(?:元|块|rmb|RMB)?|(元|块|rmb|RMB))/,
    /(?:预算|人均|花费|不超过|以内|上限|最多|控制在)[^0-9¥￥]{0,6}(\d+(?:\.\d+)?)\s*(万|[kK千])?/,
  ];
  for (let i = 0; i < patterns.length; i += 1) {
    const match = patterns[i].exec(s);
    if (!match) continue;
    let val = Number(match[1]);
    if (!Number.isFinite(val) || val <= 0) continue;
    if (match[2] === "万") val *= 10000;
    else if (match[2]) val *= 1000;
    return Math.round(val * 100);
  }
  return undefined;
}

const TRIP_STATUS_LABELS = {
  draft: "草稿",
  collecting: "收集中",
  planning: "规划中",
  confirmed: "已发布",
  traveling: "出行中",
  completed: "已完成",
};

const SIGNAL_KIND_LABELS = {
  hard_constraint: "硬约束",
  preference: "偏好",
  budget: "预算",
  availability: "时间",
  inspiration: "灵感",
  commitment: "承诺",
  question: "待确认",
};

const SIGNAL_STATUS_LABELS = {
  pending: "待确认",
  confirmed: "已确认",
  rejected: "已否定",
};

const PLAN_TYPE_LABELS = {
  safe: "稳妥折中",
  experience: "深度体验",
  budget: "省钱轻装",
};

const CONFIDENCE_LABELS = {
  live: "实时价格",
  cached: "缓存快照",
  estimated: "参考估算",
  mock: "演示数据",
  user_confirmed_screenshot: "截图确认",
  baidu_reference: "百度参考",
};

const VOTE_STANCE_LABELS = {
  love: "很想体验",
  acceptable: "可以接受",
  reluctant: "勉强接受",
  reject: "无法接受",
};

const TRANSIT_MODE_LABELS = {
  walk: "步行",
  metro: "地铁/公交",
  drive: "驾车/打车",
  ride: "骑行",
};

const CATEGORY_LABELS = {
  sight: "景点",
  food: "美食",
  hotel: "住宿",
  cafe: "咖啡",
  transit: "交通",
};

const CHANGE_TYPE_LABELS = {
  weather_rain: "突发降雨",
  transport_delay: "交通延误",
  attraction_closed: "景点闭馆",
  booking_canceled: "预订取消",
  member_delay: "成员晚点/离队",
  safety_alert: "安全提醒",
};

const URGENCY_LABELS = {
  hours_away: "数小时后",
  within_2h: "2小时内",
  within_15m: "15分钟内",
  safety_critical: "安全紧急",
};

const TASK_CATEGORY_LABELS = {
  gear: "装备",
  booking: "预订",
  ticket: "票务",
  other: "其他",
};

const TASK_STATUS_LABELS = {
  todo: "待办",
  in_progress: "进行中",
  done: "已完成",
};

const COST_SCOPE_LABELS = {
  shared: "共同",
  branch: "分支",
  personal: "个人",
};

module.exports = {
  parseIsoSafe,
  formatMoney,
  formatDateTime,
  formatDateShort,
  getDefaultWeekendRange,
  toBeijingIso,
  createClientId,
  parseBudgetCents,
  TRIP_STATUS_LABELS,
  SIGNAL_KIND_LABELS,
  SIGNAL_STATUS_LABELS,
  PLAN_TYPE_LABELS,
  CONFIDENCE_LABELS,
  VOTE_STANCE_LABELS,
  TRANSIT_MODE_LABELS,
  CATEGORY_LABELS,
  CHANGE_TYPE_LABELS,
  URGENCY_LABELS,
  TASK_CATEGORY_LABELS,
  TASK_STATUS_LABELS,
  COST_SCOPE_LABELS,
};
