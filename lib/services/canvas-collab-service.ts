import { randomUUID } from "node:crypto";
import { z } from "zod";

import { ChangeEventSchema, LiveChangeProposalSchema } from "@/ai";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  isDatabaseMode,
} from "@/lib/db-services/trip-service";
import { DEMO_TRIP_ID, demoMembers } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  getMockStore,
  getRequestMemberId,
  isDemoTrip,
} from "@/lib/mock-services/store";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import type {
  FinalTripPlan,
  PlanSummary,
  TravelSegment,
} from "@/types/trip";

const CanvasItemInputSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  category: z.enum(["sight", "food", "hotel", "cafe", "transit"]),
  startTime: z.string().trim().optional(),
  durationMin: z.number().int().positive().max(720).default(75),
  address: z.string().trim().max(240).optional(),
  estimatedCostYuan: z.number().nonnegative().max(1_000_000).optional(),
  tags: z.array(z.string().trim().max(40)).max(12).optional(),
});

const CanvasDayInputSchema = z.object({
  dayIndex: z.number().int().positive().max(30),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  summary: z.string().trim().max(200).default(""),
  items: z.array(CanvasItemInputSchema).max(30),
});

export const CreateTripFromCanvasInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  origin: z.string().trim().min(1).max(60).default("北京"),
  destination: z.string().trim().min(1).max(60),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  organizerName: z.string().trim().min(1).max(40).default("行程发起人"),
  expectedMemberCount: z.number().int().min(1).max(30).default(4),
  estimatedBudgetYuan: z.number().nonnegative().max(1_000_000).optional(),
  days: z.array(CanvasDayInputSchema).min(1).max(30),
});

export const SyncCanvasToTripInputSchema = z.object({
  mode: z.enum(["save_draft", "propose_change"]),
  title: z.string().trim().max(80).optional(),
  summary: z.string().trim().max(400).optional(),
  days: z.array(CanvasDayInputSchema).min(1).max(30),
});

type CanvasDayInput = z.infer<typeof CanvasDayInputSchema>;

