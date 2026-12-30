import { z } from "zod";

export const MAX_ACTIVITY_PREFERENCES = 8;

export const activities = [
  { id: "photo", title: "城市摄影", minutes: 90 },
  { id: "museum", title: "博物馆参观", minutes: 90 },
  { id: "rest", title: "休闲散步", minutes: 60 },
] as const;

export function normalizeActivityPreference(value: string) {
  const cleaned = value.trim().replace(/\s+/g, " ").slice(0, 30);
  if (!cleaned) return "";
  return (
    activities.find((activity) => activity.id === cleaned || activity.title === cleaned)
      ?.id ?? cleaned
  );
}

export function activityOption(value: string) {
  const id = normalizeActivityPreference(value);
  return (
    activities.find((activity) => activity.id === id) ?? {
      id,
      title: id,
      minutes: 90,
    }
  );
}

export const profileSchema = z.object({
  text: z.string().max(2000).default(""),
  confirmedNeeds: z.array(z.string().min(1).max(300)).max(20).default([]),
  budgetCents: z.number().int().nonnegative().nullable().default(null),
  activities: z
    .array(z.string().trim().min(1).max(30))
    .max(MAX_ACTIVITY_PREFERENCES)
    .default([])
    .transform((items) => [
      ...new Set(items.map(normalizeActivityPreference).filter(Boolean)),
    ]),
  allowSolo: z.boolean().default(false),
  shareGroups: z.boolean().default(false),
  availableUntil: z
    .string()
    .datetime({ offset: true })
    .nullable()
    .default(null),
});
export type PrivateProfile = z.infer<typeof profileSchema>;
export type Suggestion = {
  question: string;
  quote: string;
  confidence: "低" | "中";
};

// Suggestions remain private and require an explicit decision by the member.
export function suggestNeeds(text: string): Suggestion[] {
  const rules = [
    {
      re: /贵|预算|工资|省钱|负担/,
      question: "你希望本次旅行的预算上限是多少？",
      confidence: "中",
    },
    {
      re: /爬山|徒步|走不动|累|等你们/,
      question: "你希望每天步行多久？是否需要轻松活动？",
      confidence: "中",
    },
    {
      re: /太早|起不来|早起|这么早/,
      question: "你最早方便几点出发？",
      confidence: "中",
    },
    {
      re: /去过|没兴趣/,
      question: "你是否希望换一个目的地？",
      confidence: "低",
    },
    {
      re: /都行|你们决定|随便/,
      question: "有没有必须满足或希望避开的条件？",
      confidence: "低",
    },
  ] as const;
  return text
    .split(/[。！？\n]/)
    .filter(Boolean)
    .flatMap((quote) =>
      rules
        .filter((r) => r.re.test(quote))
        .map((r) => ({
          question: r.question,
          quote,
          confidence: r.confidence,
        })),
    );
}

// Surface missing information using expected information gain when candidates exist.
export function prioritizeQuestions(profile: PrivateProfile) {
  return [
    ...(profile.budgetCents === null
      ? [
          {
            question: "你的预算上限是多少？",
            impact: 1,
            reason: "预算会影响候选方案筛选和交通住宿选择",
          },
        ]
      : []),
    ...(profile.availableUntil === null
      ? [
          {
            question: "你最晚可以参加到什么时候？",
            impact: 0.5,
            reason: "可检查返程时间与共同行程是否冲突",
          },
        ]
      : []),
  ].sort((a, b) => b.impact - a.impact);
}

export { prioritizeQuestionsByInfoGain as prioritizeQuestionsWithCandidates } from "@/lib/fair-ranking";

export function proposeGroups(
  profiles: Array<{ memberId: string; profile: PrivateProfile }>,
) {
  const groups = new Map<
    string,
    { id: string; title: string; minutes: number; memberIds: string[] }
  >(
    activities.map((activity) => [
      activity.id,
      { ...activity, memberIds: [] as string[] },
    ]),
  );
  for (const { profile } of profiles) {
    for (const preference of profile.activities) {
      const option = activityOption(preference);
      if (option.id && !groups.has(option.id)) {
        groups.set(option.id, { ...option, memberIds: [] });
      }
    }
  }
  const unassigned: string[] = [];
  for (const { memberId, profile } of profiles) {
    // Preference order is supplied by the member. Solo participation requires consent.
    const preferenceIds = profile.activities
      .map((value) => activityOption(value).id)
      .filter(Boolean);
    const group = preferenceIds
      .map((id) => groups.get(id))
      .find((candidate) => candidate && candidate.memberIds.length > 0);
    const chosen = group ?? groups.get(preferenceIds[0]);
    if (chosen) chosen.memberIds.push(memberId);
    else unassigned.push(memberId);
  }
  const ready = [...groups.values()]
    .filter((g) => g.memberIds.length)
    .map((g) => ({
      ...g,
      needsSoloConfirmation:
        g.memberIds.length === 1 &&
        !profiles.find((p) => p.memberId === g.memberIds[0])?.profile.allowSolo,
    }));
  return {
    groups: ready,
    unassigned,
    requiresConfirmation:
      unassigned.length > 0 || ready.some((g) => g.needsSoloConfirmation),
  };
}
