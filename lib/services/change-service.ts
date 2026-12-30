import { z } from "zod";

import {
  applyApprovedLiveChangeOption,
  ChangeEventSchema,
  getUrgencyResponsePolicy,
  IsoDateTimeWithTzSchema,
  LiveChangeProposalSchema,
  TripPlanSchema,
  type ChangeEvent,
  type LiveChangeProposal,
  type LiveChangeOption,
  type Member as ContractMember,
  type TripPlan,
} from "@/ai";
import { prisma } from "@/lib/db";
import { generateLiveChangeProposal } from "@/lib/ai/live-change-generation";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { MockServiceError } from "@/lib/mock-services/errors";
import { findRainFallbacks } from "@/lib/rag";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import type {
  AppNotification,
  ChangeRecordView,
  FinalTripPlan,
} from "@/types/trip";

export const createChangeSchema = z.object({
  departingMemberId: z.string().min(1).optional(),
  type: z.enum([
    "weather_rain",
    "transport_delay",
    "attraction_closed",
    "booking_canceled",
    "member_delay",
    "safety_alert",
  ]),
  urgency: z.enum(["hours_away", "within_2h", "within_15m", "safety_critical"]),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  occurredAt: IsoDateTimeWithTzSchema,
  impactedSegmentIds: z.array(z.string()).optional(),
  impactedBranchIds: z.array(z.string()).optional(),
  impactedMemberIds: z.array(z.string()).optional(),
  source: z.enum(["live", "cached", "estimated", "mock"]).default("estimated"),
});

export const confirmChangeSchema = z.object({
  optionId: z.string().trim().min(1),
  decision: z.enum(["accept", "decline"]),
  comment: z.string().trim().optional(),
});

export const publishChangeSchema = z.object({
  optionId: z.string().trim().min(1),
  baseVersion: z.number().int().positive(),
  userConfirmed: z.boolean(),
});

function parseJson<T>(value: string, label: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new MockServiceError(500, "INTERNAL_ERROR", `${label}数据损坏`);
  }
}

function toIso(date: Date): string {
  return date.toISOString();
}

function shiftIsoTime(value: string, minutes: number): string {
  return toIso(new Date(Date.parse(value) + minutes * 60_000));
}

function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  return (
    Date.parse(startA) < Date.parse(endB) &&
    Date.parse(startB) < Date.parse(endA)
  );
}

function validateOptionTimeConflicts(
  basePlan: TripPlan,
  event: ChangeEvent,
  option: LiveChangeOption,
): string[] {
  const errors: string[] = [];

  for (const segment of option.updatedSegments) {
    for (const memberId of event.impactedMemberIds) {
      for (const branch of basePlan.branches) {
        if (
          branch.participantIds.includes(memberId) &&
          intervalsOverlap(
            segment.startAt,
            segment.endAt,
            branch.startAt,
            branch.endAt,
          )
        ) {
          errors.push(
            `${memberId}的${branch.title}与更新后的${segment.title}时间冲突`,
          );
        }
      }
    }
  }

  return Array.from(new Set(errors));
}

function getUnresolvedBlockingConflictIds(
  workspaceJson: string,
  confirmations: Array<{
    conflictId: string;
    memberId: string;
    decision: string;
  }>,
): string[] {
  let conflicts: Array<{
    id: string;
    severity: string;
    memberIds: string[];
  }> = [];

  try {
    const parsed = JSON.parse(workspaceJson) as {
      consensus?: {
        conflicts?: Array<{
          id?: string;
          severity?: string;
          memberIds?: string[];
        }>;
      };
    };
    conflicts = (parsed.consensus?.conflicts ?? []).filter(
      (
        item,
      ): item is {
        id: string;
        severity: string;
        memberIds: string[];
      } =>
        typeof item.id === "string" &&
        typeof item.severity === "string" &&
        Array.isArray(item.memberIds),
    );
  } catch {
    return [];
  }

  return conflicts
    .filter((conflict) => conflict.severity === "blocking")
    .filter((conflict) => {
      const rows = confirmations.filter(
        (item) => item.conflictId === conflict.id,
      );
      if (rows.some((item) => item.decision === "decline")) {
        return true;
      }
      const accepted = new Set(
        rows
          .filter((item) => item.decision === "accept")
          .map((item) => item.memberId),
      );
      return !conflict.memberIds.every((memberId) => accepted.has(memberId));
    })
    .map((conflict) => conflict.id);
}

