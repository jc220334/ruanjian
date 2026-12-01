import { DEMO_TRIP_PATH } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import type { FinalTripPlan, PlanList } from "@/types/trip";

export function getPlans(tripId: string): PlanList {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const state = getMockStore();

  return {
    tripId,
    isDemo: true,
    plans: state.plans,
    nextPageAfterSelection: `${DEMO_TRIP_PATH}/plan`,
  };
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
