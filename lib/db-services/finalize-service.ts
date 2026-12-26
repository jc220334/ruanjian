import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  DraftPlanSchema,
  SharedSegmentSchema,
  TravelBranchSchema,
  finalizeCandidatePlan,
} from "@/ai";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { getDatabaseWorkspace } from "@/lib/db-services/trip-service";
import { buildItinerarySchedule } from "@/lib/ai/itinerary-planning";
import { MockServiceError } from "@/lib/mock-services/errors";
import { profileSchema, proposeGroups } from "@/lib/negotiation";

export const finalizeRequestSchema = z.object({
  baseVersion: z.number().int().nonnegative(),
  sharedSegments: z.array(SharedSegmentSchema).min(1).max(40).optional(),
  branches: z.array(TravelBranchSchema).max(40).default([]),
  selectedPlaces: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(120).optional(),
        name: z.string().trim().min(1).max(200),
        address: z.string().max(500),
        city: z.string().trim().max(80).optional(),
        category: z.string().trim().max(120).optional(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        openingHours: z.string().trim().max(300).nullable().optional(),
        ticketPriceCents: z
          .number()
          .int()
          .nonnegative()
          .max(100_000_000)
          .nullable()
          .optional(),
      }),
    )
    .max(12)
    .default([]),
});