function requireDatabaseMode() {
  if (process.env.TRIP_DATA_MODE !== "db") {
    throw new MockServiceError(
      503,
      "DATABASE_MODE_REQUIRED",
      "旅行变更需要TRIP_DATA_MODE=db",
    );
  }
}

function buildEvent(params: {
  input: z.infer<typeof createChangeSchema>;
  tripId: string;
  planId: string;
  planVersion: number;
  basePlan: TripPlan;
  currentMemberIds: Set<string>;
}): ChangeEvent {
  const requestedSegmentIds = Array.from(
    new Set(params.input.impactedSegmentIds ?? []),
  );
  const requestedBranchIds = Array.from(
    new Set(params.input.impactedBranchIds ?? []),
  );
  const segmentById = new Map(
    params.basePlan.sharedSegments.map((segment) => [segment.id, segment]),
  );
  const branchById = new Map(
    params.basePlan.branches.map((branch) => [branch.id, branch]),
  );

  const unknownSegmentIds = requestedSegmentIds.filter(
    (id) => !segmentById.has(id),
  );
  if (unknownSegmentIds.length > 0) {
    throw new MockServiceError(
      400,
      "INVALID_IMPACT_SCOPE",
      `不存在的行程段：${unknownSegmentIds.join(", ")}`,
      "impactedSegmentIds",
    );
  }

  const unknownBranchIds = requestedBranchIds.filter(
    (id) => !branchById.has(id),
  );
  if (unknownBranchIds.length > 0) {
    throw new MockServiceError(
      400,
      "INVALID_IMPACT_SCOPE",
      `不存在的行程分支：${unknownBranchIds.join(", ")}`,
      "impactedBranchIds",
    );
  }

  const defaultSegment = params.basePlan.sharedSegments.at(-1);
  const impactedSegmentIds =
    requestedSegmentIds.length > 0
      ? requestedSegmentIds
      : requestedBranchIds.length > 0
        ? []
        : defaultSegment
          ? [defaultSegment.id]
          : [];

  if (impactedSegmentIds.length === 0 && requestedBranchIds.length === 0) {
    throw new MockServiceError(
      409,
      "PLAN_NOT_SELECTED",
      "当前方案没有可调整的行程段",
    );
  }

  const requiredParticipantIds = Array.from(
    new Set([
      ...impactedSegmentIds.flatMap(
        (id) => segmentById.get(id)?.participantIds ?? [],
      ),
      ...requestedBranchIds.flatMap(
        (id) => branchById.get(id)?.participantIds ?? [],
      ),
    ]),
  );
  const requestedMemberIds = Array.from(
    new Set(params.input.impactedMemberIds ?? []),
  );
  const unknownMemberIds = requestedMemberIds.filter(
    (memberId) => !params.currentMemberIds.has(memberId),
  );
  if (unknownMemberIds.length > 0) {
    throw new MockServiceError(
      400,
      "INVALID_IMPACT_SCOPE",
      `不属于当前旅行的成员：${unknownMemberIds.join(", ")}`,
      "impactedMemberIds",
    );
  }
  const impactedMemberIds =
    requestedMemberIds.length > 0 ? requestedMemberIds : requiredParticipantIds;
  const missingParticipantIds = requiredParticipantIds.filter(
    (memberId) => !impactedMemberIds.includes(memberId),
  );
  if (missingParticipantIds.length > 0) {
    throw new MockServiceError(
      400,
      "INVALID_IMPACT_SCOPE",
      `受影响成员遗漏行程参与者：${missingParticipantIds.join(", ")}`,
      "impactedMemberIds",
    );
  }

  return ChangeEventSchema.parse({
    ...(params.input.departingMemberId
      ? { departingMemberId: params.input.departingMemberId }
      : {}),
    id: `change-${crypto.randomUUID()}`,
    tripId: params.tripId,
    planId: params.planId,
    planVersion: params.planVersion,
    type: params.input.type,
    urgency: params.input.urgency,
    title: params.input.title,
    description: params.input.description,
    occurredAt: params.input.occurredAt,
    impactedSegmentIds,
    impactedBranchIds: requestedBranchIds,
    impactedMemberIds,
    requiresSafetyNotice: getUrgencyResponsePolicy(
      params.input.urgency,
    ).requiresSafetyBanner,
    source: params.input.source,
  });
}

