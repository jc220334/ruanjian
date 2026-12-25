import type {
  FinalTripPlan,
  TravelBranch,
  TravelSegment,
} from "@/types/trip";

export type SegmentDiffEntry = {
  id: string;
  title: string;
  kind: "added" | "removed" | "modified";
  before?: TravelSegment;
  after?: TravelSegment;
  fieldsChanged: string[];
};

export type BranchDiffEntry = {
  id: string;
  title: string;
  kind: "added" | "removed" | "modified";
  before?: TravelBranch;
  after?: TravelBranch;
  fieldsChanged: string[];
};

export type MemberCostDiffEntry = {
  memberId: string;
  beforeCents: number;
  afterCents: number;
  deltaCents: number;
};

export type PlanVersionDiff = {
  baseVersion: number;
  targetVersion: number;
  segmentChanges: SegmentDiffEntry[];
  branchChanges: BranchDiffEntry[];
  memberCostDiffs: MemberCostDiffEntry[];
  teamBeforeCents: number;
  teamAfterCents: number;
  teamDeltaCents: number;
  summaryLines: string[];
};

function compareSegments(
  before: TravelSegment,
  after: TravelSegment,
): string[] {
  const changed: string[] = [];
  if (before.title !== after.title) changed.push("名称");
  if (before.startAt !== after.startAt || before.endAt !== after.endAt) {
    changed.push("时间段");
  }
  if (before.location !== after.location) changed.push("地点");
  if (before.status !== after.status) changed.push("状态");
  if (
    [...before.participantIds].sort().join(",") !==
    [...after.participantIds].sort().join(",")
  ) {
    changed.push("参与成员");
  }
  return changed;
}

function compareBranches(before: TravelBranch, after: TravelBranch): string[] {
  const changed: string[] = [];
  if (before.title !== after.title) changed.push("名称");
  if (before.startAt !== after.startAt || before.endAt !== after.endAt) {
    changed.push("时间段");
  }
  if (before.detail !== after.detail) changed.push("详情");
  if (before.status !== after.status) changed.push("状态");
  if (
    [...before.participantIds].sort().join(",") !==
    [...after.participantIds].sort().join(",")
  ) {
    changed.push("成员");
  }
  return changed;
}

export function diffPlanVersions(
  base: FinalTripPlan,
  target: FinalTripPlan,
): PlanVersionDiff {
  const baseSegMap = new Map(base.sharedSegments.map((s) => [s.id, s]));
  const targetSegMap = new Map(target.sharedSegments.map((s) => [s.id, s]));
  const segmentChanges: SegmentDiffEntry[] = [];

  for (const seg of base.sharedSegments) {
    const next = targetSegMap.get(seg.id);
    if (!next) {
      segmentChanges.push({
        id: seg.id,
        title: seg.title,
        kind: "removed",
        before: seg,
        fieldsChanged: ["已移除"],
      });
    } else {
      const fieldsChanged = compareSegments(seg, next);
      if (fieldsChanged.length > 0) {
        segmentChanges.push({
          id: seg.id,
          title: next.title,
          kind: "modified",
          before: seg,
          after: next,
          fieldsChanged,
        });
      }
    }
  }
  for (const seg of target.sharedSegments) {
    if (!baseSegMap.has(seg.id)) {
      segmentChanges.push({
        id: seg.id,
        title: seg.title,
        kind: "added",
        after: seg,
        fieldsChanged: ["新增"],
      });
    }
  }

  const baseBranchMap = new Map(base.branches.map((b) => [b.id, b]));
  const targetBranchMap = new Map(target.branches.map((b) => [b.id, b]));
  const branchChanges: BranchDiffEntry[] = [];

  for (const br of base.branches) {
    const next = targetBranchMap.get(br.id);
    if (!next) {
      branchChanges.push({
        id: br.id,
        title: br.title,
        kind: "removed",
        before: br,
        fieldsChanged: ["已移除"],
      });
    } else {
      const fieldsChanged = compareBranches(br, next);
      if (fieldsChanged.length > 0) {
        branchChanges.push({
          id: br.id,
          title: next.title,
          kind: "modified",
          before: br,
          after: next,
          fieldsChanged,
        });
      }
    }
  }
  for (const br of target.branches) {
    if (!baseBranchMap.has(br.id)) {
      branchChanges.push({
        id: br.id,
        title: br.title,
        kind: "added",
        after: br,
        fieldsChanged: ["新增"],
      });
    }
  }

  const beforeMemberMap = new Map(
    base.totals.memberTotals.map((m) => [m.memberId, m.costCents]),
  );
  const afterMemberMap = new Map(
    target.totals.memberTotals.map((m) => [m.memberId, m.costCents]),
  );
  const allMemberIds = Array.from(
    new Set([...beforeMemberMap.keys(), ...afterMemberMap.keys()]),
  );
  const memberCostDiffs: MemberCostDiffEntry[] = allMemberIds
    .map((memberId) => {
      const beforeCents = beforeMemberMap.get(memberId) ?? 0;
      const afterCents = afterMemberMap.get(memberId) ?? 0;
      return {
        memberId,
        beforeCents,
        afterCents,
        deltaCents: afterCents - beforeCents,
      };
    })
    .filter((entry) => entry.deltaCents !== 0);

  const teamBeforeCents = base.totals.teamTotalCents;
  const teamAfterCents = target.totals.teamTotalCents;
  const teamDeltaCents = teamAfterCents - teamBeforeCents;

  const summaryLines: string[] = [];
  if (segmentChanges.length > 0) {
    summaryLines.push(`共同行程变动 ${segmentChanges.length} 项`);
  }
  if (branchChanges.length > 0) {
    summaryLines.push(`个人分支变动 ${branchChanges.length} 项`);
  }
  if (teamDeltaCents !== 0) {
    const sign = teamDeltaCents > 0 ? "+" : "-";
    summaryLines.push(
      `团队总费用 ${sign}¥${(Math.abs(teamDeltaCents) / 100).toFixed(2)}`,
    );
  }
  if (summaryLines.length === 0) {
    summaryLines.push("两版核心时间轴与费用保持一致");
  }

  return {
    baseVersion: base.version,
    targetVersion: target.version,
    segmentChanges,
    branchChanges,
    memberCostDiffs,
    teamBeforeCents,
    teamAfterCents,
    teamDeltaCents,
    summaryLines,
  };
}
