import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import type {
  MemberSignal,
  UpdateSignalInput,
} from "@/types/trip";

export function updateSignal(
  request: Request,
  tripId: string,
  signalId: string,
  input: UpdateSignalInput,
): MemberSignal {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const state = getMockStore();
  const signal = state.workspace.signals.find((item) => item.id === signalId);

  if (!signal) {
    throw new MockServiceError(
      404,
      "SIGNAL_NOT_FOUND",
      "找不到这条约束",
      "signalId",
    );
  }

  const requesterId = getRequestMemberId(request);
  const requester = state.workspace.members.find(
    (member) => member.id === requesterId,
  );

  if (!requester) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }

  if (signal.memberId !== requesterId) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      requester.role === "organizer"
        ? "发起人不能静默修改他人的信号或硬约束"
        : "只能修改与自己相关的信号",
    );
  }

  if (input.action === "edit" && !input.content?.trim()) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "修改信号时必须提供内容",
      "content",
    );
  }

  const now = new Date().toISOString();

  if (input.action === "confirm") {
    signal.status = "confirmed";
  }

  if (input.action === "edit") {
    signal.content = input.content!.trim();
    if (input.hardness) {
      signal.hardness = input.hardness;
    }
    signal.status = "confirmed";
    signal.source = {
      type: "user_correction",
      label: "成员修改",
      quote: input.content,
    };
  }

  if (input.action === "reject") {
    signal.status = "rejected";
    signal.source = {
      type: "user_correction",
      label: "成员否定",
      quote: input.reason,
    };

    const relatedConflict = state.workspace.consensus.conflicts.find(
      (conflict) => conflict.id === "conflict-return-time",
    );

    if (
      relatedConflict &&
      ["signal-hard-arrival", "signal-late-return"].includes(signal.id)
    ) {
      relatedConflict.resolutionStatus = "resolved";
    }
  }

  signal.updatedAt = now;
  return signal;
}