function buildOptions(
  event: ChangeEvent,
  basePlan: TripPlan,
  destination?: string,
) {
  const confidence =
    event.source === "mock" ? ("mock" as const) : ("estimated" as const);
  if (event.departingMemberId) {
    const id = event.departingMemberId;
    const segments = basePlan.sharedSegments.filter((s) =>
      event.impactedSegmentIds.includes(s.id),
    );
    const branches = basePlan.branches.filter((b) =>
      event.impactedBranchIds.includes(b.id),
    );
    return [
      {
        id: "early-departure",
        title: "保留其他成员安排，移除本人后续参与",
        summary:
          "提前离队属现实既定事实，不触发同伴否决；已发生或已确认不可退的共同沉没成本维持原分摊归属，后续未发生共同开支按剩余同行人数重算。",
        impactedSegmentIds: segments.map((s) => s.id),
        updatedSegments: segments.map((s) => ({
          ...s,
          participantIds: s.participantIds.filter((m) => m !== id).length
            ? s.participantIds.filter((m) => m !== id)
            : s.participantIds,
          status:
            s.participantIds.length === 1 ? ("canceled" as const) : s.status,
        })),
        updatedBranches: branches.map((b) => ({
          ...b,
          status: "canceled" as const,
        })),
        incrementalCostItems: [],
        incrementalTasks: [],
        rideComparisons: [],
        notifyMemberIds: event.impactedMemberIds,
        requiresUserConfirmation: true as const,
        confidence,
      },
    ];
  }
  // A personal delay must never fall back to changing the whole group's last segment.
  if (
    event.impactedSegmentIds.length === 0 &&
    event.impactedBranchIds.length > 0
  ) {
    const branches = basePlan.branches.filter((b) =>
      event.impactedBranchIds.includes(b.id),
    );
    const options: LiveChangeOption[] = [0, 30].map((minutes) => ({
      id: `change-option-branch-${minutes}`,
      title: minutes
        ? "个人分支顺延30分钟（待核对）"
        : "保留个人时间，人工核对替代安排",
      summary:
        "仅调整受影响个人分支。原订单保留，实际替代交通与价格需本人另行核对。",
      impactedSegmentIds: [],
      updatedSegments: [],
      updatedBranches: branches.map((b) => ({
        ...b,
        title: `${b.title}（待重新核对）`,
        startAt: shiftIsoTime(b.startAt, minutes),
        endAt: shiftIsoTime(b.endAt, minutes),
        detail: `${b.detail}；${event.title}，请本人核对替代安排`,
        status: "planned",
      })),
      incrementalCostItems: [],
      incrementalTasks: [],
      rideComparisons: [],
      notifyMemberIds: event.impactedMemberIds,
      requiresUserConfirmation: true,
      confidence,
    }));
    return options.filter((o) => {
      const timeline = [
        ...basePlan.sharedSegments,
        ...basePlan.branches.filter(
          (b) => !event.impactedBranchIds.includes(b.id),
        ),
        ...o.updatedBranches,
      ];
      return event.impactedMemberIds.every((id) => {
        const own = timeline
          .filter((s) => s.participantIds.includes(id))
          .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
        return own.every(
          (s, i) =>
            i === 0 ||
            !intervalsOverlap(
              own[i - 1].startAt,
              own[i - 1].endAt,
              s.startAt,
              s.endAt,
            ),
        );
      });
    });
  }
  const segment =
    basePlan.sharedSegments.find((item) =>
      event.impactedSegmentIds.includes(item.id),
    ) ?? basePlan.sharedSegments[0];
  const common = {
    impactedSegmentIds: [segment.id],
    updatedBranches: [],
    rideComparisons: [],
    notifyMemberIds: event.impactedMemberIds,
    requiresUserConfirmation: true as const,
    confidence,
  };

  const rainFallbackDoc =
    event.type === "weather_rain" || event.type === "attraction_closed"
      ? findRainFallbacks({
          city: destination,
          query: `${destination ?? ""} ${event.title} ${event.description}`.trim(),
          topK: 1,
        }).hits.find((hit) => hit.document.city !== "通用")?.document
      : undefined;

  const indoor: LiveChangeOption = {
    id: "change-option-indoor",
    title: "改到室内备选",
    summary: rainFallbackDoc
      ? `${rainFallbackDoc.summary}（参考：${rainFallbackDoc.source.title}）`
      : "保留原时间，改到附近室内活动点。",
    ...common,
    updatedSegments: [
      {
        ...segment,
        title: `${segment.title}（室内备选）`,
        location: rainFallbackDoc
          ? `${segment.location}附近室内替代（参考：${rainFallbackDoc.title}）`
          : `${segment.location}附近室内活动点`,
      },
    ],
    incrementalCostItems: [
      {
        id: `cost-${event.id}-indoor`,
        title: "室内活动增项",
        amountCents: 12000,
        scope: "branch",
        participantIds: event.impactedMemberIds,
        source: confidence,
      },
    ],
    incrementalTasks: [
      {
        id: `task-${event.id}-indoor`,
        title: "确认室内活动入场",
        ownerMemberId: event.impactedMemberIds[0],
        dueAt: shiftIsoTime(event.occurredAt, 30),
        status: "todo",
      },
    ],
  };

  const delay: LiveChangeOption = {
    id: "change-option-delay",
    title: "保留安排并顺延30分钟",
    summary: "维持原计划，等待天气或交通条件改善。",
    ...common,
    updatedSegments: [
      {
        ...segment,
        startAt: shiftIsoTime(segment.startAt, 30),
        endAt: shiftIsoTime(segment.endAt, 30),
      },
    ],
    incrementalCostItems: [],
    incrementalTasks: [],
  };

  const policy = getUrgencyResponsePolicy(event.urgency);
  return [indoor, delay]
    .filter(
      (option) =>
        validateOptionTimeConflicts(basePlan, event, option).length === 0,
    )
    .slice(0, policy.maxOptions);
}