function toBeijingIso(dateStr: string, minutesFromMidnight: number): string {
  const clampedDayOffset = Math.floor(minutesFromMidnight / 1440);
  const minuteOfDay = ((minutesFromMidnight % 1440) + 1440) % 1440;
  const base = new Date(`${dateStr}T00:00:00+08:00`);
  if (clampedDayOffset !== 0) {
    base.setUTCDate(base.getUTCDate() + clampedDayOffset);
  }
  const yyyy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
  }).format(base);
  const mm = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
  }).format(base);
  const dd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    day: "2-digit",
  }).format(base);
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const min = String(minuteOfDay % 60).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}:00+08:00`;
}

function parseStartMinutes(startTime: string | undefined, fallback: number): number {
  if (!startTime) return fallback;
  const match = startTime.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallback;
  return h * 60 + m;
}

export function buildSegmentsFromCanvasDays(
  days: CanvasDayInput[],
  destinationFallback: string,
  participantIds: string[],
): TravelSegment[] {
  const participants = participantIds.length > 0 ? participantIds : ["organizer"];
  const segments: TravelSegment[] = [];

  for (const day of days) {
    let cursor = 9 * 60;
    for (let i = 0; i < day.items.length; i += 1) {
      const item = day.items[i];
      const requested = parseStartMinutes(item.startTime, cursor);
      const startMin = Math.max(cursor, requested);
      const duration = Math.max(15, Math.min(360, item.durationMin || 75));
      const endMin = startMin + duration;

      segments.push({
        id: item.id || `seg-d${day.dayIndex}-${i + 1}`,
        startAt: toBeijingIso(day.date, startMin),
        endAt: toBeijingIso(day.date, endMin),
        title: item.name,
        location: item.address || destinationFallback,
        participantIds: participants,
        status: "planned",
      });

      cursor = endMin + 15;
    }
  }

  return segments;
}

function estimateCostItemsFromDays(
  days: CanvasDayInput[],
  participantIds: string[],
  tripId: string,
) {
  const sumYuan = days
    .flatMap((d) => d.items)
    .reduce((sum, item) => sum + (item.estimatedCostYuan ?? 0), 0);
  const perMemberCents = Math.max(0, Math.round(sumYuan * 100));
  const totalCents = perMemberCents * Math.max(1, participantIds.length);
  const nowIso = new Date().toISOString();

  return {
    totalCents,
    perMemberCents,
    costItems:
      totalCents > 0
        ? [
            {
              id: `canvas-est-${tripId}`,
              title: "画布景点与餐饮预估花销",
              amountCents: totalCents,
              scope: "shared" as const,
              participantIds,
              source: "estimated" as const,
              quotedAt: nowIso,
            },
          ]
        : [],
  };
}

export async function createCollaborativeTripFromCanvas(rawInput: unknown) {
  const parsed = CreateTripFromCanvasInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "画布转共创参数不合法",
      issue?.path.join("."),
    );
  }
  const input = parsed.data;
  const safeEndDate =
    input.endDate >= input.startDate ? input.endDate : input.startDate;

  if (!isDatabaseMode()) {
    return {
      tripId: DEMO_TRIP_ID,
      isDemo: true,
      shareToken: "demo-invite",
      invitePath: `/trips/${DEMO_TRIP_ID}/join`,
      collaborateUrl: `/trips/${DEMO_TRIP_ID}/collaborate`,
      workbenchUrl: `/trip/${DEMO_TRIP_ID}`,
      planUrl: `/trips/${DEMO_TRIP_ID}/plan`,
      recoveryCode: undefined as string | undefined,
      sessionToken: undefined as string | undefined,
      sessionExpiresAt: undefined as Date | undefined,
    };
  }

  const created = await createTripInDatabase({
    title: input.title,
    origin: input.origin,
    destinationPreference: input.destination,
    expectedMemberCount: input.expectedMemberCount,
    startAt: `${input.startDate}T09:00:00+08:00`,
    endAt: `${safeEndDate}T20:00:00+08:00`,
    organizer: {
      name: input.organizerName,
      ...(input.estimatedBudgetYuan !== undefined
        ? { maxBudgetCents: Math.round(input.estimatedBudgetYuan * 100) }
        : {}),
    },
    sharedPreferences: [input.destination],
    initialConstraints: [],
    mustTravelTogether: true,
  });

  const participantIds = [created.memberId];
  const segments = buildSegmentsFromCanvasDays(
    input.days,
    input.destination,
    participantIds,
  );
  const { totalCents, perMemberCents, costItems } = estimateCostItemsFromDays(
    input.days,
    participantIds,
    created.tripId,
  );
  const visitOrder = input.days.flatMap((d) => d.items.map((item) => item.name));
  const planId = `canvas-${created.tripId}-experience`;
  const publishedAt = new Date();
  const dueAt = `${input.startDate}T08:00:00+08:00`;

  const planSummary: PlanSummary = {
    id: planId,
    type: "experience",
    title: input.title,
    destination: input.destination,
    summary: `由杂志画布一键转入共创，共 ${segments.length} 个行程站点。`,
    estimatedTotalCostCents: totalCents,
    estimatedPerPersonRangeCents: {
      min: perMemberCents,
      max: perMemberCents,
    },
    memberCosts: [
      {
        memberId: created.memberId,
        estimatedCostCents: perMemberCents,
        budgetStatus: "within",
      },
    ],
    durationText: `${input.days.length} 天行程`,
    hardConstraintStatus: "passed",
    blockingConflictIds: [],
    dataConfidence: "estimated",
    highlights: visitOrder.slice(0, 4),
    tradeoffs: ["基于画布路线初始化，可继续邀请伙伴补充偏好与预算"],
    risks: ["出行前请确认各景点最新开放时间与天气"],
    unknowns: ["待其他同行成员补充时间与预算约束"],
    visitOrder: visitOrder.slice(0, 12),
  };

  const finalPlan: FinalTripPlan = {
    tripId: created.tripId,
    planId,
    title: input.title,
    status: "confirmed",
    version: 1,
    isDemo: false,
    dataConfidence: "estimated",
    sharedSegments: segments,
    branches: [],
    costItems,
    totals: {
      teamTotalCents: totalCents,
      memberTotals: [
        {
          memberId: created.memberId,
          costCents: perMemberCents,
        },
      ],
    },
    tasks: [
      {
        id: `task-booking-${created.tripId.slice(-6)}`,
        title: `确认${input.destination}住宿与往返车票`,
        ownerMemberId: created.memberId,
        dueAt,
        status: "todo",
      },
      {
        id: `task-gear-${created.tripId.slice(-6)}`,
        title: "核对天气并备好雨具与充电宝",
        ownerMemberId: created.memberId,
        dueAt,
        status: "todo",
      },
    ],
    risks: [],
  };

  await prisma.$transaction(async (tx) => {
    await tx.plan.create({
      data: {
        id: planId,
        tripId: created.tripId,
        type: "experience",
        title: input.title,
        payloadJson: JSON.stringify(planSummary),
        finalPayloadJson: JSON.stringify(finalPlan),
      },
    });
    await tx.planVersion.create({
      data: {
        tripId: created.tripId,
        planId,
        version: 1,
        status: "published",
        snapshotJson: JSON.stringify(finalPlan),
        publishedByMemberId: created.memberId,
        publishedAt,
      },
    });
    await tx.trip.update({
      where: { id: created.tripId },
      data: {
        destination: input.destination,
        currentPlanId: planId,
        currentVersion: 1,
        publishedByMemberId: created.memberId,
        publishedAt,
        status: "collecting",
      },
    });
  });

  notifyTripLiveSync(created.tripId);

  return {
    tripId: created.tripId,
    isDemo: false,
    shareToken: created.shareToken,
    invitePath: `/trips/${created.tripId}/join?invite=${encodeURIComponent(created.shareToken)}`,
    collaborateUrl: `/trips/${created.tripId}/collaborate`,
    workbenchUrl: `/trip/${created.tripId}`,
    planUrl: `/trips/${created.tripId}/plan`,
    recoveryCode: created.recoveryCode,
    sessionToken: created.sessionToken,
    sessionExpiresAt: created.sessionExpiresAt,
  };
}

export async function syncCanvasToCollaborativeTrip(params: {
  request: Request;
  tripId: string;
  body: unknown;
}) {
  const parsed = SyncCanvasToTripInputSchema.safeParse(params.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "画布同步参数不合法",
      issue?.path.join("."),
    );
  }
  const input = parsed.data;

  if (isDemoTrip(params.tripId) || !isDatabaseMode()) {
    if (!isDemoTrip(params.tripId)) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const actorId = getRequestMemberId(params.request);
    const member = demoMembers.find((item) => item.id === actorId);
    if (!member) {
      throw new MockServiceError(403, "FORBIDDEN", "当前成员不在旅行中");
    }
    const participantIds = demoMembers.map((m) => m.id);
    const newSegments = buildSegmentsFromCanvasDays(
      input.days,
      "青岛",
      participantIds,
    );
    if (input.mode === "save_draft") {
      const store = getMockStore();
      store.finalPlans["plan-experience"].sharedSegments = newSegments;
      return {
        tripId: params.tripId,
        isDemo: true,
        mode: "save_draft" as const,
        planId: "plan-experience",
        segmentCount: newSegments.length,
        nextPage: `/trips/${params.tripId}/plans`,
      };
    }
    return {
      tripId: params.tripId,
      isDemo: true,
      mode: "propose_change" as const,
      changeId: "demo-canvas-change",
      impactedMemberIds: participantIds,
      nextPage: `/trips/${params.tripId}/live`,
    };
  }

  const context = await getActiveMemberContext(params.request, params.tripId);
  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: {
      members: { orderBy: { createdAt: "asc" } },
      plans: { orderBy: { updatedAt: "desc" } },
    },
  });
  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
  }

  const participantIds = trip.members.map((m) => m.id);
  const destinationFallback =
    trip.destination ?? trip.destinationPreference ?? "目的地";
  const newSegments = buildSegmentsFromCanvasDays(
    input.days,
    destinationFallback,
    participantIds,
  );
  const visitOrder = input.days
    .flatMap((d) => d.items.map((item) => item.name))
    .slice(0, 12);

  if (input.mode === "save_draft") {
    const activePlan =
      trip.plans.find((p) => p.id === trip.currentPlanId) ?? trip.plans[0];
    const planId = activePlan?.id ?? `canvas-${trip.id}-draft`;

    const existingSummary = activePlan
      ? (JSON.parse(activePlan.payloadJson) as PlanSummary)
      : ({
          id: planId,
          type: "experience",
          title: trip.title,
          destination: destinationFallback,
          summary: "由行程工作台同步保存的草稿。",
          estimatedTotalCostCents: 0,
          estimatedPerPersonRangeCents: { min: 0, max: 0 },
          memberCosts: participantIds.map((memberId) => ({
            memberId,
            estimatedCostCents: 0,
            budgetStatus: "within" as const,
          })),
          durationText: `${input.days.length} 天行程`,
          hardConstraintStatus: "passed",
          blockingConflictIds: [],
          dataConfidence: "estimated",
          highlights: visitOrder.slice(0, 4),
          tradeoffs: [],
          risks: [],
          unknowns: [],
        } satisfies PlanSummary);

    const existingFinal = activePlan?.finalPayloadJson
      ? (JSON.parse(activePlan.finalPayloadJson) as FinalTripPlan)
      : ({
          tripId: trip.id,
          planId,
          title: existingSummary.title,
          status: "draft",
          version: Math.max(1, trip.currentVersion),
          isDemo: false,
          dataConfidence: "estimated",
          sharedSegments: newSegments,
          branches: [],
          costItems: [],
          totals: {
            teamTotalCents: 0,
            memberTotals: participantIds.map((memberId) => ({
              memberId,
              costCents: 0,
            })),
          },
          tasks: [],
          risks: [],
        } satisfies FinalTripPlan);

    const updatedSummary: PlanSummary = {
      ...existingSummary,
      visitOrder,
    };
    const updatedFinal: FinalTripPlan = {
      ...existingFinal,
      sharedSegments: newSegments,
    };

    await prisma.plan.upsert({
      where: { id: planId },
      create: {
        id: planId,
        tripId: trip.id,
        type: updatedSummary.type,
        title: updatedSummary.title,
        payloadJson: JSON.stringify(updatedSummary),
        finalPayloadJson: JSON.stringify(updatedFinal),
      },
      update: {
        payloadJson: JSON.stringify(updatedSummary),
        finalPayloadJson: JSON.stringify(updatedFinal),
      },
    });
    notifyTripLiveSync(trip.id);

    return {
      tripId: trip.id,
      isDemo: false,
      mode: "save_draft" as const,
      planId,
      segmentCount: newSegments.length,
      nextPage: `/trips/${trip.id}/plans`,
    };
  }

  // mode === "propose_change"
  if (!trip.currentPlanId || trip.currentVersion === 0) {
    throw new MockServiceError(
      409,
      "PLAN_NOT_PUBLISHED",
      "当前旅行尚未发布最终方案，请先「保存为新草稿」并在方案页发布后再提议行中变更",
    );
  }
  const latestVersion = await prisma.planVersion.findUnique({
    where: {
      tripId_version: {
        tripId: trip.id,
        version: trip.currentVersion,
      },
    },
  });
  if (!latestVersion) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到当前已发布版本");
  }
  const currentPlan = JSON.parse(latestVersion.snapshotJson) as FinalTripPlan;
  const eventId = `change-${randomUUID()}`;
  const nowIso = new Date().toISOString();
  const impactedSegmentIds =
    currentPlan.sharedSegments.length > 0
      ? currentPlan.sharedSegments.map((s) => s.id)
      : newSegments.map((s) => s.id);
  const title = input.title?.trim() || "画布行程微调提案";
  const description =
    input.summary?.trim() ||
    `${context.member.name}在行程工作台调整了景点顺序或安排（共 ${newSegments.length} 段），请受影响成员确认。`;

  const event = ChangeEventSchema.parse({
    id: eventId,
    tripId: trip.id,
    planId: trip.currentPlanId,
    planVersion: trip.currentVersion,
    type: "attraction_closed",
    urgency: "hours_away",
    title,
    description,
    occurredAt: nowIso,
    impactedSegmentIds,
    impactedBranchIds: [],
    impactedMemberIds: participantIds,
    requiresSafetyNotice: false,
    source: "estimated",
  });

  const proposal = LiveChangeProposalSchema.parse({
    eventId,
    tripId: trip.id,
    basePlanVersion: trip.currentVersion,
    proposedVersion: trip.currentVersion + 1,
    urgency: "hours_away",
    options: [
      {
        id: `canvas-opt-${eventId.slice(-6)}`,
        title: "采用画布调整后的新行程",
        summary: `更新共同行程为工作台最新编排的 ${newSegments.length} 个站点，保留个人返程分支与既有账单。`,
        impactedSegmentIds,
        updatedSegments: newSegments,
        updatedBranches: currentPlan.branches,
        incrementalCostItems: [],
        incrementalTasks: [],
        rideComparisons: [],
        notifyMemberIds: participantIds,
        requiresUserConfirmation: true,
        confidence: "estimated",
      },
    ],
    dataConfidence: "estimated",
  });

  await prisma.$transaction(async (tx) => {
    await tx.changeEventRecord.create({
      data: {
        id: eventId,
        tripId: trip.id,
        planId: trip.currentPlanId!,
        baseVersion: trip.currentVersion,
        type: event.type,
        urgency: event.urgency,
        title: event.title,
        description: event.description,
        occurredAt: new Date(nowIso),
        impactedSegmentIdsJson: JSON.stringify(event.impactedSegmentIds),
        impactedBranchIdsJson: JSON.stringify(event.impactedBranchIds),
        impactedMemberIdsJson: JSON.stringify(event.impactedMemberIds),
        proposalJson: JSON.stringify({ event, proposal }),
        status: "pending",
        createdByMemberId: context.member.id,
      },
    });
    await tx.notification.createMany({
      data: participantIds.map((memberId) => ({
        tripId: trip.id,
        memberId,
        changeId: eventId,
        kind: "change_pending",
        title: `新提案：${title}`,
        message: description,
      })),
    });
  });

  notifyTripLiveSync(trip.id);

  return {
    tripId: trip.id,
    isDemo: false,
    mode: "propose_change" as const,
    changeId: eventId,
    impactedMemberIds: participantIds,
    nextPage: `/trips/${trip.id}/live`,
  };
}
