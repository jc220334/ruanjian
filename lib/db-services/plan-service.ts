import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { getDatabaseWorkspace } from "@/lib/db-services/trip-service";
import { MockServiceError } from "@/lib/mock-services/errors";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import type { DraftPlan } from "@/ai";
import {
  planVoteStances,
  type FinalTripPlan,
  type PlanList,
  type PlanSummary,
  type PlanVoteItem,
  type PlanVoteStance,
  type PlanVoteSummary,
} from "@/types/trip";
import type { PlanAgentContext } from "@/lib/ai/plan-context";

function parseJson<T>(value: string, field: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new MockServiceError(500, "INTERNAL_ERROR", `方案数据损坏：${field}`);
  }
}

const VOTE_STANCE_SET = new Set<string>(planVoteStances);

export function buildPlanVoteSummaries(
  planIds: string[],
  rows: Array<{
    planId: string;
    memberId: string;
    stance: string;
    comment: string | null;
    updatedAt: Date | string;
  }>,
  viewerMemberId: string,
): Record<string, PlanVoteSummary> {
  const summaries: Record<string, PlanVoteSummary> = {};
  for (const planId of planIds) {
    const counts: Record<PlanVoteStance, number> = {
      love: 0,
      acceptable: 0,
      reluctant: 0,
      reject: 0,
    };
    const votes: PlanVoteItem[] = [];
    for (const row of rows) {
      if (row.planId !== planId || !VOTE_STANCE_SET.has(row.stance)) continue;
      const stance = row.stance as PlanVoteStance;
      counts[stance] += 1;
      votes.push({
        memberId: row.memberId,
        stance,
        comment: row.comment ?? null,
        updatedAt:
          typeof row.updatedAt === "string"
            ? row.updatedAt
            : row.updatedAt.toISOString(),
      });
    }
    summaries[planId] = {
      planId,
      counts,
      votes,
      myVote: votes.find((v) => v.memberId === viewerMemberId) ?? null,
    };
  }
  return summaries;
}

