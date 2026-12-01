import type {
  ApiErrorCode,
  ConflictItem,
  DraftPlan,
  Member,
  TripStatus,
  WorkspaceSignal,
} from "../schemas";
import { parseZonedTimestamp } from "./time";

export type PartitionedSignals = {
  confirmedHardConstraints: WorkspaceSignal[];
  confirmedSoftPreferences: WorkspaceSignal[];
  minorityObjections: WorkspaceSignal[];
  pendingSignals: WorkspaceSignal[];
  unknownSignals: WorkspaceSignal[];
  rejectedSignals: WorkspaceSignal[];
};

/**
 * Partitions workspace signals according to ROLE_A_CONFIRMATION Sec 2 & README Sec 7.4:
 * - Rejected signals are excluded from active constraints and conflict evaluation.
 * - Pending and unknown signals are retained separately without inferring approval.
 * - Confirmed hard constraints form a full-member union.
 */
export function partitionMemberSignals(
  signals: WorkspaceSignal[],
): PartitionedSignals {
  const confirmedHardConstraints: WorkspaceSignal[] = [];
  const confirmedSoftPreferences: WorkspaceSignal[] = [];
  const minorityObjections: WorkspaceSignal[] = [];
  const pendingSignals: WorkspaceSignal[] = [];
  const unknownSignals: WorkspaceSignal[] = [];
  const rejectedSignals: WorkspaceSignal[] = [];

  for (const signal of signals) {
    if (signal.status === "rejected") {
      rejectedSignals.push(signal);
      continue;
    }
    if (signal.hardness === "unknown") {
      unknownSignals.push(signal);
      continue;
    }
    if (signal.status === "pending") {
      pendingSignals.push(signal);
      continue;
    }
    if (signal.hardness === "hard" || signal.kind === "hard_constraint") {
      confirmedHardConstraints.push(signal);
      continue;
    }
    confirmedSoftPreferences.push(signal);
    if (
      signal.polarity === "negative" ||
      /不想|不接受|避免|尽量别|忌讳/.test(signal.content)
    ) {
      minorityObjections.push(signal);
    }
  }

  return {
    confirmedHardConstraints,
    confirmedSoftPreferences,
    minorityObjections,
    pendingSignals,
    unknownSignals,
    rejectedSignals,
  };
}

export type AvailabilityWindow = {
  memberId: string;
  startAt: string;
  endAt: string;
};

export type AvailabilityIntersectionResult = {
  sharedWindow: { startAt: string; endAt: string } | null;
  hasConflict: boolean;
};

/**
 * Computes the common availability intersection window across all member windows
 * using strict timezone-aware epoch parsing.
 * An empty intersection indicates a schedule conflict requiring trunk + branch split.
 */
export function intersectAvailabilityWindows(
  windows: AvailabilityWindow[],
): AvailabilityIntersectionResult {
  if (windows.length === 0) {
    return { sharedWindow: null, hasConflict: false };
  }

  let latestStartMs = -Infinity;
  let latestStartIso = windows[0].startAt;
  let earliestEndMs = Infinity;
  let earliestEndIso = windows[0].endAt;

  for (const win of windows) {
    const start = parseZonedTimestamp(win.startAt);
    const end = parseZonedTimestamp(win.endAt);
    if (end.epochMs <= start.epochMs) {
      throw new Error(
        `INVALID_DATE_RANGE: 成员 ${win.memberId} 的可用结束时间必须晚于开始时间`,
      );
    }
    if (start.epochMs > latestStartMs) {
      latestStartMs = start.epochMs;
      latestStartIso = start.iso;
    }
    if (end.epochMs < earliestEndMs) {
      earliestEndMs = end.epochMs;
      earliestEndIso = end.iso;
    }
  }

  if (latestStartMs >= earliestEndMs) {
    return { sharedWindow: null, hasConflict: true };
  }

  return {
    sharedWindow: { startAt: latestStartIso, endAt: earliestEndIso },
    hasConflict: false,
  };
}

