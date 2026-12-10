import type { Member as PrismaMember } from "@prisma/client";

import {
  DraftPlanSchema,
  finalizeCandidatePlan,
  type ConflictItem,
  type FinalizePlanResult,
  type Member,
  type TripPlan,
  type TripStatus,
} from "@/ai";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { getDatabaseWorkspace } from "@/lib/db-services/trip-service";
import { MockServiceError } from "@/lib/mock-services/errors";

function parsePlanPayload(raw: string, planId: string) {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new MockServiceError(
      500,
      "INTERNAL_ERROR",
      `候选方案数据损坏：${planId}`,
    );
  }
  const parsed = DraftPlanSchema.safeParse(value);
  if (!parsed.success) {
    throw new MockServiceError(
      409,
      "FINALIZATION_FAILED",
      `候选方案未通过结构校验：${parsed.error.issues[0]?.message ?? "未知错误"}`,
    );
  }
  return parsed.data;
}

function toMember(member: PrismaMember): Member {
  return {
    id: member.id,
    name: member.name,
    role: member.role === "organizer" ? "organizer" : "member",
    maxBudgetCents: member.maxBudget,
  };
}

function finalizationError(result: Extract<FinalizePlanResult, { ok: false }>) {
  const status =
    result.code === "INVALID_REQUEST" ||
    result.code === "INVALID_DATE_RANGE" ||
    result.code === "INVALID_BUDGET"
      ? 400
      : result.code === "TRIP_COMPLETED_LOCKED" ||
          result.code === "UNRESOLVED_HARD_CONSTRAINT" ||
          result.code === "QUOTE_EXPIRED"
        ? 409
        : 422;
  return new MockServiceError(status, result.code, result.message);
}

export type SavedFinalPlanResult = {
  ok: true;
  savedToPlan: true;
  autoPublished: false;
  finalPlan: TripPlan;
  publishable: boolean;
  blockingConflictIds: string[];
  confirmationSummary: Extract<
    FinalizePlanResult,
    { ok: true }
  >["confirmationSummary"];
};

/**
 * Converts a saved candidate plan into a validated final itinerary and stores it
 * on Plan.finalPayloadJson. This operation never publishes a version.
 */
export async function finalizeDatabasePlan(params: {
  request: Request;
  tripId: string;
  planId: string;
  baseVersion?: number;
}): Promise<SavedFinalPlanResult> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  const workspace = await getDatabaseWorkspace(
    params.request,
    params.tripId,
  );

  if (
    params.baseVersion !== undefined &&
    workspace.sharedState.currentVersion !== params.baseVersion
  ) {
    throw new MockServiceError(
      409,
      "VERSION_CONFLICT",
      "方案已被更新，请加载最新版本后重试",
      "baseVersion",
    );
  }

  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: { members: { orderBy: { createdAt: "asc" } } },
  });
  if (!trip) {
    throw new MockServiceError(
      404,
      "TRIP_NOT_FOUND",
      "找不到该旅行",
      "tripId",
    );
  }

  const plan = await prisma.plan.findFirst({
    where: { id: params.planId, tripId: params.tripId },
  });
  if (!plan) {
    throw new MockServiceError(
      404,
      "PLAN_NOT_FOUND",
      "找不到该候选方案",
      "planId",
    );
  }

  const candidatePlan = parsePlanPayload(plan.payloadJson, plan.id);
  const conflicts = workspace.consensus.conflicts satisfies ConflictItem[];

  const finalized = finalizeCandidatePlan({
    tripId: params.tripId,
    candidatePlan,
    members: trip.members.map(toMember),
    startAt: trip.startAt.toISOString(),
    endAt: trip.endAt.toISOString(),
    conflicts,
    currentVersion: trip.currentVersion,
    tripStatus: trip.status as TripStatus,
    viewerMemberId: context.member.id,
    isDemo: false,
    nowIso: new Date().toISOString(),
  });

  if (!finalized.ok) {
    throw finalizationError(finalized);
  }

  await prisma.plan.update({
    where: { id: plan.id },
    data: {
      finalPayloadJson: JSON.stringify(finalized.finalPlan),
    },
  });

  return {
    ok: true,
    savedToPlan: true,
    autoPublished: false,
    finalPlan: finalized.finalPlan,
    publishable: finalized.publishable,
    blockingConflictIds: finalized.blockingConflictIds,
    confirmationSummary: finalized.confirmationSummary,
  };
}
