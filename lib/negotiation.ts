import { z } from "zod";

export const activities = [
  { id: "photo", title: "城市摄影", minutes: 90 },
  { id: "museum", title: "博物馆参观", minutes: 90 },
  { id: "rest", title: "休闲散步", minutes: 60 },
] as const;
export const profileSchema = z.object({
  text: z.string().max(2000).default(""),
  confirmedNeeds: z.array(z.string().min(1).max(300)).max(20).default([]),
  budgetCents: z.number().int().nonnegative().nullable().default(null),
  shareAggregate: z.boolean().default(false),
  ratings: z.record(z.string(), z.number().int().min(0).max(100)).default({}),
  weight: z.number().min(0.1).max(5).default(1),
  activities: z
    .array(z.enum(["photo", "museum", "rest"]))
    .max(3)
    .default([]),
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

export type RatingInput = { ratings: Record<string, number>; weight: number };
export function fairnessScores(profiles: RatingInput[], planIds: string[]) {
  if (!profiles.length) return [];
  return planIds
    .filter((id) => profiles.every((p) => p.ratings[id] !== undefined))
    .map((id) => {
      const values = profiles.map((p) => p.ratings[id]);
      const average = values.reduce((a, b) => a + b, 0) / values.length;
      const weighted =
        profiles.reduce((a, p) => a + p.ratings[id] * p.weight, 0) /
        profiles.reduce((a, p) => a + p.weight, 0);
      const minimum = Math.min(...values);
      return {
        id,
        average: Math.round(average * 10) / 10,
        minimum,
        balanced: Math.round((weighted * 0.5 + minimum * 0.5) * 10) / 10,
      };
    });
}

export function rankPlans(
  scores: ReturnType<typeof fairnessScores>,
  mode: "overall" | "fair" | "balanced",
) {
  const key =
    mode === "overall" ? "average" : mode === "fair" ? "minimum" : "balanced";
  return [...scores].sort(
    (a, b) =>
      b[key] - a[key] || b.average - a.average || a.id.localeCompare(b.id),
  );
}

export function paretoPlanIds(scores: ReturnType<typeof fairnessScores>) {
  return scores
    .filter(
      (a) =>
        !scores.some(
          (b) =>
            b.id !== a.id &&
            b.average >= a.average &&
            b.minimum >= a.minimum &&
            (b.average > a.average || b.minimum > a.minimum),
        ),
    )
    .map((s) => s.id);
}

// Estimate the value of questions from the member's own inputs.
export function prioritizeQuestions(
  planIds: string[],
  profile: PrivateProfile,
  costs: number[] = [],
) {
  const missing = planIds.filter((id) => profile.ratings[id] === undefined);
  const sorted = [...costs].sort((a, b) => a - b);
  const threshold =
    profile.budgetCents ?? sorted[Math.floor((sorted.length - 1) / 2)];
  const affordable =
    threshold === undefined ? 0 : costs.filter((c) => c <= threshold).length;
  const fraction = costs.length ? affordable / costs.length : 0;
  const gain =
    fraction > 0 && fraction < 1
      ? -fraction * Math.log2(fraction) -
        (1 - fraction) * Math.log2(1 - fraction)
      : 0;
  return [
    ...(profile.budgetCents === null
      ? [
          {
            question: "你的预算上限是多少？",
            impact: Math.round(gain * 100) / 100,
            reason:
              "按本人估算费用的中位数分组，计算二元信息熵作为提问优先级估计",
          },
        ]
      : []),
    ...(missing.length
      ? [
          {
            question: "请给尚未评分的候选方案打分",
            impact:
              Math.round((missing.length / Math.max(1, planIds.length)) * 100) /
              100,
            reason: "按缺失评分比例估计补充信息的价值",
          },
        ]
      : []),
    ...(profile.availableUntil === null
      ? [
          {
            question: "你最晚可以参加到什么时候？",
            impact: 0,
            reason: "可检查本人时间冲突，尚无时间数据可估计信息增益",
          },
        ]
      : []),
  ].sort((a, b) => b.impact - a.impact);
}

export function proposeGroups(
  profiles: Array<{ memberId: string; profile: PrivateProfile }>,
) {
  const groups = activities.map((a) => ({ ...a, memberIds: [] as string[] }));
  const unassigned: string[] = [];
  for (const { memberId, profile } of profiles) {
    // Preference order is supplied by the member. Solo participation requires consent.
    const group = profile.activities
      .map((id) => groups.find((g) => g.id === id)!)
      .find((g) => g.memberIds.length > 0);
    const chosen = group ?? groups.find((g) => g.id === profile.activities[0]);
    if (chosen) chosen.memberIds.push(memberId);
    else unassigned.push(memberId);
  }
  const ready = groups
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