function toChangeView(record: {
  id: string;
  tripId: string;
  planId: string;
  baseVersion: number;
  proposalJson: string;
  status: string;
  selectedOptionId: string | null;
  publishedVersion: number | null;
  createdByMemberId: string;
  createdAt: Date;
  updatedAt: Date;
  confirmations: Array<{
    memberId: string;
    optionId: string;
    decision: string;
    comment: string | null;
    updatedAt: Date;
  }>;
}): ChangeRecordView {
  const stored = parseJson<{
    event: ChangeEvent;
    proposal: LiveChangeProposal;
    generation?: ChangeRecordView["generation"];
  }>(record.proposalJson, "变更方案");
  const proposal = LiveChangeProposalSchema.parse(stored.proposal);
  const event = ChangeEventSchema.parse(stored.event);

  return {
    id: record.id,
    tripId: record.tripId,
    planId: record.planId,
    baseVersion: record.baseVersion,
    event,
    proposal,
    status: record.status as ChangeRecordView["status"],
    selectedOptionId: record.selectedOptionId,
    publishedVersion: record.publishedVersion,
    createdByMemberId: record.createdByMemberId,
    ...(stored.generation ? { generation: stored.generation } : {}),
    confirmations: record.confirmations.map((item) => ({
      memberId: item.memberId,
      optionId: item.optionId,
      decision: item.decision as "accept" | "decline",
      comment: item.comment,
      updatedAt: item.updatedAt.toISOString(),
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

async function loadChange(changeId: string, tripId: string) {
  const record = await prisma.changeEventRecord.findFirst({
    where: { id: changeId, tripId },
    include: { confirmations: true },
  });
  if (!record) {
    throw new MockServiceError(404, "CHANGE_NOT_FOUND", "找不到该变更事件");
  }
  return record;
}

export async function createChange(
  request: Request,
  tripId: string,
  rawInput: z.input<typeof createChangeSchema>,
): Promise<ChangeRecordView> {
  requireDatabaseMode();
  const parsedInput = createChangeSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const issue = parsedInput.error.issues[0];
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "变更事件参数不合法",
      issue?.path.join("."),
    );
  }
  const input = parsedInput.data;
  const context = await getActiveMemberContext(request, tripId);
  if (
    input.departingMemberId &&
    (input.departingMemberId !== context.member.id ||
      input.type !== "member_delay")
  )
    throw new MockServiceError(403, "FORBIDDEN", "只能报告本人的提前离开");
  if (input.departingMemberId) {
    const profile = await prisma.privateTripProfile.findUnique({
      where: { tripId_memberId: { tripId, memberId: context.member.id } },
    });
    const cutoff = profile
      ? (JSON.parse(profile.dataJson).availableUntil as string | null)
      : null;
    if (
      !cutoff ||
      !(input.impactedSegmentIds?.length || input.impactedBranchIds?.length)
    )
      throw new MockServiceError(
        400,
        "INVALID_REQUEST",
        "请先保存最晚参与时间并选择后续片段",
      );
  }
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: { members: true },
  });
  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
  }
  if (trip.status === "completed") {
    throw new MockServiceError(
      409,
      "TRIP_COMPLETED_LOCKED",
      "旅行已完成，不能创建新的变更事件",
    );
  }
  if (!trip.currentPlanId || trip.currentVersion === 0) {
    throw new MockServiceError(409, "PLAN_NOT_SELECTED", "请先发布旅行方案");
  }
  const version = await prisma.planVersion.findUnique({
    where: {
      tripId_version: {
        tripId,
        version: trip.currentVersion,
      },
    },
  });
  if (!version) {
    throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到当前方案版本");
  }
  const basePlan = TripPlanSchema.parse(
    parseJson(version.snapshotJson, "当前方案"),
  );
  if (input.departingMemberId) {
    const profile = await prisma.privateTripProfile.findUniqueOrThrow({
      where: { tripId_memberId: { tripId, memberId: context.member.id } },
    });
    const cutoff = Date.parse(JSON.parse(profile.dataJson).availableUntil);
    const segments = basePlan.sharedSegments.filter((s) =>
      input.impactedSegmentIds?.includes(s.id),
    );
    const branches = basePlan.branches.filter((s) =>
      input.impactedBranchIds?.includes(s.id),
    );
    if (
      !Number.isFinite(cutoff) ||
      segments.some(
        (s) =>
          !s.participantIds.includes(context.member.id) ||
          Date.parse(s.startAt) < cutoff,
      ) ||
      branches.some(
        (s) =>
          s.participantIds.length !== 1 ||
          s.participantIds[0] !== context.member.id ||
          Date.parse(s.startAt) < cutoff,
      )
    )
      throw new MockServiceError(
        400,
        "INVALID_IMPACT_SCOPE",
        "只能调整本人最晚参与时间之后的片段",
      );
  }
  const event = buildEvent({
    input,
    tripId,
    planId: trip.currentPlanId,
    planVersion: trip.currentVersion,
    basePlan,
    currentMemberIds: new Set(trip.members.map((member) => member.id)),
  });
  const destination =
    trip.destination?.trim() ||
    trip.destinationPreference?.trim() ||
    basePlan.title;
  const options = buildOptions(event, basePlan, destination);
  if (options.length === 0) {
    throw new MockServiceError(
      409,
      "NO_SAFE_CHANGE_OPTION",
      "没有不与成员返程分支冲突的可用变更方案",
    );
  }
  const fallbackProposal = LiveChangeProposalSchema.parse({
    eventId: event.id,
    tripId,
    basePlanVersion: trip.currentVersion,
    proposedVersion: trip.currentVersion + 1,
    urgency: event.urgency,
    ...(getUrgencyResponsePolicy(event.urgency).requiresSafetyBanner
      ? { safetyNotice: "请先确认集合点和现场安全，再执行调整。" }
      : {}),
    options,
    dataConfidence:
      event.source === "mock" ? "mock" : "estimated",
  });
  const aiResult = await generateLiveChangeProposal({
    event,
    basePlan,
    destination,
  });
  const proposal = aiResult.ok ? aiResult.proposal : fallbackProposal;
  const generation: ChangeRecordView["generation"] = aiResult.ok
    ? {
        providerMode: "live",
        model: aiResult.model,
        usedFallback: false,
      }
    : {
        providerMode: "mock-fallback",
        usedFallback: true,
        reason: aiResult.reason,
      };

  const record = await prisma.$transaction(async (tx) => {
    const created = await tx.changeEventRecord.create({
      data: {
        tripId,
        planId: trip.currentPlanId!,
        baseVersion: trip.currentVersion,
        type: event.type,
        urgency: event.urgency,
        title: event.title,
        description: event.description,
        occurredAt: new Date(event.occurredAt),
        impactedSegmentIdsJson: JSON.stringify(event.impactedSegmentIds),
        impactedBranchIdsJson: JSON.stringify(event.impactedBranchIds),
        impactedMemberIdsJson: JSON.stringify(event.impactedMemberIds),
        proposalJson: JSON.stringify({
          event,
          proposal,
          generation,
        }),
        createdByMemberId: context.member.id,
      },
      include: { confirmations: true },
    });

    await tx.notification.createMany({
      data: event.impactedMemberIds.map((memberId) => ({
        tripId,
        memberId,
        changeId: created.id,
        kind: "change_proposed",
        title: "旅行计划发生变化",
        message: `${event.title}，请查看替代方案并确认。`,
      })),
    });

    await tx.aiRunRecord.create({
      data: {
        tripId,
        stage: "live-change",
        providerMode: generation.providerMode,
        model: generation.model ?? "deterministic-fallback",
        promptVersion: "a-live-change-v2.0.0",
        toolCallsJson: "[]",
        blockedToolCallsJson: "[]",
        validation: "passed",
        validationErrorsJson: "[]",
        outputConfidence: proposal.dataConfidence,
        usedFallback: generation.usedFallback,
        durationMs: aiResult.ok ? aiResult.durationMs : 0,
      },
    });

    return created;
  });
  notifyTripLiveSync(tripId);

  return toChangeView(record);
}

