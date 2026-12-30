import { redactSensitivePii } from "@/ai/rules/signal-extraction";

export type SharePlatform =
  | "xiaohongshu"
  | "dianping"
  | "gaode"
  | "meituan"
  | "douyin"
  | "generic";

export type ParsedSharePassphrase = {
  matched: boolean;
  platform: SharePlatform | null;
  title: string | null;
  cityHint: string | null;
  placeHints: string[];
  shortUrl: string | null;
  sanitizedText: string;
  formattedSignalLine: string;
};

const KNOWN_CITIES = [
  "北京",
  "上海",
  "广州",
  "深圳",
  "青岛",
  "杭州",
  "西安",
  "洛阳",
  "厦门",
  "苏州",
  "南京",
  "重庆",
  "成都",
  "桂林",
  "阳朔",
  "秦皇岛",
  "北戴河",
  "威海",
  "大理",
  "丽江",
  "长沙",
  "武汉",
  "天津",
] as const;

const PLATFORM_RULES: Array<{
  platform: SharePlatform;
  pattern: RegExp;
  label: string;
}> = [
  { platform: "xiaohongshu", pattern: /小红书|xhslink\.com|xiaohongshu\.com/i, label: "小红书" },
  { platform: "dianping", pattern: /大众点评|dpurl\.cn|dianping\.com/i, label: "大众点评" },
  { platform: "gaode", pattern: /高德地图|amap\.com|surl\.amap\.com/i, label: "高德地图" },
  { platform: "meituan", pattern: /美团|meituan\.com|dpurl\.cn/i, label: "美团" },
  { platform: "douyin", pattern: /抖音|v\.douyin\.com|douyin\.com/i, label: "抖音" },
];

const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;
const BOILERPLATE_REGEX =
  /(复制本条信息[，,]?打开[^\s，。！]*|复制此链接[，,]?打开[^\s，。！]*|长按复制[^。！\n]*|发布了一篇小红书笔记[，,]?快来看吧[!！]?)/g;

/**
 * Parses clipboard share passphrases / short links from Xiaohongshu, Dianping,
 * Gaode, Meituan, or Douyin into sanitized inspiration signals without scraping.
 */
export function parseSharePassphraseText(rawText: string): ParsedSharePassphrase {
  const { sanitizedText } = redactSensitivePii(rawText.trim());
  if (!sanitizedText) {
    return {
      matched: false,
      platform: null,
      title: null,
      cityHint: null,
      placeHints: [],
      shortUrl: null,
      sanitizedText: "",
      formattedSignalLine: "",
    };
  }

  const urlMatch = sanitizedText.match(URL_REGEX)?.[0] ?? null;
  const matchedPlatform =
    PLATFORM_RULES.find((rule) => rule.pattern.test(sanitizedText)) ?? null;
  const platform: SharePlatform | null =
    matchedPlatform?.platform ?? (urlMatch ? "generic" : null);

  let cleaned = sanitizedText
    .replace(URL_REGEX, " ")
    .replace(BOILERPLATE_REGEX, " ")
    .replace(/[#【】[\]「」]/g, " ")
    .replace(/\d{2}\s+[A-Za-z0-9]{6,}\s*\/?/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length > 80) {
    cleaned = cleaned.slice(0, 80).trim();
  }

  const cityHint =
    KNOWN_CITIES.find((city) => sanitizedText.includes(city)) ?? null;

  const placeHints: string[] = [];
  const scenicMatches = sanitizedText.match(
    /[\u4e00-\u9fa5]{2,8}(?:博物馆|美术馆|公园|古镇|栈桥|海滩|景区|广场|老街|夜市|大桥|寺院|长城|西湖|岛)/g,
  );
  if (scenicMatches) {
    for (const item of scenicMatches) {
      if (!placeHints.includes(item)) {
        placeHints.push(item);
      }
    }
  }

  const platformLabel = matchedPlatform?.label ?? "外部分享链接";
  const title = cleaned || placeHints[0] || null;
  const matched = Boolean(matchedPlatform || urlMatch);

  const formattedSignalLine = [
    `[分享口令 · ${platformLabel}]`,
    cityHint ? `城市：${cityHint}` : null,
    title ? `想去灵感：${title}` : null,
    placeHints.length > 0 ? `提及地点：${placeHints.join("、")}` : null,
    urlMatch ? `参考短链：${urlMatch}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    matched,
    platform,
    title,
    cityHint,
    placeHints,
    shortUrl: urlMatch,
    sanitizedText,
    formattedSignalLine,
  };
}
