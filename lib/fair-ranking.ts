import type {
  PlanSummary,
  PlanVoteStance,
  PlanVoteSummary,
} from "@/types/trip";

export type RejectionReasonTrack = "hard" | "soft";

export type RejectionReasonTag = {
  code: string;
  label: string;
  track: RejectionReasonTrack;
};

export const REJECTION_REASON_TAGS: readonly RejectionReasonTag[] = [
  {
    code: "over_budget",
    label: "超出预算底线",
    track: "hard",
  },
  {
    code: "return_time_conflict",
    label: "返程时间冲突",
    track: "hard",
  },
  {
    code: "physical_or_dietary_limit",
    label: "体力或忌口不可承受",
    track: "hard",
  },
  {
    code: "too_rushed",
    label: "行程太赶",
    track: "soft",
  },
  {
    code: "too_tiring",
    label: "步行太累",
    track: "soft",
  },
  {
    code: "low_interest",
    label: "兴趣一般",
    track: "soft",
  },
] as const;

export function findRejectionReasonTag(code?: string | null): RejectionReasonTag | null {
  if (!code) return null;
  return REJECTION_REASON_TAGS.find((tag) => tag.code === code) ?? null;
}

export function formatRejectionCommentFromTag(tag: RejectionReasonTag): string {
  return tag.track === "hard"
    ? `[硬底线:${tag.label}]`
    : `[体验:${tag.label}]`;
}

function isHardTrackComment(comment: string | null | undefined): boolean {
  if (!comment) return false;
  return (
    comment.includes("[硬底线:") ||
    /超预算|预算底线|返程冲突|时间冲突|忌口|过敏|走不动|体力/.test(comment)
  );
}

/**
 * Maps quick-decision stances into internal solver utility values in [0, 100].
 * These values stay strictly inside the backend solver and are never exposed
 * directly to the team UI.
 */
export function mapStanceToUtility(
  stance: PlanVoteStance | "like" | "neutral" | "no",
): number {
  switch (stance) {
    case "love":
    case "like":
      return 100;
    case "acceptable":
    case "neutral":
      return 60;
    case "reluctant":
      return 30;
    case "reject":
    case "no":
      return 0;
  }
}

export type PlanFairRankingDisplay = {
  orderedPlanIds: string[];
  rankByPlanId: Record<string, number>;
  recommendedOrderText: string;
  viewMode: "duo_direct" | "group_anonymous";
  needsCompromiseRegeneration: boolean;
  anonymizedIssueSummary: string[];
};

/**
 * Computes Maximin fair ranking (`uMix = 0.5 * uAvg + 0.5 * uMin`) with strict
 * compute/display separation: returns ONLY coarse rank order and anonymized
 * issue labels so individual votes cannot be reverse-engineered in small groups.
 */
export function rankPlansWithMaximinFairness(params: {
  plans: PlanSummary[];
  votesByPlanId?: Record<string, PlanVoteSummary>;
  memberCount: number;
}): PlanFairRankingDisplay {
  const { plans, votesByPlanId = {}, memberCount } = params;
  const viewMode = memberCount <= 2 ? "duo_direct" : "group_anonymous";

  if (plans.length === 0) {
    return {
      orderedPlanIds: [],
      rankByPlanId: {},
      recommendedOrderText: "暂无候选方案",
      viewMode,
      needsCompromiseRegeneration: false,
      anonymizedIssueSummary: [],
    };
  }

  const issueSet = new Set<string>();
  const scored = plans.map((plan) => {
    const summary = votesByPlanId[plan.id];
    const votes = summary?.votes ?? [];
    const utilities = votes.map((v) => mapStanceToUtility(v.stance));

    const uAvg =
      utilities.length > 0
        ? utilities.reduce((sum, u) => sum + u, 0) / utilities.length
        : 60;
    const uMin =
      utilities.length > 0 ? Math.min(...utilities) : 60;
    const uMix = 0.5 * uAvg + 0.5 * uMin;

    let hardRejectCount = 0;
    for (const vote of votes) {
      if (vote.stance === "reject") {
        if (isHardTrackComment(vote.comment)) {
          hardRejectCount += 1;
        }
        if (vote.comment?.trim()) {
          const normalized = vote.comment
            .trim()
            .replace(/^\[(硬底线|体验):/, "")
            .replace(/\]$/, "");
          if (normalized) {
            issueSet.add(normalized);
          }
        }
      }
    }

    return {
      plan,
      uMix,
      hardRejectCount,
      rejectCount: summary?.counts.reject ?? 0,
    };
  });

  scored.sort((a, b) => {
    if (a.hardRejectCount !== b.hardRejectCount) {
      return a.hardRejectCount - b.hardRejectCount;
    }
    if (Math.abs(b.uMix - a.uMix) > 1e-6) {
      return b.uMix - a.uMix;
    }
    const aSafe = a.plan.type === "safe" ? 0 : 1;
    const bSafe = b.plan.type === "safe" ? 0 : 1;
    if (aSafe !== bSafe) return aSafe - bSafe;
    return a.plan.id.localeCompare(b.plan.id);
  });

  const orderedPlanIds = scored.map((item) => item.plan.id);
  const rankByPlanId: Record<string, number> = {};
  orderedPlanIds.forEach((id, idx) => {
    rankByPlanId[id] = idx + 1;
  });

  const tierLabel = (type: PlanSummary["type"]) =>
    type === "safe" ? "稳妥型" : type === "experience" ? "体验型" : "预算型";
  const recommendedOrderText = `推荐序：${scored
    .map((item) => `${tierLabel(item.plan.type)}（${item.plan.title}）`)
    .join(" > ")}`;

  const needsCompromiseRegeneration =
    scored.length > 0 && scored.every((item) => item.rejectCount > 0);

  return {
    orderedPlanIds,
    rankByPlanId,
    recommendedOrderText,
    viewMode,
    needsCompromiseRegeneration,
    anonymizedIssueSummary: Array.from(issueSet).slice(0, 6),
  };
}