export async function listChanges(request: Request, tripId: string) {
  requireDatabaseMode();
  await getActiveMemberContext(request, tripId);
  const records = await prisma.changeEventRecord.findMany({
    where: { tripId },
    include: { confirmations: true },
    orderBy: { createdAt: "desc" },
  });
  return records.map(toChangeView);
}

export async function getChange(
  request: Request,
  tripId: string,
  changeId: string,
) {
  requireDatabaseMode();
  await getActiveMemberContext(request, tripId);
  return toChangeView(await loadChange(changeId, tripId));
}

export async function confirmChange(
  request: Request,
  tripId: string,
  changeId: string,
  input: z.infer<typeof confirmChangeSchema>,
) {
  requireDatabaseMode();
  const context = await getActiveMemberContext(request, tripId);
  const record = await loadChange(changeId, tripId);
  if (record.status === "published") {
    throw new MockServiceError(
      409,
      "CHANGE_ALREADY_PUBLISHED",
      "已发布的变更不能再修改确认状态",
    );
  }
  const stored = JSON.parse(record.proposalJson) as {
    event: ChangeEvent;
    proposal: LiveChangeProposal;
  };

  if (!stored.event.impactedMemberIds.includes(context.member.id)) {
    throw new MockServiceError(403, "FORBIDDEN", "该成员不在变更影响范围内");
  }
  const selectedOption = stored.proposal.options.find(
    (option) => option.id === input.optionId,
  );
  if (!selectedOption) {
    throw new MockServiceError(
      404,
      "CHANGE_OPTION_NOT_FOUND",
      "找不到要确认的变更方案",
      "optionId",
    );
  }

  await prisma.changeConfirmation.upsert({
    where: {
      changeId_memberId: {
        changeId,
        memberId: context.member.id,
      },
    },
    create: {
      tripId,
      changeId,
      memberId: context.member.id,
      optionId: selectedOption.id,
      decision: input.decision,
      comment: input.comment,
    },
    update: {
      optionId: selectedOption.id,
      decision: input.decision,
      comment: input.comment,
    },
  });

  const confirmations = await prisma.changeConfirmation.findMany({
    where: { changeId },
  });
  const isForceMajeureDeparture = Boolean(stored.event.departingMemberId);
  const declined = isForceMajeureDeparture
    ? false
    : confirmations.some((item) => item.decision === "decline");
  const confirmedOption = stored.proposal.options.find((option) => {
    const acceptedForOption = new Set(
      confirmations
        .filter(
          (item) => item.decision === "accept" && item.optionId === option.id,
        )
        .map((item) => item.memberId),
    );
    if (isForceMajeureDeparture && stored.event.departingMemberId) {
      return acceptedForOption.has(stored.event.departingMemberId);
    }
    return stored.event.impactedMemberIds.every((memberId) =>
      acceptedForOption.has(memberId),
    );
  });
  const status = declined
    ? "declined"
    : confirmedOption
      ? "confirmed"
      : confirmations.some((item) => item.decision === "accept")
        ? "partially_confirmed"
        : "pending";

  await prisma.changeEventRecord.update({
    where: { id: changeId },
    data: {
      status,
      selectedOptionId: confirmedOption?.id ?? null,
    },
  });
  notifyTripLiveSync(tripId);

  return toChangeView(await loadChange(changeId, tripId));
}

