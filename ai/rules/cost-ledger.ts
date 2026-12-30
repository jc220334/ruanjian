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

export type TeamAnonymousBudgetWarning = {
  severity: "safe" | "at_risk" | "over";
  hasOverBudget: boolean;
  hasAtRisk: boolean;
  message: string;
};

/**
 * Aggregates team-level budget health without exposing member IDs,
 * headcounts, or personal budget ceilings (anti-side-channel protection).
 */
export function buildTeamAnonymousBudgetWarning(
  breakdowns: ParticipantBudget[],
): TeamAnonymousBudgetWarning {
  const hasOverBudget = breakdowns.some(
    (item) => item.budgetRiskStatus === "over",
  );
  const hasAtRisk = breakdowns.some(
    (item) => item.budgetRiskStatus === "at_risk",
  );

  if (hasOverBudget) {
    return {
      severity: "over",
      hasOverBudget: true,
      hasAtRisk,
      message:
        "当前方案有成员超出预算上限，建议切换预算型或将高价项目拆为可选分支",
    };
  }
  if (hasAtRisk) {
    return {
      severity: "at_risk",
      hasOverBudget: false,
      hasAtRisk: true,
      message: "当前方案接近部分成员的预算上限，留意后续增项开销",
    };
  }
  return {
    severity: "safe",
    hasOverBudget: false,
    hasAtRisk: false,
    message: "当前方案在已设置成员的预算范围内",
  };
}

/**
 * Strict anti-side-channel budget visibility view:
 * - Self sees exact amounts & risk status;
 * - Peers are fully anonymized (`budgetRiskStatus: "not_shared"`, `withinBudget: true`)
 *   so per-member red/yellow/green traffic lights cannot be used to infer ceilings.
 */
export function buildAnonymousBudgetVisibilityView(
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
      withinBudget: isSelf ? item.withinBudget : true,
      budgetRiskStatus: isSelf ? item.budgetRiskStatus : "not_shared",
      isRedactedForViewer: !isSelf,
    };
  });
}

/**
 * Computes deterministic AA settlement balances and minimal-transfer paths
 * across multi-party `paid` shared/branch cost items with valid `payerId`.
 * Uses exact pair and 3-party subset-zero-sum cancellation before greedy matching
 * to minimize transfer count while keeping integer-cent conservation.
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

  const sortQueue = (list: Array<{ memberId: string; remaining: number }>) => {
    list.sort(
      (a, b) =>
        b.remaining - a.remaining || a.memberId.localeCompare(b.memberId),
    );
  };

  const transfers: SettlementTransfer[] = [];
  sortQueue(creditors);
  sortQueue(debtors);

  const pushTransfer = (
    debtor: { memberId: string; remaining: number },
    creditor: { memberId: string; remaining: number },
    amount: number,
  ) => {
    if (amount <= 0) return;
    transfers.push({
      fromMemberId: debtor.memberId,
      toMemberId: creditor.memberId,
      amountCents: amount,
    });
    debtor.remaining -= amount;
    creditor.remaining -= amount;
  };

  // Pass 1: exact pair zero-sum cancellation (c === d)
  for (const creditor of creditors) {
    if (creditor.remaining <= 0) continue;
    const exactDebtor = debtors.find(
      (d) => d.remaining === creditor.remaining,
    );
    if (exactDebtor) {
      pushTransfer(exactDebtor, creditor, creditor.remaining);
    }
  }

  // Pass 2a: 3-party cancellation (1 creditor === d1 + d2)
  sortQueue(creditors);
  sortQueue(debtors);
  for (const creditor of creditors) {
    if (creditor.remaining <= 0) continue;
    let matched = false;
    for (let a = 0; a < debtors.length && !matched; a += 1) {
      const d1 = debtors[a]!;
      if (d1.remaining <= 0 || d1.remaining >= creditor.remaining) continue;
      for (let b = a + 1; b < debtors.length; b += 1) {
        const d2 = debtors[b]!;
        if (d2.remaining <= 0) continue;
        if (d1.remaining + d2.remaining === creditor.remaining) {
          pushTransfer(d1, creditor, d1.remaining);
          pushTransfer(d2, creditor, d2.remaining);
          matched = true;
          break;
        }
      }
    }
  }

  // Pass 2b: 3-party cancellation (1 debtor === c1 + c2)
  sortQueue(creditors);
  sortQueue(debtors);
  for (const debtor of debtors) {
    if (debtor.remaining <= 0) continue;
    let matched = false;
    for (let a = 0; a < creditors.length && !matched; a += 1) {
      const c1 = creditors[a]!;
      if (c1.remaining <= 0 || c1.remaining >= debtor.remaining) continue;
      for (let b = a + 1; b < creditors.length; b += 1) {
        const c2 = creditors[b]!;
        if (c2.remaining <= 0) continue;
        if (c1.remaining + c2.remaining === debtor.remaining) {
          pushTransfer(debtor, c1, c1.remaining);
          pushTransfer(debtor, c2, c2.remaining);
          matched = true;
          break;
        }
      }
    }
  }

  // Pass 3: deterministic greedy largest-creditor / largest-debtor matching
  const remCreditors = creditors.filter((c) => c.remaining > 0);
  const remDebtors = debtors.filter((d) => d.remaining > 0);
  sortQueue(remCreditors);
  sortQueue(remDebtors);

  let i = 0;
  let j = 0;
  while (i < remCreditors.length && j < remDebtors.length) {
    const creditor = remCreditors[i]!;
    const debtor = remDebtors[j]!;
    const amount = Math.min(creditor.remaining, debtor.remaining);
    pushTransfer(debtor, creditor, amount);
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
