import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import type {
  ConflictDecision,
  ConsensusConflict,
} from "@/types/trip";

export function confirmConflict(
  request: Request,
  tripId: string,
  conflictId: string,
  memberId: string,
  decision: ConflictDecision,
): ConsensusConflict {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const requesterId = getRequestMemberId(request);

  if (requesterId !== memberId) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "不能代替其他成员确认冲突",
      "memberId",
    );
  }

  const state = getMockStore();
  const conflict = state.workspace.consensus.conflicts.find(
    (item) => item.id === conflictId,
  );

  if (!conflict) {
    throw new MockServiceError(
      404,
      "CONFLICT_NOT_FOUND",
      "找不到该冲突",
      "conflictId",
    );
  }

  if (!conflict.memberIds.includes(memberId)) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "该成员不在冲突影响范围内",
      "memberId",
    );
  }

  if (decision === "decline") {
    conflict.declinedByMemberIds = Array.from(
      new Set([...conflict.declinedByMemberIds, memberId]),
    );
    conflict.confirmedByMemberIds = conflict.confirmedByMemberIds.filter(
      (id) => id !== memberId,
    );
  } else {
    conflict.declinedByMemberIds = conflict.declinedByMemberIds.filter(
      (id) => id !== memberId,
    );
    conflict.confirmedByMemberIds = Array.from(
      new Set([...conflict.confirmedByMemberIds, memberId]),
    );
  }

  if (conflict.declinedByMemberIds.length > 0) {
    conflict.resolutionStatus = "declined";
  } else if (
    conflict.memberIds.length > 0 &&
    conflict.memberIds.every((id) =>
      conflict.confirmedByMemberIds.includes(id),
    )
  ) {
    conflict.resolutionStatus = "resolved";
  } else if (conflict.confirmedByMemberIds.length > 0) {
    conflict.resolutionStatus = "partially_resolved";
  } else {
    conflict.resolutionStatus = "unresolved";
  }

  return conflict;
}