/**
 * Checks whether a conflict is resolved per API_CONTRACT v0.3 & ROLE_A_CONFIRMATION Sec 4:
 * - `unresolved`, `partially_resolved`, and `declined` remain unresolved / blocking;
 * - `resolved` clears the conflict once no affected member has declined and either
 *   all affected members in `conflict.memberIds` accepted or the underlying hard
 *   constraint was retracted/relaxed (`confirmedByMemberIds` empty).
 */
export function isConflictResolved(conflict: ConflictItem): boolean {
  if (conflict.resolutionStatus !== "resolved") {
    return false;
  }
  if (
    conflict.declinedByMemberIds &&
    conflict.declinedByMemberIds.length > 0
  ) {
    return false;
  }
  if (conflict.confirmedByMemberIds.length > 0) {
    const confirmed = new Set(conflict.confirmedByMemberIds);
    return conflict.memberIds.every((memberId) => confirmed.has(memberId));
  }
  return true;
}

export type PlanSelectionCheckResult =
  | {
      allowed: true;
      unresolvedWarningConflicts: ConflictItem[];
    }
  | {
      allowed: false;
      code: ApiErrorCode;
      message: string;
      unresolvedBlockingConflicts: ConflictItem[];
    };

/**
 * Enforces organizer-only final selection/publishing, explicit user confirmation,
 * non-completed lock state, and blocking hard-constraint conflict checks.
 */
export function canSelectAndPublishPlan(params: {
  actorMember: Member;
  plan: DraftPlan;
  conflicts: ConflictItem[];
  userConfirmed: boolean;
  tripStatus?: TripStatus;
  overBudgetMemberIds?: string[];
}): PlanSelectionCheckResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止再次选择或发布新方案版本",
      unresolvedBlockingConflicts: [],
    };
  }

  if (!params.userConfirmed) {
    return {
      allowed: false,
      code: "USER_CONFIRMATION_REQUIRED",
      message: "选择或发布最终方案前必须经过用户明确确认",
      unresolvedBlockingConflicts: [],
    };
  }

  if (params.actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "仅发起人（organizer）有权选定并发布最终旅行方案",
      unresolvedBlockingConflicts: [],
    };
  }

  if (params.plan.hardConstraintStatus === "failed") {
    return {
      allowed: false,
      code: "UNRESOLVED_HARD_CONSTRAINT",
      message: "当前方案违反成员已确认的硬约束，禁止选定",
      unresolvedBlockingConflicts: params.conflicts.filter(
        (c) => c.severity === "blocking" && !isConflictResolved(c),
      ),
    };
  }

  const unresolvedBlockingConflicts = params.conflicts.filter(
    (c) => c.severity === "blocking" && !isConflictResolved(c),
  );

  if (unresolvedBlockingConflicts.length > 0) {
    return {
      allowed: false,
      code: "UNRESOLVED_HARD_CONSTRAINT",
      message: "存在尚未由受影响成员确认分支或放宽的阻塞级硬约束冲突",
      unresolvedBlockingConflicts,
    };
  }

  if (params.plan.hardConstraintStatus === "needs_confirmation") {
    const hasConfirmedBlockingResolution = params.conflicts.some(
      (c) => c.severity === "blocking" && isConflictResolved(c),
    );
    if (!hasConfirmedBlockingResolution) {
      return {
        allowed: false,
        code: "UNRESOLVED_HARD_CONSTRAINT",
        message: "方案仍处于 needs_confirmation 状态，缺少对应的已确认冲突解决凭证",
        unresolvedBlockingConflicts: [],
      };
    }
  }

  if (params.overBudgetMemberIds && params.overBudgetMemberIds.length > 0) {
    return {
      allowed: false,
      code: "INVALID_BUDGET",
      message: `存在超出个人预算上限的成员 (${params.overBudgetMemberIds.join(", ")})，需先协商分支或调整方案`,
      unresolvedBlockingConflicts: [],
    };
  }

  const unresolvedWarningConflicts = params.conflicts.filter(
    (c) => c.severity === "warning" && !isConflictResolved(c),
  );

  return {
    allowed: true,
    unresolvedWarningConflicts,
  };
}
