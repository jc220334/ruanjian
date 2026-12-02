import type {
  AgreedConsensusItem,
  ConflictItem,
  ConsensusBoard,
  ConstraintCard,
  Member,
  SignalPatchInput,
  TripStatus,
  UnknownItem,
  WorkspaceSignal,
} from "../schemas";
import { partitionMemberSignals } from "./consensus";
import { canMutateMemberSignal } from "./permissions";

export type ApplySignalPatchResult =
  | {
      ok: true;
      updatedSignal: WorkspaceSignal;
      signals: WorkspaceSignal[];
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

/**
 * Applies confirm / edit / reject patch to a WorkspaceSignal while enforcing
 * Role 2 membership/organizer permissions and hard-constraint protection.
 */
export function applySignalPatch(params: {
  signals: WorkspaceSignal[];
  signalId: string;
  patch: SignalPatchInput;
  actorMember: Pick<Member, "id" | "role">;
  tripStatus?: TripStatus;
  updatedAt?: string;
}): ApplySignalPatchResult {
  const index = params.signals.findIndex((s) => s.id === params.signalId);
  if (index === -1) {
    return {
      ok: false,
      code: "SIGNAL_NOT_FOUND",
      message: `找不到信号 ${params.signalId}`,
    };
  }

  const target = params.signals[index];
  const permission = canMutateMemberSignal({
    actorMember: params.actorMember,
    signal: target,
    patch: params.patch,
    tripStatus: params.tripStatus,
  });
  if (!permission.allowed) {
    return {
      ok: false,
      code: permission.code,
      message: permission.message,
    };
  }

  const nowIso =
    params.updatedAt ?? new Date().toISOString().replace("Z", "+00:00");
  let updatedSignal: WorkspaceSignal;

  switch (params.patch.action) {
    case "confirm":
      updatedSignal = {
        ...target,
        status: "confirmed",
        updatedAt: nowIso,
      };
      break;
    case "edit":
      updatedSignal = {
        ...target,
        content: params.patch.content,
        hardness: params.patch.hardness ?? target.hardness,
        status: "confirmed",
        source: {
          ...target.source,
          type: "user_correction",
          label: "成员修改",
          quote: params.patch.content,
        },
        updatedAt: nowIso,
      };
      break;
    case "reject":
      updatedSignal = {
        ...target,
        status: "rejected",
        source: {
          ...target.source,
          type: "user_correction",
          label: "成员否定",
          quote: params.patch.reason,
        },
        updatedAt: nowIso,
      };
      break;
  }

  const nextSignals = [...params.signals];
  nextSignals[index] = updatedSignal;

  return {
    ok: true,
    updatedSignal,
    signals: nextSignals,
  };
}

/**
 * Deterministically builds a ConstraintCard from current WorkspaceSignals & Unknowns.
 */
export function buildConstraintCard(params: {
  tripId: string;
  origin: string;
  startAt: string;
  endAt: string;
  signals: WorkspaceSignal[];
  unknowns: UnknownItem[];
  confirmedByOrganizer?: boolean;
  confirmedAt?: string | null;
}): ConstraintCard {
  const partitioned = partitionMemberSignals(params.signals);

  const hardConstraints = partitioned.confirmedHardConstraints.map((s) => ({
    signalId: s.id,
    memberId: s.memberId,
    content: s.content,
  }));

  const softPreferences = partitioned.confirmedSoftPreferences.map((s) => ({
    signalId: s.id,
    memberId: s.memberId,
    content: s.content,
  }));

  const combinedUnknowns: ConstraintCard["unknownItems"] = [
    ...params.unknowns.map((u) => ({
      id: u.id,
      question: u.question,
      affectedMemberIds: u.affectedMemberIds,
    })),
    ...partitioned.unknownSignals.map((s) => ({
      id: `unknown-from-${s.id}`,
      question: s.content,
      affectedMemberIds: s.memberId ? [s.memberId] : [],
    })),
  ];

  const summaryText = `从${params.origin}出发（${params.startAt} 至 ${params.endAt}），已确认 ${hardConstraints.length} 条硬约束、${softPreferences.length} 条偏好，待确认问题 ${combinedUnknowns.length} 项。`;

  return {
    tripId: params.tripId,
    summaryText,
    hardConstraints,
    softPreferences,
    unknownItems: combinedUnknowns,
    confirmedByOrganizer: params.confirmedByOrganizer ?? false,
    confirmedAt: params.confirmedAt ?? null,
  };
}

/**
 * Deterministically builds ConsensusBoard from WorkspaceSignals, Rule/Model Conflicts,
 * and UnknownItems, producing both v0.1 string `agreed` and member-attributed `agreedItems`.
 */
export function buildConsensusBoard(params: {
  signals: WorkspaceSignal[];
  conflicts: ConflictItem[];
  unknowns: UnknownItem[];
}): ConsensusBoard {
  const partitioned = partitionMemberSignals(params.signals);

  const positivePreferences = partitioned.confirmedSoftPreferences.filter(
    (s) =>
      s.polarity !== "negative" &&
      !/不想|不接受|避免|尽量别|忌讳/.test(s.content),
  );

  const agreedMap = new Map<string, Set<string>>();
  for (const sig of positivePreferences) {
    const key = sig.content.trim();
    const membersSet = agreedMap.get(key) ?? new Set<string>();
    if (sig.memberId) {
      membersSet.add(sig.memberId);
    }
    agreedMap.set(key, membersSet);
  }

  const agreedItems: AgreedConsensusItem[] = Array.from(agreedMap.entries()).map(
    ([text, memberIdsSet]) => ({
      text,
      memberIds: Array.from(memberIdsSet),
    }),
  );

  const boardUnknowns: UnknownItem[] = [
    ...params.unknowns,
    ...partitioned.unknownSignals.map((s) => ({
      id: `unknown-${s.id}`,
      question: s.content,
      affectedMemberIds: s.memberId ? [s.memberId] : [],
    })),
  ];

  return {
    agreed: agreedItems.map((item) => item.text),
    agreedItems,
    conflicts: params.conflicts,
    unknowns: boardUnknowns,
  };
}
