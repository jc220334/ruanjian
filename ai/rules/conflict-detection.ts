import type {
  ConflictItem,
  CostItem,
  Member,
  TravelBranch,
  WorkspaceSignal,
} from "../schemas";
import {
  intersectAvailabilityWindows,
  type AvailabilityWindow,
} from "./consensus";
import { computeCostLedger } from "./cost-ledger";
import { evaluateHomeArrivalConstraint, parseZonedTimestamp } from "./time";

export type MemberReturnDeadlineSpec = {
  memberId: string;
  /** Must arrive home before this ISO-8601-with-offset timestamp */
  latestHomeArriveAt?: string;
  /** Cannot depart destination earlier than this ISO-8601-with-offset timestamp */
  earliestReturnDepartAt?: string;
  /** Buffer in minutes from hub arrival to reaching home */
  transferAndHomeMinutes?: number;
  sourceSignalId?: string;
};

export type DetectConflictsInput = {
  members: Member[];
  signals?: WorkspaceSignal[];
  availabilityWindows?: AvailabilityWindow[];
  returnDeadlines?: MemberReturnDeadlineSpec[];
  returnBranches?: TravelBranch[];
  sharedReturnStationArriveAt?: string;
  costItems?: CostItem[];
  teamBudgetMaxCents?: number | null;
  mustTravelTogether?: boolean;
};

/**
 * Deterministically derives concrete blocking/warning conflicts from availability,
 * home arrival deadlines + transfer buffers, budget limits, and co-travel rules.
 * Every emitted item carries `detectedBy: "rule"` and a machine-readable `reasonCode`.
 */