export async function publishChange(params: {
  request: Request;
  tripId: string;
  changeId: string;
  input: z.infer<typeof publishChangeSchema>;
}) {
  requireDatabaseMode();
  const context = await getActiveMemberContext(params.request, params.tripId);
  if (context.member.role !== "organizer") {
    throw new MockServiceError(403, "FORBIDDEN", "只有发起人可以发布变更版本");
  }
  if (!params.input.userConfirmed) {
    throw new MockServiceError(
      400,
      "USER_CONFIRMATION_REQUIRED",
      "发布变更前必须明确确认",
    );
  }

  const record = await loadChange(params.changeId, params.tripId);
  const stored = JSON.parse(record.proposalJson) as {
    event: ChangeEvent;
    proposal: ReturnType<typeof LiveChangeProposalSchema.parse>;
  };
  const confirmations = await prisma.changeConfirmation.findMany({
    where: { changeId: params.changeId },
  });
  const accepted = new Set(
    confirmations
      .filter(
        (item) =>
          item.decision === "accept" &&
          item.optionId === record.selectedOptionId,
      )
      .map((item) => item.memberId),
  );
  const isForceMajeureDeparture = Boolean(stored.event.departingMemberId);
  const departureSatisfied =
    isForceMajeureDeparture &&
    stored.event.departingMemberId !== undefined &&
    accepted.has(stored.event.departingMemberId);
  if (
    !departureSatisfied &&
    !stored.event.impactedMemberIds.every((memberId) => accepted.has(memberId))
  ) {
    throw new MockServiceError(
      409,
      "CHANGE_NOT_CONFIRMED",
      "受影响成员尚未全部确认变更",
    );
  }
  if (record.status === "published") {
    throw new MockServiceError(
      409,
      "CHANGE_ALREADY_PUBLISHED",
      "该变更已经发布，不能重复发布",
    );
  }
  if (record.status !== "confirmed") {
    throw new MockServiceError(
      409,
      "CHANGE_NOT_CONFIRMED",
      "只有已确认的变更可以发布",
    );
  }
  if (record.selectedOptionId !== params.input.optionId) {
    throw new MockServiceError(
      409,
      "CHANGE_OPTION_NOT_CONFIRMED",
      "发布选项与受影响成员确认的选项不一致",
      "optionId",
    );
  }
  const option = stored.proposal.options.find(
    (item) => item.id === params.input.optionId,
  );
  if (!option) {
    throw new MockServiceError(
      404,
      "CHANGE_OPTION_NOT_FOUND",
      "找不到所选变更方案",
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const currentChange = await tx.changeEventRecord.findUnique({
      where: { id: params.changeId },
    });
    if (!currentChange) {
      throw new MockServiceError(404, "CHANGE_NOT_FOUND", "找不到该变更事件");
    }
    if (currentChange.status === "published") {
      throw new MockServiceError(
        409,
        "CHANGE_ALREADY_PUBLISHED",
        "该变更已经发布，不能重复发布",
      );
    }
    if (currentChange.status !== "confirmed") {
      throw new MockServiceError(
        409,
        "CHANGE_NOT_CONFIRMED",
        "只有已确认的变更可以发布",
      );
    }

    const trip = await tx.trip.findUnique({
      where: { id: params.tripId },
      include: { members: true },
    });
    if (!trip) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    if (
      trip.currentVersion !== params.input.baseVersion ||
      currentChange.baseVersion !== trip.currentVersion
    ) {
      throw new MockServiceError(
        409,
        "VERSION_CONFLICT",
        "方案已被更新，请加载最新版本后重试",
        "baseVersion",
      );
    }

    const blockingConfirmations = await tx.conflictConfirmation.findMany({
      where: { tripId: params.tripId },
    });
    const unresolvedBlockingConflictIds = getUnresolvedBlockingConflictIds(
      trip.workspaceJson,
      blockingConfirmations,
    );
    if (unresolvedBlockingConflictIds.length > 0) {
      throw new MockServiceError(
        409,
        "UNRESOLVED_BLOCKING_CONFLICT",
        `仍有未解决的阻塞冲突：${unresolvedBlockingConflictIds.join(", ")}`,
        "conflicts",
      );
    }

    const version = await tx.planVersion.findUnique({
      where: {
        tripId_version: {
          tripId: params.tripId,
          version: trip.currentVersion,
        },
      },
    });
    if (!version) {
      throw new MockServiceError(404, "PLAN_NOT_FOUND", "找不到当前方案版本");
    }

    const basePlan = TripPlanSchema.parse(JSON.parse(version.snapshotJson));
    const members: ContractMember[] = trip.members.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role === "organizer" ? "organizer" : "member",
      maxBudgetCents: member.maxBudget,
    }));
    const nextStatus = trip.status === "traveling" ? "traveling" : "confirmed";
    const timeConflicts = validateOptionTimeConflicts(
      basePlan,
      stored.event,
      option,
    );
    if (timeConflicts.length > 0) {
      throw new MockServiceError(
        409,
        "CHANGE_TIME_CONFLICT",
        timeConflicts.join("; "),
        "optionId",
      );
    }

    const persistedCostRows = await tx.costItem.findMany({
      where: { tripId: params.tripId },
    });
    const costItemsById = new Map(
      basePlan.costItems.map((cost) => [cost.id, cost]),
    );
    for (const cost of persistedCostRows) {
      costItemsById.set(cost.id, {
        id: cost.id,
        title: cost.title,
        amountCents: cost.amountCents,
        scope: cost.scope as TripPlan["costItems"][number]["scope"],
        participantIds: JSON.parse(cost.participantIdsJson) as string[],
        ...(cost.payerId ? { payerId: cost.payerId } : {}),
        source: cost.source as TripPlan["costItems"][number]["source"],
      });
    }
    const planForApply: TripPlan = {
      ...basePlan,
      costItems: Array.from(costItemsById.values()),
    };

    let updatedPlan: TripPlan;
    try {
      updatedPlan = applyApprovedLiveChangeOption({
        basePlan: planForApply,
        members,
        event: stored.event,
        option,
        userConfirmed: true,
        tripStatus: trip.status as TripPlan["status"],
        nextStatus,
        failOnBudgetOverrun: true,
      });
    } catch (error) {
      throw new MockServiceError(
        409,
        "CHANGE_NOT_APPLICABLE",
        error instanceof Error ? error.message : "变更无法应用",
      );
    }

    const publishedAt = new Date();
    const newVersion = trip.currentVersion + 1;

    await tx.planVersion.updateMany({
      where: { tripId: params.tripId, status: "published" },
      data: { status: "superseded" },
    });
    await tx.planVersion.create({
      data: {
        tripId: params.tripId,
        planId: record.planId,
        version: newVersion,
        status: "published",
        snapshotJson: JSON.stringify({
          ...updatedPlan,
          status: nextStatus,
          version: newVersion,
          isDemo: false,
        } satisfies FinalTripPlan),
        publishedByMemberId: context.member.id,
        publishedAt,
      },
    });
    for (const cost of option.incrementalCostItems) {
      await tx.costItem.upsert({
        where: { id: cost.id },
        create: {
          id: cost.id,
          tripId: params.tripId,
          title: cost.title,
          category: "change",
          amountCents: cost.amountCents,
          scope: cost.scope,
          participantIdsJson: JSON.stringify(cost.participantIds),
          payerId: cost.payerId ?? null,
          source: cost.source,
          status: "estimated",
        },
        update: {
          title: cost.title,
          category: "change",
          amountCents: cost.amountCents,
          scope: cost.scope,
          participantIdsJson: JSON.stringify(cost.participantIds),
          payerId: cost.payerId ?? null,
          source: cost.source,
          status: "estimated",
        },
      });
    }
    await tx.trip.update({
      where: { id: params.tripId },
      data: {
        currentVersion: newVersion,
        currentPlanId: record.planId,
        publishedByMemberId: context.member.id,
        publishedAt,
        status: nextStatus,
      },
    });
    await tx.changeEventRecord.update({
      where: { id: params.changeId },
      data: {
        status: "published",
        selectedOptionId: option.id,
        publishedVersion: newVersion,
      },
    });
    await tx.notification.createMany({
      data: stored.event.impactedMemberIds.map((memberId) => ({
        tripId: params.tripId,
        memberId,
        changeId: params.changeId,
        kind: "change_published",
        title: "旅行变更已发布",
        message: `${option.title}，当前方案已更新到v${newVersion}。`,
      })),
    });

    return {
      updatedPlan,
      newVersion,
    };
  });
  notifyTripLiveSync(params.tripId);

  return {
    change: toChangeView(await loadChange(params.changeId, params.tripId)),
    plan: result.updatedPlan,
    newVersion: result.newVersion,
  };
}

