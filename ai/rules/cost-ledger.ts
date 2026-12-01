import type {
  CostItem,
  CostTotals,
  Member,
  ParticipantBudget,
} from "../schemas";

export type AllocatedMemberShare = {
  memberId: string;
  amountCents: number;
};

/**
 * Splits a CostItem's integer-cent amount across its unique `participantIds`.
 * Any remainder from integer division is distributed 1 cent at a time in order
 * so that `sum(shares) === item.amountCents` always holds.
 */
export function allocateCostItemCents(
  item: CostItem,
): AllocatedMemberShare[] {
  const uniqueParticipants = Array.from(new Set(item.participantIds));
  if (item.scope === "personal" && uniqueParticipants.length !== 1) {
    throw new Error(
      `个人费用 (${item.id}) 仅允许绑定 1 名承担成员，当前为 ${uniqueParticipants.length} 名`,
    );
  }

  const count = uniqueParticipants.length;
  const baseShare = Math.floor(item.amountCents / count);
  const remainder = item.amountCents % count;

  return uniqueParticipants.map((memberId, index) => ({
    memberId,
    amountCents: baseShare + (index < remainder ? 1 : 0),
  }));
}

export type CostLedgerResult = {
  totals: CostTotals;
  memberBreakdowns: ParticipantBudget[];
  overBudgetMemberIds: string[];
  teamBudgetMaxCents: number | null;
  withinTeamBudget: boolean;
};

/**
 * Computes layered shared / branch / personal ledgers for all members, enforcing:
 * - `teamTotalCents === sum(memberTotals.costCents)`
 * - Per-member independent budget ceiling check (`maxBudgetCents`)
 * - Optional team total budget ceiling check
 */
export function computeCostLedger(params: {
  members: Member[];
  costItems: CostItem[];
  teamBudgetMaxCents?: number | null;
}): CostLedgerResult {
  const memberOrder = params.members.map((m) => m.id);
  const memberSet = new Set(memberOrder);

  const buckets = new Map<
    string,
    { shared: number; branch: number; personal: number }
  >();
  for (const memberId of memberOrder) {
    buckets.set(memberId, { shared: 0, branch: 0, personal: 0 });
  }

  for (const item of params.costItems) {
    for (const participantId of item.participantIds) {
      if (!memberSet.has(participantId)) {
        throw new Error(
          `费用条目 (${item.id}) 引用了不属于当前旅行的成员 (${participantId})`,
        );
      }
    }

    const shares = allocateCostItemCents(item);
    for (const share of shares) {
      const bucket = buckets.get(share.memberId)!;
      bucket[item.scope] += share.amountCents;
    }
  }

  const memberBreakdowns: ParticipantBudget[] = params.members.map((member) => {
    const bucket = buckets.get(member.id)!;
    const totalCents = bucket.shared + bucket.branch + bucket.personal;
    const withinBudget =
      member.maxBudgetCents === null ? true : totalCents <= member.maxBudgetCents;

    return {
      memberId: member.id,
      maxBudgetCents: member.maxBudgetCents,
      sharedCents: bucket.shared,
      branchCents: bucket.branch,
      personalCents: bucket.personal,
      totalCents,
      withinBudget,
    };
  });

  const memberTotals = memberBreakdowns.map((item) => ({
    memberId: item.memberId,
    costCents: item.totalCents,
  }));
  const teamTotalCents = memberTotals.reduce(
    (sum, item) => sum + item.costCents,
    0,
  );
  const overBudgetMemberIds = memberBreakdowns
    .filter((item) => !item.withinBudget)
    .map((item) => item.memberId);

  const teamBudgetMaxCents = params.teamBudgetMaxCents ?? null;
  const withinTeamBudget =
    teamBudgetMaxCents === null ? true : teamTotalCents <= teamBudgetMaxCents;

  return {
    totals: {
      teamTotalCents,
      memberTotals,
    },
    memberBreakdowns,
    overBudgetMemberIds,
    teamBudgetMaxCents,
    withinTeamBudget,
  };
}

export type PublicBudgetStatusItem = {
  memberId: string;
  maxBudgetCents: number | null;
  totalCents: number | null;
  withinBudget: boolean;
  isRedactedForViewer: boolean;
};

/**
 * Redacts private budget limits and individual spending details when rendered
 * in shared peer views per ROLE_A_CONFIRMATION Sec 6.
 */
export function buildBudgetVisibilityView(
  breakdowns: ParticipantBudget[],
  viewerMemberId: string,
): PublicBudgetStatusItem[] {
  return breakdowns.map((item) => {
    const isSelf = item.memberId === viewerMemberId;
    return {
      memberId: item.memberId,
      maxBudgetCents: isSelf ? item.maxBudgetCents : null,
      totalCents: isSelf ? item.totalCents : null,
      withinBudget: item.withinBudget,
      isRedactedForViewer: !isSelf,
    };
  });
}
