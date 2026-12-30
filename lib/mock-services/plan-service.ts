import { rankPlansWithMaximinFairness } from "@/lib/fair-ranking";
import { canProxyPlanVote } from "@/lib/decision-policy";
import { buildPlanVoteSummaries } from "@/lib/db-services/plan-service";
import { DEMO_TRIP_PATH } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import type {
  FinalTripPlan,
  PlanList,
  PlanVoteItem,
  PlanVoteStance,
  PlanVoteSummary,
} from "@/types/trip";

export function getPlans(tripId: string, request?: Request): PlanList {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const state = getMockStore();
  const viewerId = request ? getRequestMemberId(request) : "";
  const rows = Object.entries(state.planVotes).flatMap(([planId, votes]) =>
    votes.map((vote) => ({
      planId,
      memberId: vote.memberId,
      stance: vote.stance,
      comment: vote.comment,
      actedByMemberId: vote.actedByMemberId,
      isProxy: vote.isProxy,
      updatedAt: vote.updatedAt,
    })),
  );
  const votesByPlanId = buildPlanVoteSummaries(
    state.plans.map((p) => p.id),
    rows,
    viewerId,
  );

  const fairRanking = rankPlansWithMaximinFairness({
    plans: state.plans,
    votesByPlanId,
    memberCount: state.workspace.members.length,
  });

  return {
    tripId,
    isDemo: true,
    plans: state.plans,
    nextPageAfterSelection: `${DEMO_TRIP_PATH}/plan`,
    votesByPlanId,
    fairRanking,
  };
}

export function voteOnMockPlan(params: {
  request: Request;
  tripId: string;
  planId: string;
  stance: PlanVoteStance;
  comment?: string;
  onBehalfOfMemberId?: string;
}): { vote: PlanVoteItem; summary: PlanVoteSummary } {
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
  const actor = state.workspace.members.find((m) => m.id === actorId);
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  const plan = state.plans.find((p) => p.id === params.planId);
  if (!plan) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该方案", "planId");
  }

  const targetMemberId = params.onBehalfOfMemberId?.trim() || actor.id;
  const isProxy = targetMemberId !== actor.id;
  if (isProxy) {
    if (!state.workspace.members.some((m) => m.id === targetMemberId)) {
      throw new MockServiceError(404, "MEMBER_NOT_FOUND", "目标成员不在当前旅行中");
    }
    const proxyCheck = canProxyPlanVote({
      plan,
      actorMemberId: actor.id,
      targetMemberId,
      memberPreferences: state.governance.memberPreferences,
    });
    if (!proxyCheck.allowed) {
      throw new MockServiceError(
        403,
        proxyCheck.sensitiveBlocked
          ? "DELEGATION_BLOCKED_SENSITIVE"
          : "FORBIDDEN",
        proxyCheck.reason ?? "无权代该成员表态",
      );
    }
  }

  const trimmedComment = params.comment?.trim() || null;
  if (params.stance === "reject" && !trimmedComment) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "选择无法接受时请填写一句话原因",
      "comment",
    );
  }

  const nowIso = new Date().toISOString();
  const existingVotes = (state.planVotes[params.planId] ?? []).filter(
    (v) => v.memberId !== targetMemberId,
  );
  const vote: PlanVoteItem = {
    memberId: targetMemberId,
    stance: params.stance,
    comment: trimmedComment,
    actedByMemberId: actor.id,
    isProxy,
    updatedAt: nowIso,
  };
  state.planVotes[params.planId] = [vote, ...existingVotes];

  const rows = state.planVotes[params.planId].map((v) => ({
    planId: params.planId,
    memberId: v.memberId,
    stance: v.stance,
    comment: v.comment,
    actedByMemberId: v.actedByMemberId,
    isProxy: v.isProxy,
    updatedAt: v.updatedAt,
  }));
  const summary = buildPlanVoteSummaries([params.planId], rows, actor.id)[
    params.planId
  ]!;
  return { vote, summary };
}

export function revokeMockPlanVote(params: {
  request: Request;
  tripId: string;
  planId: string;
  targetMemberId?: string;
}): { revokedMemberId: string; summary: PlanVoteSummary } {
  if (!isDemoTrip(params.tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }
  const state = getMockStore();
  const actorId = getRequestMemberId(params.request);
  const actor = state.workspace.members.find((m) => m.id === actorId);
  if (!actor) {
    throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  const plan = state.plans.find((p) => p.id === params.planId);
  if (!plan) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该方案", "planId");
  }
  const targetMemberId = params.targetMemberId?.trim() || actor.id;
  const currentVotes = state.planVotes[params.planId] ?? [];
  const existing = currentVotes.find((v) => v.memberId === targetMemberId);
  if (
    existing &&
    targetMemberId !== actor.id &&
    existing.actedByMemberId !== actor.id
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只能撤销本人或自己代投的表态",
    );
  }
  state.planVotes[params.planId] = currentVotes.filter(
    (v) => v.memberId !== targetMemberId,
  );
  const rows = state.planVotes[params.planId].map((v) => ({
    planId: params.planId,
    memberId: v.memberId,
    stance: v.stance,
    comment: v.comment,
    actedByMemberId: v.actedByMemberId,
    isProxy: v.isProxy,
    updatedAt: v.updatedAt,
  }));
  const summary = buildPlanVoteSummaries([params.planId], rows, actor.id)[
    params.planId
  ]!;
  return { revokedMemberId: targetMemberId, summary };
}

export function selectPlan(
  request: Request,
  tripId: string,
  planId: string,
  selectedByMemberId: string,
) {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const state = getMockStore();
  const requesterId = getRequestMemberId(request);

  if (requesterId !== selectedByMemberId) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "请求身份与方案发布人不一致",
      "selectedByMemberId",
    );
  }

  const requester = state.workspace.members.find(
    (member) => member.id === requesterId,
  );

  if (!requester || requester.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以选定并发布最终方案",
      "selectedByMemberId",
    );
  }

  const plan = state.plans.find((item) => item.id === planId);

  if (!plan) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该方案", "planId");
  }

  const unresolvedBlockingConflict = plan.blockingConflictIds.find(
    (conflictId) => {
      const conflict = state.workspace.consensus.conflicts.find(
        (item) => item.id === conflictId,
      );
      return conflict?.resolutionStatus !== "resolved";
    },
  );

  if (unresolvedBlockingConflict) {
    throw new MockServiceError(
      409,
      "UNRESOLVED_HARD_CONSTRAINT",
      "返程时间冲突尚未由相关成员确认",
      "conflicts",
    );
  }

  state.selectedPlanId = plan.id;
  state.workspace.trip.status = "confirmed";

  return {
    tripId,
    selectedPlanId: plan.id,
    status: "confirmed" as const,
    isDemo: true,
    nextPage: `${DEMO_TRIP_PATH}/plan`,
  };
}

export function getFinalPlan(tripId: string): FinalTripPlan {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const state = getMockStore();

  if (!state.selectedPlanId) {
    throw new MockServiceError(
      409,
      "PLAN_NOT_SELECTED",
      "请先选择并发布旅行方案",
      "selectedPlanId",
    );
  }

  const finalPlan = state.finalPlans[state.selectedPlanId];

  if (!finalPlan) {
    throw new MockServiceError(
      404,
      "PLAN_NOT_FOUND",
      "所选方案没有对应的最终行程",
      "selectedPlanId",
    );
  }

  return finalPlan;
}
