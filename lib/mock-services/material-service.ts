import {
  applyConfirmedMaterialsToWorkspace,
  type MaterialApplyInput,
  type MaterialApplyResult,
  type Member,
} from "@/ai";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockMembers,
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";

function errorStatus(code: string): number {
  if (code === "FORBIDDEN") return 403;
  if (
    code === "MATERIAL_APPLY_CONFLICT" ||
    code === "UNRESOLVED_HARD_CONSTRAINT" ||
    code === "TRIP_COMPLETED_LOCKED"
  ) {
    return 409;
  }
  if (code === "TRIP_NOT_FOUND") return 404;
  return 400;
}

function toMember(
  member: ReturnType<typeof getMockMembers>[number],
): Member {
  return {
    id: member.id,
    name: member.name,
    role: member.role,
    maxBudgetCents: member.maxBudgetCents ?? null,
  };
}

export function applyMockMaterialDecisions(params: {
  request: Request;
  tripId: string;
  input: MaterialApplyInput;
}): MaterialApplyResult {
  if (!isDemoTrip(params.tripId)) {
    throw new MockServiceError(
      404,
      "TRIP_NOT_FOUND",
      "找不到该旅行",
      "tripId",
    );
  }

  const state = getMockStore();
  const actorId = getRequestMemberId(params.request);
  const actor = state.workspace.members.find(
    (member) => member.id === actorId,
  );
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }

  const members = getMockMembers();
  const latestSignalUpdate = state.workspace.signals
    .map((signal) => signal.updatedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  const lastWorkspaceUpdatedAt = [
    state.materialApplication.lastUpdatedAt,
    latestSignalUpdate,
  ]
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? new Date().toISOString();
  const nowIso = new Date().toISOString();
  const outcome = applyConfirmedMaterialsToWorkspace({
    tripId: params.tripId,
    tripStatus: state.workspace.trip.status,
    actorMember: { id: actor.id, role: actor.role },
    members: members.map(toMember),
    existingSignals: state.workspace.signals,
    existingConflicts: state.workspace.consensus.conflicts,
    existingUnknowns: state.workspace.consensus.unknowns,
    previousIdempotencyKeys: new Set(
      state.materialApplication.idempotencyKeys,
    ),
    lastWorkspaceUpdatedAt,
    input: params.input,
    nowIso,
  });

  if (!outcome.ok) {
    throw new MockServiceError(
      errorStatus(outcome.code),
      outcome.code,
      outcome.message,
    );
  }

  state.workspace.signals = outcome.result.updatedSignals;
  state.workspace.consensus = outcome.result.consensus;
  for (const budget of outcome.result.updatedMemberBudgets) {
    state.memberBudgets[budget.memberId] = budget.maxBudgetCents;
  }
  state.workspace.members = state.workspace.members.map((member) => ({
    ...member,
    budgetStatus:
      state.memberBudgets[member.id] == null ? "not_shared" : "within",
  }));
  state.materialApplication = {
    idempotencyKeys: Array.from(
      new Set([
        ...state.materialApplication.idempotencyKeys,
        params.input.idempotencyKey,
      ]),
    ).slice(-100),
    lastUpdatedAt: outcome.result.lastUpdatedAt,
  };

  return {
    ...outcome.result,
    updatedMemberBudgets: outcome.result.updatedMemberBudgets.filter(
      (item) => item.memberId === actor.id,
    ),
  };
}
