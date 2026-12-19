import type { WeatherResult } from "@/lib/providers";

export type WeatherRiskStop = {
  id: string;
  title: string;
  location?: string;
  tags?: string[];
  date?: string;
};

export type WeatherRiskAnalysis = {
  hasRisk: boolean;
  severity: "none" | "warning" | "high";
  summary: string;
  riskyDates: string[];
  impactedStopIds: string[];
  impactedStops: WeatherRiskStop[];
  alerts: string[];
  suggestedChangeTitle: string;
  suggestedChangeDescription: string;
};

const INDOOR_KEYWORDS =
  /博物馆|美术馆|画廊|书店|展览|展馆|海洋馆|影院|电影院|商场|咖啡|茶馆|茶室|餐厅|小馆|火锅|海鲜|小吃|饭店|酒店|民宿|温泉|商场|室内|啤酒博物馆/;
const OUTDOOR_KEYWORDS =
  /海边|沙滩|栈桥|公园|山|古镇|老街|骑行|步行街|观景|广场|码头|岛|湖|园|长城|城墙|竹筏|漂流|天台|植物园|动物园|夜市|步道|露营|八大关|小鱼山|小麦岛|日落|看海/;
const RAIN_KEYWORDS = /雨|雪|雷|冰雹|台风/;
const STRONG_WIND_KEYWORDS = /(?:^|[^\d])(?:[6-9]|1[0-2])级|大风|狂风/;

export function isOutdoorStop(
  title: string,
  location?: string,
  tags?: string[],
): boolean {
  const text = [title, location ?? "", ...(tags ?? [])].join(" ");
  if (tags?.some((t) => /避雨|室内|恒温/.test(t))) {
    return false;
  }
  if (
    INDOOR_KEYWORDS.test(title) &&
    !/海边|沙滩|栈桥|公园|步道|露营|骑行|观景台/.test(title)
  ) {
    return false;
  }
  if (INDOOR_KEYWORDS.test(text) && !OUTDOOR_KEYWORDS.test(title)) {
    return false;
  }
  if (OUTDOOR_KEYWORDS.test(text)) {
    return true;
  }
  return !INDOOR_KEYWORDS.test(text);
}

export function analyzeWeatherRisks(params: {
  weather: WeatherResult | null;
  stops: WeatherRiskStop[];
  simulatedRain?: boolean;
}): WeatherRiskAnalysis {
  const { weather, stops, simulatedRain = false } = params;
  const riskyDates = new Set<string>();
  const reasons: string[] = [];
  const alerts: string[] = [];

  if (simulatedRain) {
    for (const stop of stops) {
      if (stop.date) riskyDates.add(stop.date);
    }
    if (riskyDates.size === 0) {
      riskyDates.add(new Date().toISOString().slice(0, 10));
    }
    reasons.push("降雨预演模式（模拟降水概率 75%）");
  } else if (weather) {
    for (const alert of weather.alerts ?? []) {
      const title =
        typeof alert.title === "string"
          ? alert.title
          : typeof alert.type === "string"
            ? alert.type
            : "";
      if (title) alerts.push(title);
    }

    for (const day of weather.forecasts ?? []) {
      const text = `${day.dayText ?? ""}${day.nightText ?? ""}`;
      const wind = `${day.dayWindClass ?? ""}${day.nightWindClass ?? ""}`;
      const pop = day.precipitationProbability ?? 0;
      const hasRain = RAIN_KEYWORDS.test(text) || pop >= 40;
      const hasWind = STRONG_WIND_KEYWORDS.test(wind);
      if (hasRain || hasWind) {
        riskyDates.add(day.date);
        const dayParts: string[] = [];
        if (hasRain) {
          dayParts.push(
            `${day.dayText ?? "降水"}${pop > 0 ? `(${pop}%)` : ""}`,
          );
        }
        if (hasWind) {
          dayParts.push(`大风(${day.dayWindClass ?? day.nightWindClass})`);
        }
        reasons.push(`${day.date} ${dayParts.join(" / ")}`);
      }
    }

    if (
      reasons.length === 0 &&
      weather.now?.text &&
      RAIN_KEYWORDS.test(weather.now.text)
    ) {
      reasons.push(`当前${weather.now.text}`);
    }
  }

  const hasRisk = simulatedRain || reasons.length > 0 || alerts.length > 0;
  if (!hasRisk) {
    return {
      hasRisk: false,
      severity: "none",
      summary: "预报时段暂无明显降水或大风预警，可按原计划出行。",
      riskyDates: [],
      impactedStopIds: [],
      impactedStops: [],
      alerts: [],
      suggestedChangeTitle: "",
      suggestedChangeDescription: "",
    };
  }

  const impactedStops = stops.filter((stop) => {
    const outdoor = isOutdoorStop(stop.title, stop.location, stop.tags);
    if (!outdoor) return false;
    if (riskyDates.size === 0 || !stop.date) return true;
    return riskyDates.has(stop.date);
  });

  const severity: "warning" | "high" =
    alerts.length > 0 ||
    reasons.some((r) => /暴雨|雷|台风|大风|冰雹|75%|80%|90%/.test(r))
      ? "high"
      : "warning";

  const stopNames = impactedStops.map((s) => s.title).slice(0, 3).join("、");
  const summaryParts = [...reasons];
  if (alerts.length > 0) summaryParts.push(`预警：${alerts.join("、")}`);
  const summary = `检测到天气风险：${summaryParts.join("；")}${
    impactedStops.length > 0
      ? `，可能影响户外节点：${stopNames}${impactedStops.length > 3 ? "等" : ""}`
      : "。"
  }`;

  const firstStopTitle = impactedStops[0]?.title ?? "户外行程";
  return {
    hasRisk: true,
    severity,
    summary,
    riskyDates: Array.from(riskyDates),
    impactedStopIds: impactedStops.map((s) => s.id),
    impactedStops,
    alerts,
    suggestedChangeTitle: `${firstStopTitle}降雨避雨替代`,
    suggestedChangeDescription: `${summary} 建议将受影响户外节点切换为周边美术馆、博物馆或室内咖啡歇脚备选。`,
  };
}