export async function listNotifications(
  request: Request,
  tripId: string,
): Promise<AppNotification[]> {
  requireDatabaseMode();
  const context = await getActiveMemberContext(request, tripId);
  const rows = await prisma.notification.findMany({
    where: {
      tripId,
      memberId: context.member.id,
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    tripId: row.tripId,
    memberId: row.memberId,
    changeId: row.changeId,
    kind: row.kind,
    title: row.title,
    message: row.message,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function markNotificationRead(
  request: Request,
  tripId: string,
  notificationId: string,
): Promise<AppNotification> {
  requireDatabaseMode();
  const context = await getActiveMemberContext(request, tripId);
  const result = await prisma.notification.updateMany({
    where: {
      id: notificationId,
      tripId,
      memberId: context.member.id,
    },
    data: { readAt: new Date() },
  });
  if (result.count === 0) {
    throw new MockServiceError(404, "NOTIFICATION_NOT_FOUND", "找不到该通知");
  }
  notifyTripLiveSync(tripId);
  const row = await prisma.notification.findUnique({
    where: { id: notificationId },
  });
  if (!row) {
    throw new MockServiceError(404, "NOTIFICATION_NOT_FOUND", "找不到该通知");
  }
  return {
    id: row.id,
    tripId: row.tripId,
    memberId: row.memberId,
    changeId: row.changeId,
    kind: row.kind,
    title: row.title,
    message: row.message,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