/**
 * Binary Shannon entropy H(p) in bits with safe 0 log 0 = 0 convention.
 */
export function computeBinaryEntropy(p: number): number {
  if (!Number.isFinite(p) || p <= 0 || p >= 1) {
    return 0;
  }
  return -p * Math.log2(p) - (1 - p) * Math.log2(1 - p);
}

export type ActiveQuestionDimension = {
  id: "budget_ceiling" | "return_cutoff" | "pace_intensity" | "lodging_tier";
  question: string;
  reason: string;
  missingCount: number;
  totalMembers: number;
  feasibleRatio: number;
  entropy: number;
  missingCoverage: number;
  score: number;
};

/**
 * Prioritizes missing decision questions by expected information gain:
 * `score(q) = (missingCount / totalMembers) * H(p(q))`
 * where `p(q)` is the fraction of candidate plans meeting dimension threshold `q`.
 */
export function prioritizeQuestionsByInfoGain(params: {
  totalMembers: number;
  missingBudgetCount: number;
  missingReturnCutoffCount: number;
  missingPaceCount?: number;
  missingLodgingCount?: number;
  candidatePlans?: Array<{
    estimatedPerPersonMaxCents: number;
    hasLateReturn?: boolean;
    isFastPaced?: boolean;
    isComfortLodging?: boolean;
  }>;
  budgetThresholdCents?: number;
}): ActiveQuestionDimension[] {
  const totalMembers = Math.max(1, params.totalMembers);
  const candidates = params.candidatePlans ?? [];
  const threshold = params.budgetThresholdCents ?? 60000;

  const ratioOf = (predicate: (c: (typeof candidates)[number]) => boolean) => {
    if (candidates.length === 0) return 0.5;
    const hit = candidates.filter(predicate).length;
    return hit / candidates.length;
  };

  const specs: Array<{
    id: ActiveQuestionDimension["id"];
    question: string;
    reason: string;
    missingCount: number;
    feasibleRatio: number;
  }> = [
    {
      id: "budget_ceiling",
      question: "你的私密预算上限是多少？（仅自己可见）",
      reason: "用于区分稳妥型、体验型与预算型方案并启用匿名预算预警",
      missingCount: params.missingBudgetCount,
      feasibleRatio: ratioOf((c) => c.estimatedPerPersonMaxCents <= threshold),
    },
    {
      id: "return_cutoff",
      question: "你最晚可以参加到几点？",
      reason: "可自动识别返程硬冲突并提前拆分个人分支",
      missingCount: params.missingReturnCutoffCount,
      feasibleRatio: ratioOf((c) => !c.hasLateReturn),
    },
    {
      id: "pace_intensity",
      question: "你更能接受轻松慢逛还是高效打卡节奏？",
      reason: "用于筛选体能负荷并避免步行太累的差评风险",
      missingCount: params.missingPaceCount ?? 0,
      feasibleRatio: ratioOf((c) => !c.isFastPaced),
    },
    {
      id: "lodging_tier",
      question: "住宿偏好舒适酒店还是高性价比民宿？",
      reason: "住宿差价占短途行总预算比例最高，影响方案排序",
      missingCount: params.missingLodgingCount ?? 0,
      feasibleRatio: ratioOf((c) => Boolean(c.isComfortLodging)),
    },
  ];

  return specs
    .filter((item) => item.missingCount > 0)
    .map((item) => {
      const missingCoverage = Math.min(1, item.missingCount / totalMembers);
      const entropy = computeBinaryEntropy(item.feasibleRatio);
      const effectiveEntropy = candidates.length === 0 ? 1 : entropy;
      const score = Number((missingCoverage * effectiveEntropy).toFixed(4));
      return {
        id: item.id,
        question: item.question,
        reason: item.reason,
        missingCount: item.missingCount,
        totalMembers,
        feasibleRatio: Number(item.feasibleRatio.toFixed(4)),
        entropy: Number(effectiveEntropy.toFixed(4)),
        missingCoverage: Number(missingCoverage.toFixed(4)),
        score,
      };
    })
    .sort((a, b) => b.score - a.score || b.missingCount - a.missingCount);
}
