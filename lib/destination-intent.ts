const GENERIC_DESTINATION_PHRASES = new Set([
  "海边",
  "看海",
  "玩海",
  "海岛",
  "爬山",
  "山景",
  "自然",
  "自然风光",
  "自然风景",
  "风景",
  "风景好",
  "古镇",
  "古城",
  "博物馆",
  "展馆",
  "美食",
  "拍照",
  "摄影",
  "休闲",
  "轻松",
  "放松",
  "周末",
  "周末游",
  "短途",
  "周边",
  "附近",
  "距离远近",
  "近一点",
  "远一点",
  "不限",
  "待定",
  "未定",
  "没想好",
  "不知道",
  "都行",
  "都可以",
  "随便",
  "好玩",
  "体验好",
  "舒适",
]);

const PREFERENCE_PREFIX =
  /^(?:想看|想去看|喜欢|偏爱|希望|最好|想去|要|以|偏)?/;

/**
 * Separates a concrete place (e.g. 成都、青岛、苏州市) from a theme
 * preference (e.g. 海边、拍照、距离远近). Only a concrete place may be
 * passed to route generation as a destination.
 */
export function resolveConcreteDestination(
  value: string | null | undefined,
): string | null {
  const normalized = (value ?? "").trim().replace(/\s+/g, " ");
  if (!normalized) return null;

  if (/[市县区州盟旗省]$/.test(normalized)) {
    return normalized.slice(0, 40);
  }

  const compact = normalized.replace(/\s+/g, "");
  const mixed = compact.match(
    /^(.{2,10}?)(?:看海|海边|拍照|摄影|美食|古镇|博物馆|自然风光|周边游)$/,
  );
  if (mixed) {
    const prefix = mixed[1]
      .replace(PREFERENCE_PREFIX, "")
      .replace(/[、,，/;；\s]+$/g, "");
    if (prefix && !GENERIC_DESTINATION_PHRASES.has(prefix)) {
      return prefix.slice(0, 40);
    }
  }

  const tokens = normalized
    .split(/[、,，/;；和与及\s]+/)
    .map((token) => token.replace(PREFERENCE_PREFIX, "").trim())
    .filter(Boolean);
  if (
    tokens.length > 0 &&
    tokens.every((token) => GENERIC_DESTINATION_PHRASES.has(token))
  ) {
    return null;
  }
  if (GENERIC_DESTINATION_PHRASES.has(compact)) return null;
  if (
    /(?:海边|看海|爬山|古镇|美食|博物馆|拍照|自然风光|距离远近)/.test(
      compact,
    ) &&
    compact.length <= 10 &&
    !/[市县区州盟旗省]/.test(compact)
  ) {
    return null;
  }
  return normalized.slice(0, 40);
}
