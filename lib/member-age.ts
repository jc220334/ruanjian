export const memberAgeBands = [
  "under_12",
  "age_12_15",
  "age_16_plus",
  "unknown",
] as const;

export type MemberAgeBand = (typeof memberAgeBands)[number];

export function toMemberAgeBand(age: number | null | undefined): MemberAgeBand {
  if (age == null || !Number.isFinite(age) || age < 6 || age > 100) {
    return "unknown";
  }
  if (age < 12) return "under_12";
  if (age < 16) return "age_12_15";
  return "age_16_plus";
}

export function memberAgeBandLabel(band: MemberAgeBand): string {
  switch (band) {
    case "under_12":
      return "未满12岁";
    case "age_12_15":
      return "12—15岁";
    case "age_16_plus":
      return "16岁及以上";
    default:
      return "未填写年龄";
  }
}
