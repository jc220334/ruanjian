/**
 * 漫游志微信小程序全局配置
 * 可直接修改下方 DEFAULT_API_BASE_URL，或在小程序内「行程 → 环境设置」中动态修改后端地址。
 */
const DEFAULT_API_BASE_URL = "http://127.0.0.1:3000";
const DEMO_TRIP_ID = "demo-five-person";

const DEMO_MEMBERS = [
  { id: "member-a", name: "小张", role: "organizer", label: "小张（发起人）" },
  { id: "member-b", name: "小林", role: "member", label: "小林" },
  { id: "member-c", name: "小陈", role: "member", label: "小陈" },
  { id: "member-d", name: "小周", role: "member", label: "小周" },
  { id: "member-e", name: "小吴", role: "member", label: "小吴" },
];

const ACCENT_PALETTES = {
  cobalt: {
    key: "cobalt",
    label: "旗舰蓝",
    hex: "#2563eb",
    soft: "rgba(37, 99, 235, 0.1)",
    border: "rgba(37, 99, 235, 0.28)",
  },
  aurora: {
    key: "aurora",
    label: "青松绿",
    hex: "#059669",
    soft: "rgba(5, 150, 105, 0.1)",
    border: "rgba(5, 150, 105, 0.28)",
  },
  sand: {
    key: "sand",
    label: "琥珀砂",
    hex: "#d97706",
    soft: "rgba(217, 119, 6, 0.11)",
    border: "rgba(217, 119, 6, 0.28)",
  },
  maple: {
    key: "maple",
    label: "绯红",
    hex: "#e11d48",
    soft: "rgba(225, 29, 72, 0.1)",
    border: "rgba(225, 29, 72, 0.28)",
  },
};

const LONG_TIMEOUT_MS = {
  default: 25000,
  extract: 115000,
  changes: 90000,
  plans: 115000,
  canvasAi: 60000,
  recommend: 60000,
};

module.exports = {
  DEFAULT_API_BASE_URL,
  DEMO_TRIP_ID,
  DEMO_MEMBERS,
  ACCENT_PALETTES,
  LONG_TIMEOUT_MS,
};
