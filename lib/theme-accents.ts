export type AccentKey = "sand" | "maple" | "cobalt" | "aurora";

export type AccentPalette = {
  key: AccentKey;
  label: string;
  subtitle: string;
  hex: string;
  deepHex: string;
};

export const ACCENT_PALETTES: Record<AccentKey, AccentPalette> = {
  sand: {
    key: "sand",
    label: "暖砂金",
    subtitle: "古城 · 丝路 · 山野日落",
    hex: "#8B5633",
    deepHex: "#3B2F28",
  },
  maple: {
    key: "maple",
    label: "京都枫红",
    subtitle: "夜色 · 巷弄 · 人文烟火",
    hex: "#9A4B3F",
    deepHex: "#3D2827",
  },
  cobalt: {
    key: "cobalt",
    label: "海雾青釉",
    subtitle: "海岸 · 岛屿 · 清透晴空",
    hex: "#2F5A67",
    deepHex: "#25363F",
  },
  aurora: {
    key: "aurora",
    label: "极光青",
    subtitle: "山水 · 江南 · 湖光竹影",
    hex: "#2C625F",
    deepHex: "#213433",
  },
};

export const ACCENT_KEYS: AccentKey[] = ["sand", "cobalt", "aurora", "maple"];

/** 根据目的地名称或氛围标签自动映射动态主题色。 */
export function resolveDestinationAccent(destinationName: string): AccentKey {
  const name = destinationName.trim();
  if (!name) return "sand";

  if (/青岛|厦门|鼓浪屿|秦皇岛|北戴河|海岛|三亚|大连|威海|海/.test(name)) {
    return "cobalt";
  }
  if (/重庆|南京|京都|枫|川渝|长沙|武汉/.test(name)) {
    return "maple";
  }
  if (/桂林|杭州|苏州|江南|西湖|漓江|极光|千岛湖|洱海|丽江/.test(name)) {
    return "aurora";
  }
  return "sand";
}
