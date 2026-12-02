import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { getDatabaseWorkspace } from "@/lib/db-services/trip-service";
import { MockServiceError } from "@/lib/mock-services/errors";
import type {
  FinalTripPlan,
  PlanList,
  PlanSummary,
} from "@/types/trip";

function parseJson<T>(value: string, field: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new MockServiceError(
      500,
      "INTERNAL_ERROR",
      `方案数据损坏：${field}`,
    );
  }
}

export async function getDatabasePlans(params: {
  request: Request;
  tripId: string;
}): Promise<PlanList> {
  await getActiveMemberContext(params.request, params.tripId);

  const plans = await prisma.plan.findMany({
    where: { tripId: params.tripId },
    orderBy: { createdAt: "asc" },
  });

  return {
    tripId: params.tripId,
    isDemo: false,
    plans: plans.map((plan) =>
      parseJson<PlanSummary>(plan.payloadJson, `plan:${plan.id}`),
    ),
    nextPageAfterSelection: `/trips/${params.tripId}/plan`,
  };
}

export async function publishDatabasePlan(params: {
  request: Request;
  tripId: string;
  planId: string;
  selectedByMemberId: string;
  baseVersion: number;
}) {
  const context = await getActiveMemberContext(
    params.request,
    params.tripId,
  );

  if (context.member.id !== params.selectedByMemberId) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "请求身份与方案发布人不一致",
      "selectedByMemberId",
    );
  }

  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以发布方案",
      "selectedByMemberId",
    );
  }

  const workspace = await getDatabaseWorkspace(
    params.request,
    params.tripId,
  );

  const plan = await prisma.plan.findFirst({
    where: {
      id: params.planId,
      tripId: params.tripId,
    },
  });

  if (!plan) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该方案", "planId");
  }

  const planView = parseJson<PlanSummary>(
    plan.payloadJson,
    `plan:${plan.id}`,
  );
  const unresolvedConflict = planView.blockingConflictIds.find(
    (conflictId) =>
      !workspace.consensus.conflicts.some(
        (conflict) =>
          conflict.id === conflictId &&
          conflict.resolutionStatus === "resolved",
      ),
  );

  if (unresolvedConflict) {
    throw new MockServiceError(
      409,
      "UNRESOLVED_HARD_CONSTRAINT",
      "阻塞冲突尚未由相关成员确认",
      "conflicts",
    );
  }

  if (!plan.finalPayloadJson) {
    throw new MockServiceError(
      409,
      "PLAN_NOT_SELECTABLE",
      "方案还没有可发布的最终行程",
      "planId",
    );
  }

  const finalPlan = parseJson<FinalTripPlan>(
    plan.finalPayloadJson,
    `finalPlan:${plan.id}`,
  );
  const publishedAt = new Date();
  const newVersion = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: params.tripId },
    });

    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }

    if (trip.currentVersion !== params.baseVersion) {
      throw new MockServiceError(
        409,
        "VERSION_CONFLICT",
        "方案已被更新，请加载最新版本后重试",
        "baseVersion",
      );
    }

    if (trip.status === "completed") {
      throw new MockServiceError(
        409,
        "TRIP_VERSION_LOCKED",
        "旅行已完成，不能再发布新版本",
      );
    }

    const version = trip.currentVersion + 1;

    await tx.planVersion.updateMany({
      where: {
        tripId: params.tripId,
        status: "published",
      },
      data: { status: "superseded" },
    });

    await tx.planVersion.create({
      data: {
        tripId: params.tripId,
        planId: plan.id,
        version,
        status: "published",
        snapshotJson: JSON.stringify({
          ...finalPlan,
          version,
        } satisfies FinalTripPlan),
        publishedByMemberId: context.member.id,
        publishedAt,
      },
    });

    await tx.trip.update({
      where: { id: params.tripId },
      data: {
        currentPlanId: plan.id,
        currentVersion: version,
        publishedByMemberId: context.member.id,
        publishedAt,
        status: "confirmed",
      },
    });

    return version;
  });

  return {
    tripId: params.tripId,
    selectedPlanId: plan.id,
    status: "published" as const,
    newVersion,
    publishedAt: publishedAt.toISOString(),
    isDemo: false,
    nextPage: `/trips/${params.tripId}/plan`,
  };
}

export async function getDatabaseFinalPlan(params: {
  request: Request;
  tripId: string;
}): Promise<FinalTripPlan> {
  await getActiveMemberContext(params.request, params.tripId);

  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
  });

  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  if (!trip.currentPlanId || trip.currentVersion === 0) {
    throw new MockServiceError(
      409,
      "PLAN_NOT_SELECTED",
      "请先选择并发布旅行方案",
      "selectedPlanId",
    );
  }

  const version = await prisma.planVersion.findUnique({
    where: {
      tripId_version: {
        tripId: params.tripId,
        version: trip.currentVersion,
      },
    },
  });

  if (!version) {
    throw new MockServiceError(
      404,
      "PLAN_NOT_FOUND",
      "找不到当前已发布方案版本",
    );
  }

  return parseJson<FinalTripPlan>(
    version.snapshotJson,
    `planVersion:${version.id}`,
  );
}

export async function getDatabaseVersions(params: {
  request: Request;
  tripId: string;
}) {
  await getActiveMemberContext(params.request, params.tripId);

  return prisma.planVersion.findMany({
    where: { tripId: params.tripId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      planId: true,
      version: true,
      status: true,
      publishedByMemberId: true,
      publishedAt: true,
    },
  });
}