export function detectDeterministicConflicts(
  input: DetectConflictsInput,
): ConflictItem[] {
  const conflicts: ConflictItem[] = [];
  const memberNameById = new Map(input.members.map((m) => [m.id, m.name]));

  // 1. Disjoint availability intersection
  if (input.availabilityWindows && input.availabilityWindows.length >= 2) {
    const intersection = intersectAvailabilityWindows(input.availabilityWindows);
    if (intersection.hasConflict) {
      conflicts.push({
        id: "rule-conflict-availability-intersection",
        severity: "blocking",
        detectedBy: "rule",
        reasonCode: "TIME_WINDOW_NO_INTERSECTION",
        title: "成员共同可用时间窗无交集",
        description:
          "全部成员填写的起止可用时间不存在共同交集，需协调出发/返程时间或拆分个人分支。",
        memberIds: Array.from(
          new Set(input.availabilityWindows.map((w) => w.memberId)),
        ),
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      });
    }
  }

  // 2. Return deadline vs earliest-depart mutual exclusion & branch home arrival verification
  const returnSpecs = input.returnDeadlines ?? [];
  const returnBranches = (input.returnBranches ?? []).filter(
    (b) => b.kind === "return_transport",
  );

  // Check pairwise return-by vs return-after conflicts
  const earlyDeadlines = returnSpecs.filter((s) => s.latestHomeArriveAt);
  const lateDeparts = returnSpecs.filter((s) => s.earliestReturnDepartAt);

  for (const early of earlyDeadlines) {
    for (const late of lateDeparts) {
      if (early.memberId === late.memberId) {
        continue;
      }
      const deadlineParsed = parseZonedTimestamp(early.latestHomeArriveAt!);
      const earliestDepartParsed = parseZonedTimestamp(
        late.earliestReturnDepartAt!,
      );
      if (earliestDepartParsed.epochMs >= deadlineParsed.epochMs) {
        const earlyName = memberNameById.get(early.memberId) ?? early.memberId;
        const lateName = memberNameById.get(late.memberId) ?? late.memberId;
        const coveredBySeparateBranches =
          returnBranches.some((b) => b.participantIds.includes(early.memberId)) &&
          returnBranches.some((b) => b.participantIds.includes(late.memberId));

        conflicts.push({
          id: `rule-conflict-return-${early.memberId}-${late.memberId}`,
          severity: "blocking",
          detectedBy: "rule",
          reasonCode: "RETURN_TIME_SPLIT_REQUIRED",
          title: "返程时间冲突",
          description: coveredBySeparateBranches
            ? `${earlyName} 与 ${lateName} 返程硬约束互斥，已拆分个人返程分支，仍需受影响成员确认。`
            : `${earlyName} 要求 ${early.latestHomeArriveAt} 前到家，${lateName} 最早 ${late.earliestReturnDepartAt} 才可返程，无法搭乘同一班次。`,
          memberIds: [early.memberId, late.memberId],
          signalIds: [early.sourceSignalId, late.sourceSignalId].filter(
            (id): id is string => Boolean(id),
          ),
          resolutionStatus: "unresolved",
          confirmedByMemberIds: [],
          declinedByMemberIds: [],
        });
      }
    }
  }

  // Verify actual assigned return branch or shared return arrives home in time (arrival + commute buffer)
  for (const spec of earlyDeadlines) {
    const branch = returnBranches.find((b) =>
      b.participantIds.includes(spec.memberId),
    );
    const stationArriveAt = branch?.endAt ?? input.sharedReturnStationArriveAt;
    if (!stationArriveAt) {
      continue;
    }

    const arrivalEval = evaluateHomeArrivalConstraint({
      stationArriveAt,
      transferAndHomeMinutes: spec.transferAndHomeMinutes ?? 25,
      homeDeadlineAt: spec.latestHomeArriveAt!,
    });

    if (!arrivalEval.met) {
      const name = memberNameById.get(spec.memberId) ?? spec.memberId;
      conflicts.push({
        id: `rule-conflict-deadline-${spec.memberId}`,
        severity: "blocking",
        detectedBy: "rule",
        reasonCode: "RETURN_DEADLINE_EXCEEDED",
        title: `${name} 返程到家时间超出硬约束`,
        description: `按班次到站时间结合市内通勤计算，预计 ${arrivalEval.estimatedHomeArrivalAt} 到家，超出截止时间 ${arrivalEval.deadlineAt}（超时 ${Math.abs(arrivalEval.marginMinutes)} 分钟）。`,
        memberIds: [spec.memberId],
        signalIds: spec.sourceSignalId ? [spec.sourceSignalId] : undefined,
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      });
    }
  }

  // 3. Always-together co-travel constraint vs return branches
  if (input.mustTravelTogether && returnBranches.length > 0) {
    const splitMembers = Array.from(
      new Set(
        returnBranches
          .filter((b) => b.participantIds.length < input.members.length)
          .flatMap((b) => b.participantIds),
      ),
    );
    if (splitMembers.length > 0) {
      conflicts.push({
        id: "rule-conflict-cotravel-vs-branch",
        severity: "blocking",
        detectedBy: "rule",
        reasonCode: "COTRAVEL_SPLIT_CONFLICT",
        title: "必须全程同行要求与返程分支冲突",
        description:
          "当前旅行设置了全程同行（mustTravelTogether=true），与成员分批返程分支存在互斥。",
        memberIds: splitMembers,
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      });
    }
  }

  // 4. Individual & team budget ceilings (without leaking private amounts)
  if (input.costItems && input.costItems.length > 0) {
    const ledger = computeCostLedger({
      members: input.members,
      costItems: input.costItems,
      teamBudgetMaxCents: input.teamBudgetMaxCents,
    });
    for (const memberId of ledger.overBudgetMemberIds) {
      const name = memberNameById.get(memberId) ?? memberId;
      conflicts.push({
        id: `rule-conflict-budget-${memberId}`,
        severity: "blocking",
        detectedBy: "rule",
        reasonCode: "MEMBER_BUDGET_EXCEEDED",
        title: `${name} 超出个人预算上限`,
        description: `${name} 在当前费用分摊方案下状态为 over，需改选更低花费分支或调整方案（个人具体预算金额保密）。`,
        memberIds: [memberId],
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      });
    }
    if (!ledger.withinTeamBudget) {
      conflicts.push({
        id: "rule-conflict-team-budget",
        severity: "blocking",
        detectedBy: "rule",
        reasonCode: "TEAM_BUDGET_EXCEEDED",
        title: "团队总费用超出团队预算上限",
        description: `当前方案团队总费用 (${ledger.totals.teamTotalCents} 分) 超出设定上限。`,
        memberIds: input.members.map((m) => m.id),
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      });
    }
  }

  return conflicts;
}

function conflictSignature(conflict: ConflictItem): string {
  const sortedMembers = [...conflict.memberIds].sort().join(",");
  const topic =
    conflict.reasonCode === "RETURN_TIME_SPLIT_REQUIRED" ||
    (!conflict.reasonCode && /返程/.test(conflict.title))
      ? "return_time"
      : conflict.reasonCode ?? conflict.title;
  return `${sortedMembers}|${topic}`;
}

/**
 * Merges deterministic rule-based conflicts with optional AI model conflicts,
 * giving precedence to rule-based conflicts while deduplicating overlaps.
 */
export function mergeAndDeduplicateConflicts(
  ruleConflicts: ConflictItem[],
  modelConflicts: ConflictItem[],
): ConflictItem[] {
  const seen = new Map<string, ConflictItem>();

  for (const ruleItem of ruleConflicts) {
    const normalized: ConflictItem = {
      ...ruleItem,
      detectedBy: "rule",
    };
    seen.set(conflictSignature(normalized), normalized);
  }

  for (const modelItem of modelConflicts) {
    const normalized: ConflictItem = {
      ...modelItem,
      detectedBy: modelItem.detectedBy ?? "model",
    };
    const sig = conflictSignature(normalized);
    if (!seen.has(sig)) {
      seen.set(sig, normalized);
    }
  }

  return Array.from(seen.values());
}