export async function getDatabasePlans(params: {
  request: Request;
  tripId: string;
}): Promise<PlanList> {
  const context = await getActiveMemberContext(params.request, params.tripId);

  const [plans, voteRows] = await Promise.all([
    prisma.plan.findMany({
      where: { tripId: params.tripId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.planVote.findMany({
      where: { tripId: params.tripId },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const summaries = plans.map((plan) =>
    parseJson<PlanSummary>(plan.payloadJson, `plan:${plan.id}`),
  );
  const votesByPlanId = buildPlanVoteSummaries(
    summaries.map((plan) => plan.id),
    voteRows,
    context.member.id,
  );

  return {
    tripId: params.tripId,
    isDemo: false,
    plans: summaries,
    nextPageAfterSelection: `/trips/${params.tripId}/plan`,
    votesByPlanId,
  };
}

function toCandidatePlanSummary(
  plan: DraftPlan,
  context: PlanAgentContext,
): PlanSummary {
  const fallbackMemberCostCents = Math.round(
    (plan.estimatedPerPersonRangeCents.min +
      plan.estimatedPerPersonRangeCents.max) /
      2,
  );
  const generatedCosts = new Map(
    (plan.memberCosts ?? []).map((item) => [item.memberId, item]),
  );
  const memberCosts = context.members.map((member) => {
    const generated = generatedCosts.get(member.id);
    return {
      memberId: member.id,
      estimatedCostCents:
        generated?.estimatedCostCents ?? fallbackMemberCostCents,
      budgetStatus:
        generated?.budgetStatus ??
        (member.budgetStatus as PlanSummary["memberCosts"][number]["budgetStatus"]),
    };
  });

  return {
    id: `ai-${context.tripId}-${plan.type}`,
    type: plan.type,
    title: plan.title,
    destination: plan.destination,
    summary: plan.summary,
    estimatedTotalCostCents: memberCosts.reduce(
      (sum, cost) => sum + cost.estimatedCostCents,
      0,
    ),
    estimatedPerPersonRangeCents: plan.estimatedPerPersonRangeCents,
    memberCosts,
    durationText: plan.durationText,
    hardConstraintStatus: plan.hardConstraintStatus,
    blockingConflictIds: plan.blockingConflictIds ?? [],
    dataConfidence: plan.dataConfidence === "mock" ? "mock" : "estimated",
    highlights: plan.highlights,
    tradeoffs: plan.tradeoffs,
    risks: plan.risks,
    unknowns: plan.unknowns,
    ...(plan.visitOrder?.length ? { visitOrder: plan.visitOrder } : {}),
    ...(plan.score ? { score: plan.score } : {}),
    ...(plan.recommendationRank
      ? { recommendationRank: plan.recommendationRank }
      : {}),
  };
}

/**
 * Persists a generated lineup into the trip's candidate list.
 *
 * Candidate IDs are deterministic per trip and plan type so regeneration
 * replaces the previous candidate instead of duplicating it. This does not
 * create a final executable itinerary or a published version.
 */
export async function saveGeneratedCandidatePlans(params: {
  request: Request;
  context: PlanAgentContext;
  plans: DraftPlan[];
}): Promise<PlanSummary[]> {
  await getActiveMemberContext(params.request, params.context.tripId);

  const summaries = params.plans.map((plan) =>
    toCandidatePlanSummary(plan, params.context),
  );

  await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: params.context.tripId },
    });

    if (!trip) {
      throw new MockServiceError(
        404,
        "TRIP_NOT_FOUND",
        "找不到该旅行",
        "tripId",
      );
    }

    for (const summary of summaries) {
      const payloadJson = JSON.stringify(summary);
      await tx.plan.upsert({
        where: { id: summary.id },
        create: {
          id: summary.id,
          tripId: params.context.tripId,
          type: summary.type,
          title: summary.title,
          payloadJson,
        },
        update: {
          type: summary.type,
          title: summary.title,
          payloadJson,
          finalPayloadJson: null,
        },
      });
    }

    await tx.planVote.deleteMany({
      where: {
        tripId: params.context.tripId,
        planId: { in: summaries.map((summary) => summary.id) },
      },
    });

    if (["draft", "collecting", "planning"].includes(trip.status)) {
      await tx.trip.update({
        where: { id: trip.id },
        data: { status: "planning" },
      });
    }
  });
  notifyTripLiveSync(params.context.tripId);

  return summaries;
}

export async function voteOnDatabasePlan(params: {
  request: Request;
  tripId: string;
  planId: string;
  stance: PlanVoteStance;
  comment?: string;
}): Promise<{ vote: PlanVoteItem; summary: PlanVoteSummary }> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  if (context.trip.status === "completed") {
    throw new MockServiceError(
      409,
      "TRIP_COMPLETED_LOCKED",
      "旅行已完成锁定，禁止再对方案表态",
    );
  }

  const plan = await prisma.plan.findFirst({
    where: { id: params.planId, tripId: params.tripId },
  });
  if (!plan) {
    throw new MockServiceError(
      404,
      "PLAN_NOT_FOUND",
      "找不到该方案",
      "planId",
    );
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

  await prisma.planVote.upsert({
    where: {
      planId_memberId: {
        planId: params.planId,
        memberId: context.member.id,
      },
    },
    create: {
      tripId: params.tripId,
      planId: params.planId,
      memberId: context.member.id,
      stance: params.stance,
      comment: trimmedComment,
    },
    update: {
      stance: params.stance,
      comment: trimmedComment,
    },
  });

  const rows = await prisma.planVote.findMany({
    where: { tripId: params.tripId, planId: params.planId },
    orderBy: { updatedAt: "desc" },
  });
  notifyTripLiveSync(params.tripId);
  const summary = buildPlanVoteSummaries(
    [params.planId],
    rows,
    context.member.id,
  )[params.planId]!;

  return {
    vote: summary.myVote!,
    summary,
  };
}

export async function publishDatabasePlan(params: {
  request: Request;
  tripId: string;
  planId: string;
  selectedByMemberId: string;
  baseVersion: number;
  finalizationId?: string;
}) {
  const context = await getActiveMemberContext(params.request, params.tripId);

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

  const workspace = await getDatabaseWorkspace(params.request, params.tripId);

  const plan = await prisma.plan.findFirst({
    where: {
      id: params.planId,
      tripId: params.tripId,
    },
  });

  if (!plan) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到该方案", "planId");
  }

  const planView = parseJson<PlanSummary>(plan.payloadJson, `plan:${plan.id}`);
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
  const draft = finalPlan as FinalTripPlan & {
    finalizedWorkspaceUpdatedAt?: string;
    finalizedCandidatePayload?: string;
    publishable?: boolean;
    finalizationId?: string;
  };
  if (draft.finalizationId && draft.finalizationId !== params.finalizationId)
    throw new MockServiceError(
      409,
      "VERSION_CONFLICT",
      "行程草稿已重新整理，请核对最新预览后发布",
    );
  if (
    draft.finalizedWorkspaceUpdatedAt &&
    (draft.finalizedWorkspaceUpdatedAt !==
      workspace.sharedState.lastUpdatedAt ||
      draft.finalizedCandidatePayload !== plan.payloadJson)
  ) {
    throw new MockServiceError(
      409,
      "VERSION_CONFLICT",
      "需求或候选方案已变化，请重新生成最终行程并核对",
    );
  }
  if (draft.publishable === false)
    throw new MockServiceError(
      409,
      "UNRESOLVED_HARD_CONSTRAINT",
      "该行程草稿还有阻塞项，请解决后重新生成预览",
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

    const latestPlan = await tx.plan.findUniqueOrThrow({
      where: { id: plan.id },
    });
    if (
      latestPlan.finalPayloadJson !== plan.finalPayloadJson ||
      latestPlan.payloadJson !== plan.payloadJson ||
      (draft.finalizedWorkspaceUpdatedAt &&
        trip.updatedAt.getTime() !== context.trip.updatedAt.getTime())
    )
      throw new MockServiceError(
        409,
        "VERSION_CONFLICT",
        "行程或需求刚刚变化，请重新核对预览",
      );

    if (trip.status === "completed") {
      throw new MockServiceError(
        409,
        "TRIP_VERSION_LOCKED",
        "旅行已完成，不能再发布新版本",
      );
    }

    const attachedTransport = await tx.userTransportEvidence.findMany({
      where: {
        tripId: params.tripId,
        planId: plan.id,
        selectionStatus: "organizer_selected",
      },
      select: {
        id: true,
        dataConfidence: true,
      },
    });
    if (
      attachedTransport.some(
        (item) => item.dataConfidence !== "user_confirmed_screenshot",
      )
    ) {
      throw new MockServiceError(
        409,
        "UNRESOLVED_TRANSPORT_EVIDENCE",
        "待发布交通仍包含未确认截图",
      );
    }

    const version = trip.currentVersion + 1;

    // Publish the reviewed estimates to the ledger in the same transaction as the version.
    // Paid/confirmed costs and manually entered expenses must never be silently replaced.
    if (draft.finalizationId) {
      const existing = await tx.costItem.findMany({
        where: { tripId: params.tripId, category: "plan" },
      });
      for (const cost of existing.filter((c) => c.status !== "estimated")) {
        const replacement = finalPlan.costItems.find((c) => c.id === cost.id);
        if (
          !replacement ||
          replacement.amountCents !== cost.amountCents ||
          JSON.stringify(replacement.participantIds) !== cost.participantIdsJson
        )
          throw new MockServiceError(
            409,
            "PLAN_NOT_SELECTABLE",
            "已有确认或支付的行程费用，请先核对账本后再更换方案",
          );
      }
      await tx.costItem.deleteMany({
        where: {
          tripId: params.tripId,
          category: "plan",
          status: "estimated",
          id: { notIn: finalPlan.costItems.map((c) => c.id) },
        },
      });
      for (const cost of finalPlan.costItems) {
        const values = {
          tripId: params.tripId,
          title: cost.title,
          category: "plan",
          amountCents: cost.amountCents,
          scope: cost.scope,
          participantIdsJson: JSON.stringify(cost.participantIds),
          payerId: cost.payerId ?? null,
          source: cost.source,
        };
        const settled = existing.find(
          (c) => c.id === cost.id && c.status !== "estimated",
        );
        if (!settled)
          await tx.costItem.upsert({
            where: { id: cost.id },
            create: { id: cost.id, ...values, status: "estimated" },
            update: values,
          });
      }
    }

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
          tripId: finalPlan.tripId,
          planId: finalPlan.planId,
          title: finalPlan.title,
          status: trip.status === "traveling" ? "traveling" : "confirmed",
          isDemo: finalPlan.isDemo,
          dataConfidence: finalPlan.dataConfidence,
          sharedSegments: finalPlan.sharedSegments,
          branches: finalPlan.branches,
          costItems: finalPlan.costItems,
          totals: finalPlan.totals,
          risks: finalPlan.risks,
          tasks: finalPlan.tasks,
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
        status: trip.status === "traveling" ? "traveling" : "confirmed",
      },
    });

    return version;
  });
  notifyTripLiveSync(params.tripId);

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

  const rows = await prisma.planVersion.findMany({
    where: { tripId: params.tripId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      planId: true,
      version: true,
      status: true,
      publishedByMemberId: true,
      publishedAt: true,
      snapshotJson: true,
    },
  });

  return rows.map((row) => {
    let snapshot: FinalTripPlan | undefined;
    try {
      snapshot = JSON.parse(row.snapshotJson) as FinalTripPlan;
    } catch {
      snapshot = undefined;
    }
    return {
      id: row.id,
      planId: row.planId,
      version: row.version,
      status: row.status,
      publishedByMemberId: row.publishedByMemberId,
      publishedAt: row.publishedAt,
      ...(snapshot ? { snapshot } : {}),
    };
  });
}
