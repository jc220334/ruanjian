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

export type SettlementMemberBalance = {
  memberId: string;
  paidCents: number;
  owedCents: number;
  netCents: number;
};

export type SettlementTransfer = {
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
};

export type CostSettlementResult = {
  settledTotalCents: number;
  settledItemCount: number;
  unsettledItemCount: number;
  memberBalances: SettlementMemberBalance[];
  transfers: SettlementTransfer[];
};

/**
 * Computes deterministic AA settlement balances and minimal-transfer paths
 * across multi-party `paid` shared/branch cost items with valid `payerId`.
 * Personal items and single-member self-paid branches are excluded so private
 * spending is never leaked through settlement transfers.
 */
export function computeCostSettlement(params: {
  members: Array<Pick<Member, "id">>;
  costItems: Array<
    CostItem & { status?: "estimated" | "confirmed" | "paid" }
  >;
}): CostSettlementResult {
  const memberOrder = params.members.map((m) => m.id);
  const memberSet = new Set(memberOrder);
  const paidMap = new Map<string, number>();
  const owedMap = new Map<string, number>();

  for (const id of memberOrder) {
    paidMap.set(id, 0);
    owedMap.set(id, 0);
  }

  let settledTotalCents = 0;
  let settledItemCount = 0;
  let unsettledItemCount = 0;

  for (const item of params.costItems) {
    if (item.scope === "personal") {
      continue;
    }
    const uniqueParticipants = Array.from(new Set(item.participantIds));
    if (
      uniqueParticipants.length === 1 &&
      uniqueParticipants[0] === item.payerId
    ) {
      continue;
    }

    const validPayer = Boolean(item.payerId && memberSet.has(item.payerId));
    if (item.status !== "paid" || !validPayer) {
      unsettledItemCount += 1;
      continue;
    }

    for (const participantId of uniqueParticipants) {
      if (!memberSet.has(participantId)) {
        throw new Error(
          `费用条目 (${item.id}) 引用了不属于当前旅行的成员 (${participantId})`,
        );
      }
    }

    const payerId = item.payerId!;
    paidMap.set(payerId, (paidMap.get(payerId) ?? 0) + item.amountCents);
    const shares = allocateCostItemCents(item);
    for (const share of shares) {
      owedMap.set(
        share.memberId,
        (owedMap.get(share.memberId) ?? 0) + share.amountCents,
      );
    }
    settledItemCount += 1;
    settledTotalCents += item.amountCents;
  }

  const memberBalances: SettlementMemberBalance[] = memberOrder.map(
    (memberId) => {
      const paidCents = paidMap.get(memberId) ?? 0;
      const owedCents = owedMap.get(memberId) ?? 0;
      return {
        memberId,
        paidCents,
        owedCents,
        netCents: paidCents - owedCents,
      };
    },
  );

  const creditors = memberBalances
    .filter((b) => b.netCents > 0)
    .map((b) => ({ memberId: b.memberId, remaining: b.netCents }))
    .sort(
      (a, b) =>
        b.remaining - a.remaining || a.memberId.localeCompare(b.memberId),
    );
  const debtors = memberBalances
    .filter((b) => b.netCents < 0)
    .map((b) => ({ memberId: b.memberId, remaining: -b.netCents }))
    .sort(
      (a, b) =>
        b.remaining - a.remaining || a.memberId.localeCompare(b.memberId),
    );

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < creditors.length && j < debtors.length) {
    const creditor = creditors[i]!;
    const debtor = debtors[j]!;
    const amount = Math.min(creditor.remaining, debtor.remaining);
    if (amount > 0) {
      transfers.push({
        fromMemberId: debtor.memberId,
        toMemberId: creditor.memberId,
        amountCents: amount,
      });
      creditor.remaining -= amount;
      debtor.remaining -= amount;
    }
    if (creditor.remaining === 0) i += 1;
    if (debtor.remaining === 0) j += 1;
  }

  return {
    settledTotalCents,
    settledItemCount,
    unsettledItemCount,
    memberBalances,
    transfers,
  };
}
