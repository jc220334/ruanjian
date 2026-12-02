import type {
  BudgetRiskStatus,
  CostItem,
  CostTotals,
  Member,
  MemberBudgetVisibilityItem,
  ParticipantBudget,
} from "../schemas";

const DEFAULT_AT_RISK_UTILIZATION_RATIO = 0.85;

/**
 * Classifies a member's budget risk into `within`, `at_risk`, `over`, or `not_shared`
 * without exposing raw ceiling cents to peers or organizers.
 */
export function classifyBudgetRiskStatus(
  totalCents: number,
  maxBudgetCents: number | null,
  atRiskRatio: number = DEFAULT_AT_RISK_UTILIZATION_RATIO,
): BudgetRiskStatus {
  if (maxBudgetCents === null) {
    return "not_shared";
  }
  if (totalCents > maxBudgetCents) {
    return "over";
  }
  if (totalCents === 0) {
    return "within";
  }
  if (totalCents >= Math.ceil(maxBudgetCents * atRiskRatio)) {
    return "at_risk";
  }
  return "within";
}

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
  if (uniqueParticipants.length === 0) {
    throw new Error(
      `费用条目 (${item.id}) 必须指定至少 1 名承担成员（participantIds 不能为空）`,
    );
  }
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

export type RideReturnGroupSpec = {
  id: string;
  title: string;
  participantIds: string[];
  amountCents: number;
  payerId?: string;
  source?: CostItem["source"];
};

/**
 * Rule (ROLE_A_CONFIRMATION Sec 6): When return or transport splits into subgroups,
 * allocate each transport group independently (`scope="branch"` when split, `"shared"` when unified)
 * so split passengers never cross-subsidize other groups.
 */
export function allocateByRideGroups(params: {
  allTripMemberIds: string[];
  groups: RideReturnGroupSpec[];
}): CostItem[] {
  const allSet = new Set(params.allTripMemberIds);
  const coveredMembers = new Set<string>();

  for (const group of params.groups) {
    const uniqueGroupMembers = Array.from(new Set(group.participantIds));
    if (uniqueGroupMembers.length === 0) {
      throw new Error(`乘车分组 (${group.id}) 至少需要 1 名乘客`);
    }
    for (const memberId of uniqueGroupMembers) {
      if (!allSet.has(memberId)) {
        throw new Error(`乘车分组 (${group.id}) 包含未知成员 ${memberId}`);
      }
      if (coveredMembers.has(memberId)) {
        throw new Error(`成员 ${memberId} 在乘车分组中被重复归属`);
      }
      coveredMembers.add(memberId);
    }
  }

  const isSingleFullGroup =
    params.groups.length === 1 &&
    coveredMembers.size === allSet.size;

  return params.groups.map((group) => ({
    id: group.id,
    title: group.title,
    amountCents: group.amountCents,
    scope: isSingleFullGroup ? "shared" : "branch",
    participantIds: Array.from(new Set(group.participantIds)),
    ...(group.payerId ? { payerId: group.payerId } : {}),
    source: group.source ?? "mock",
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
    const budgetRiskStatus = classifyBudgetRiskStatus(
      totalCents,
      member.maxBudgetCents,
    );

    return {
      memberId: member.id,
      maxBudgetCents: member.maxBudgetCents,
      sharedCents: bucket.shared,
      branchCents: bucket.branch,
      personalCents: bucket.personal,
      totalCents,
      withinBudget,
      budgetRiskStatus,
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

/**
 * Rule 5 (Budget Privacy v1):
 * Concrete personal budget & spending amounts are visible ONLY to the owning member (`self`).
 * Even the trip `organizer` cannot inspect other members' raw budget amounts and
 * sees only the budget risk status (`within` | `at_risk` | `over` | `not_shared`).
 */
export function buildBudgetVisibilityView(
  breakdowns: ParticipantBudget[],
  viewerMember: Pick<Member, "id" | "role">,
): MemberBudgetVisibilityItem[] {
  return breakdowns.map((item) => {
    const isSelf = item.memberId === viewerMember.id;
    return {
      memberId: item.memberId,
      maxBudgetCents: isSelf ? item.maxBudgetCents : null,
      sharedCents: isSelf ? item.sharedCents : null,
      branchCents: isSelf ? item.branchCents : null,
      personalCents: isSelf ? item.personalCents : null,
      totalCents: isSelf ? item.totalCents : null,
      withinBudget: item.withinBudget,
      budgetRiskStatus: item.budgetRiskStatus,
      isRedactedForViewer: !isSelf,
    };
  });
}