/** Server owns budgets, candidate identity, member IDs and conflict state. */
export async function finalizeDatabaseCandidate(
  request: Request,
  tripId: string,
  planId: string,
  input: z.infer<typeof finalizeRequestSchema>,
) {
  const actor = await getActiveMemberContext(request, tripId);
  if (actor.member.role !== "organizer")
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以整理可发布行程",
    );
  const workspace = await getDatabaseWorkspace(request, tripId);
  if (workspace.sharedState.currentVersion !== input.baseVersion)
    throw new MockServiceError(
      409,
      "VERSION_CONFLICT",
      "方案已更新，请重新加载后生成草稿",
    );
  const trip = await prisma.trip.findUniqueOrThrow({
    where: { id: tripId },
    include: { members: true },
  });
  const stored = await prisma.plan.findFirst({ where: { id: planId, tripId } });
  if (!stored)
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到候选方案");
  const candidate = DraftPlanSchema.safeParse(JSON.parse(stored.payloadJson));
  if (!candidate.success)
    throw new MockServiceError(
      400,
      "FINALIZATION_FAILED",
      "候选方案字段不完整，请重新生成候选方案",
    );
  const allIds = trip.members.map((m) => m.id);
  if (
    input.branches.some((b) => b.id.startsWith("group-")) ||
    input.sharedSegments?.some((s) => s.id === "group-meeting")
  ) {
    if (input.baseVersion !== 0)
      throw new MockServiceError(
        409,
        "VERSION_CONFLICT",
        "已发布行程请通过变更流程调整分组",
      );
    const rows = await prisma.privateTripProfile.findMany({
      where: { tripId },
    });
    const profiles = rows.map((r) => ({
      memberId: r.memberId,
      profile: profileSchema.parse(JSON.parse(r.dataJson)),
    }));
    const proposal = proposeGroups(
      profiles.filter((p) => p.profile.shareGroups),
    );
    if (
      profiles.length !== allIds.length ||
      profiles.some((p) => !p.profile.shareGroups) ||
      proposal.requiresConfirmation ||
      input.branches.some(
        (b) =>
          b.id.startsWith("group-") &&
          !proposal.groups.some(
            (g) =>
              "group-" + g.id === b.id &&
              JSON.stringify([...g.memberIds].sort()) ===
                JSON.stringify([...b.participantIds].sort()),
          ),
      )
    )
      throw new MockServiceError(
        409,
        "VERSION_CONFLICT",
        "分组授权或偏好已变化，请重新准备分组",
      );
  }
  const itinerary = input.selectedPlaces.length
    ? buildItinerarySchedule({
        places: input.selectedPlaces,
        startAt: trip.startAt.toISOString(),
        endAt: trip.endAt.toISOString(),
        profile: candidate.data.type,
        preferredOrder: candidate.data.visitOrder,
        travelerCount: allIds.length,
        lodging: workspace.lodging
          ? {
              name: workspace.lodging.name,
              address: workspace.lodging.address,
              latitude: workspace.lodging.latitude,
              longitude: workspace.lodging.longitude,
            }
          : null,
      })
    : null;
  const sharedSegments = itinerary?.stops.length
    ? itinerary.stops.map((stop, index) => {
        const isMeal = stop.kind === "meal";
        return {
          id: isMeal
            ? `meal-${stop.mealType ?? "meal"}-${index}`
            : `selected-place-${index}`,
          title: isMeal
            ? `${stop.place.name} · 餐厅与费用待确认`
            : `${stop.place.name} · ${stop.reason}`,
          location: isMeal
            ? "就近用餐，具体餐厅待确认"
            : stop.place.address || stop.place.name,
          startAt: stop.startAt,
          endAt: stop.endAt,
          participantIds: allIds,
          status: "planned" as const,
        };
      })
    : undefined;
  const schedulingRisks =
    itinerary?.unscheduled.map(
      (item) =>
        `“${item.place.name}”暂未排入：${item.reason}。请调整时间或替换景点。`,
    ) ?? [];
  const outcome = finalizeCandidatePlan({
    tripId,
    // Candidate estimates have no supplier quote references here. AI mode is not price provenance.
    candidatePlan: {
      ...candidate.data,
      risks: [...new Set([...candidate.data.risks, ...schedulingRisks])],
      dataConfidence:
        candidate.data.dataConfidence === "mock" ? "mock" : "estimated",
    },
    members: trip.members.map((m) => ({
      id: m.id,
      name: m.name,
      role:
        m.role === "organizer" ? ("organizer" as const) : ("member" as const),
      maxBudgetCents: m.maxBudget,
    })),
    startAt: trip.startAt.toISOString(),
    endAt: trip.endAt.toISOString(),
    conflicts: workspace.consensus.conflicts,
    currentVersion: trip.currentVersion,
    tripStatus: workspace.trip.status,
    viewerMemberId: actor.member.id,
    isDemo: false,
    sharedSegments: input.sharedSegments ?? sharedSegments,
    branches: input.branches,
  });
  if (!outcome.ok)
    throw new MockServiceError(409, outcome.code, outcome.message);
  // A member cannot attend two places at once, including a personal return branch.
  const timeline = [
    ...outcome.finalPlan.sharedSegments,
    ...outcome.finalPlan.branches,
  ];
  if (new Set(timeline.map((s) => s.id)).size !== timeline.length)
    throw new MockServiceError(400, "INVALID_REQUEST", "行程片段 ID 不可重复");
  for (const item of timeline) {
    if (
      Date.parse(item.startAt) < trip.startAt.getTime() ||
      Date.parse(item.endAt) > trip.endAt.getTime()
    )
      throw new MockServiceError(
        400,
        "INVALID_DATE_RANGE",
        "共同时间和个人分支必须处于旅行时间范围内",
      );
  }
  for (const memberId of allIds) {
    const own = timeline
      .filter((s) => s.participantIds.includes(memberId))
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
    for (let i = 1; i < own.length; i++) {
      if (Date.parse(own[i].startAt) < Date.parse(own[i - 1].endAt))
        throw new MockServiceError(
          400,
          "INVALID_DATE_RANGE",
          "同一成员的共同时间与个人分支不能重叠，请先调整共同时间",
        );
    }
  }
  const finalizationId = randomUUID();
  // Budget calculations stay private. Only the validated final plan and the viewer's summary leave the server.
  await prisma.$transaction(async (tx) => {
    const latest = await tx.trip.findUniqueOrThrow({ where: { id: tripId } });
    const latestPlan = await tx.plan.findUniqueOrThrow({
      where: { id: planId },
    });
    if (
      latest.currentVersion !== input.baseVersion ||
      latest.updatedAt.getTime() !== trip.updatedAt.getTime() ||
      latestPlan.payloadJson !== stored.payloadJson
    )
      throw new MockServiceError(
        409,
        "VERSION_CONFLICT",
        "旅行需求或候选方案已变化，请重新整理行程",
      );
    await tx.plan.update({
      where: { id: planId },
      data: {
        finalPayloadJson: JSON.stringify({
          ...outcome.finalPlan,
          finalizedWorkspaceUpdatedAt: workspace.sharedState.lastUpdatedAt,
          finalizedCandidatePayload: stored.payloadJson,
          publishable: outcome.publishable,
          finalizationId,
        }),
      },
    });
  });
  return {
    ...outcome,
    savedToPlan: true as const,
    autoPublished: false as const,
    finalizationId,
    previewNotice:
      "时间为待核对的行程草稿，不代表实时路线、交通时刻或已预订行程；请逐项核对后发布。",
  };
}
