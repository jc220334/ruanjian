import type { z } from "zod";

import {
  MEMBER_SESSION_COOKIE,
  MEMBER_SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/session";
import {
  createOpaqueToken,
  createRecoveryCode,
  hashOpaqueToken,
  hashRecoveryCode,
} from "@/lib/auth/token";
import {
  buildConsensusBoard,
  detectDeterministicConflicts,
  mergeAndDeduplicateConflicts,
  type Member as ContractMember,
} from "@/ai";
import {
  assertInviteTokenActive,
  createInviteTokenDates,
  getInviteTokenState,
} from "@/lib/invite-token";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import { toMemberAgeBand } from "@/lib/member-age";
import { MockServiceError } from "@/lib/mock-services/errors";
import { createTripSchema } from "@/lib/mock-services/trip-service";
import { normalizeGovernance } from "@/lib/services/governance-service";
import type {
  ConsensusCard,
  ConsensusConflict,
  MemberSignal,
  OrganizerInviteLink,
  TripGovernanceState,
  TripLodging,
  TripTaskItem,
  TripWorkspaceV04,
} from "@/types/trip";

type CreateTripInput = z.infer<typeof createTripSchema>;

export type StoredWorkspace = {
  signals: MemberSignal[];
  consensus: ConsensusCard;
  materialApplication?: {
    idempotencyKeys: string[];
    lastUpdatedAt: string | null;
  };
  tasks?: TripTaskItem[];
  settledTransferKeys?: string[];
  lodging?: TripLodging | null;
  governance?: TripGovernanceState;
  [key: string]: unknown;
};

function emptyConsensus(): ConsensusCard {
  return {
    agreed: [],
    conflicts: [],
    unknowns: [],
  };
}

export function parseWorkspaceJson(raw: string): StoredWorkspace {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredWorkspace>;
    return {
      ...parsed,
      signals: Array.isArray(parsed.signals) ? parsed.signals : [],
      consensus: parsed.consensus ?? emptyConsensus(),
      materialApplication: parsed.materialApplication,
    };
  } catch {
    return {
      signals: [],
      consensus: emptyConsensus(),
    };
  }
}

export async function updateTripWorkspaceOptimistic(
  tripId: string,
  updater: (current: StoredWorkspace) => StoredWorkspace,
  maxRetries = 3,
): Promise<StoredWorkspace> {
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const current = await prisma.trip.findUnique({
      where: { id: tripId },
      select: { version: true, workspaceJson: true },
    });
    if (!current) {
      throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行");
    }
    const nextWorkspace = updater(parseWorkspaceJson(current.workspaceJson));
    const updated = await prisma.trip.updateMany({
      where: {
        id: tripId,
        version: current.version,
      },
      data: {
        version: { increment: 1 },
        workspaceJson: JSON.stringify(nextWorkspace),
      },
    });
    if (updated.count === 1) {
      return nextWorkspace;
    }
  }
  throw new MockServiceError(
    409,
    "VERSION_CONFLICT",
    "行程刚被其他成员更新，请刷新后重试",
  );
}

function resolveConsensus(
  consensus: ConsensusCard,
  confirmations: Array<{
    conflictId: string;
    memberId: string;
    decision: string;
    updatedAt: Date;
  }>,
): ConsensusCard {
  return {
    ...consensus,
    conflicts: consensus.conflicts.map((conflict) => {
      const matching = confirmations.filter(
        (item) => item.conflictId === conflict.id,
      );
      const confirmedByMemberIds = matching
        .filter((item) => item.decision === "accept")
        .map((item) => item.memberId);
      const declinedByMemberIds = matching
        .filter((item) => item.decision === "decline")
        .map((item) => item.memberId);

      let resolutionStatus: ConsensusConflict["resolutionStatus"] =
        "unresolved";

      if (declinedByMemberIds.length > 0) {
        resolutionStatus = "declined";
      } else if (
        conflict.memberIds.length > 0 &&
        conflict.memberIds.every((memberId) =>
          confirmedByMemberIds.includes(memberId),
        )
      ) {
        resolutionStatus = "resolved";
      } else if (confirmedByMemberIds.length > 0) {
        resolutionStatus = "partially_resolved";
      }

      return {
        ...conflict,
        resolutionStatus,
        confirmedByMemberIds,
        declinedByMemberIds,
      };
    }),
  };
}

function latestDate(...dates: Date[]): Date {
  return new Date(Math.max(...dates.map((date) => date.getTime())));
}

export async function createTripInDatabase(input: CreateTripInput): Promise<{
  tripId: string;
  memberId: string;
  sessionToken: string;
  sessionExpiresAt: Date;
  shareToken: string;
  recoveryCode: string;
}> {
  const shareToken = createOpaqueToken();
  const inviteDates = createInviteTokenDates();
  const shareTokenCreatedAt = inviteDates.createdAt;
  const shareTokenExpiresAt = inviteDates.expiresAt;
  const sessionToken = createOpaqueToken();
  const recoveryCode = createRecoveryCode();
  const sessionExpiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );

  const result = await prisma.$transaction(async (tx) => {
    const trip = await tx.trip.create({
      data: {
        title: input.title,
        origin: input.origin,
        destinationPreference: input.destinationPreference ?? null,
        expectedMemberCount: input.expectedMemberCount,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
        status: "collecting",
        shareToken,
        shareTokenCreatedAt,
        shareTokenExpiresAt,
        workspaceJson: JSON.stringify({
          signals: [],
          consensus: emptyConsensus(),
        } satisfies StoredWorkspace),
      },
    });

    const organizer = await tx.member.create({
      data: {
        tripId: trip.id,
        name: input.organizer.name,
        role: "organizer",
        age: input.organizer.age ?? null,
        maxBudget: input.organizer.maxBudgetCents,
        recoveryCodeHash: hashRecoveryCode(recoveryCode),
      },
    });

    const signals: MemberSignal[] = (input.initialConstraints ?? [])
      .filter((constraint) => constraint.memberName === input.organizer.name)
      .map((constraint, index) => ({
        id: `signal-${organizer.id}-${index + 1}`,
        memberId: organizer.id,
        kind:
          constraint.hardness === "hard"
            ? "hard_constraint"
            : "preference",
        hardness: constraint.hardness,
        status: "pending",
        content: constraint.content,
        source: {
          type: "member_input",
          label: "发起人填写",
          quote: constraint.content,
        },
        updatedAt: new Date().toISOString(),
      }));

    const unresolvedInitialConstraints = (input.initialConstraints ?? [])
      .filter((constraint) => constraint.memberName !== input.organizer.name)
      .map((constraint, index) => ({
        id: `initial-constraint-${index + 1}`,
        question: `${constraint.memberName}加入后确认：${constraint.content}`,
        affectedMemberIds: [],
      }));

    await tx.trip.update({
      where: { id: trip.id },
      data: {
        workspaceJson: JSON.stringify({
          signals,
          consensus: {
            agreed: input.sharedPreferences ?? [],
            conflicts: [],
            unknowns: unresolvedInitialConstraints,
          },
        } satisfies StoredWorkspace),
      },
    });

    await tx.memberSession.create({
      data: {
        memberId: organizer.id,
        tokenHash: hashOpaqueToken(sessionToken),
        expiresAt: sessionExpiresAt,
      },
    });

    return {
      tripId: trip.id,
      memberId: organizer.id,
    };
  });

  return {
    ...result,
    sessionToken,
    sessionExpiresAt,
    shareToken,
    recoveryCode,
  };
}

export async function getInvitePreview(tripId: string, shareToken: string) {
  const trip = await prisma.trip.findFirst({
    where: {
      id: tripId,
      shareToken,
    },
    include: {
      members: {
        where: { role: "organizer" },
        take: 1,
      },
    },
  });

  if (!trip) {
    throw new MockServiceError(
      404,
      "TRIP_NOT_FOUND",
      "邀请无效或旅行不存在",
    );
  }
  assertInviteTokenActive(trip);

  return {
    tripId: trip.id,
    title: trip.title,
    startAt: trip.startAt.toISOString(),
    endAt: trip.endAt.toISOString(),
    organizerName: trip.members[0]?.name ?? "发起人",
    isDemo: false,
  };
}

export async function getOrganizerInviteLink(
  request: Request,
  tripId: string,
): Promise<OrganizerInviteLink> {
  const context = await getActiveMemberContext(request, tripId);

  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以获取邀请链接",
    );
  }

  const status = getInviteTokenState(context.trip);
  return {
    tripId,
    shareToken: context.trip.shareToken,
    invitePath:
      status === "active"
        ? `/trips/${tripId}/join?invite=${encodeURIComponent(
            context.trip.shareToken,
          )}`
        : null,
    expiresAt: context.trip.shareTokenExpiresAt?.toISOString() ?? null,
    status,
    isDemo: false,
  };
}

export async function rotateOrganizerInviteLink(
  request: Request,
  tripId: string,
): Promise<OrganizerInviteLink> {
  const context = await getActiveMemberContext(request, tripId);
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以重新生成邀请链接",
    );
  }

  const shareToken = createOpaqueToken();
  const inviteDates = createInviteTokenDates();
  const shareTokenCreatedAt = inviteDates.createdAt;
  const shareTokenExpiresAt = inviteDates.expiresAt;
  await prisma.trip.update({
    where: { id: tripId },
    data: {
      shareToken,
      shareTokenCreatedAt,
      shareTokenExpiresAt,
      shareTokenRevokedAt: null,
    },
  });
  notifyTripLiveSync(tripId);
  return {
    tripId,
    shareToken,
    invitePath: `/trips/${tripId}/join?invite=${encodeURIComponent(
      shareToken,
    )}`,
    expiresAt: shareTokenExpiresAt.toISOString(),
    status: "active",
    isDemo: false,
  };
}

export async function revokeOrganizerInviteLink(
  request: Request,
  tripId: string,
): Promise<OrganizerInviteLink> {
  const context = await getActiveMemberContext(request, tripId);
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以撤销邀请链接",
    );
  }
  const revokedAt = new Date();
  await prisma.trip.update({
    where: { id: tripId },
    data: { shareTokenRevokedAt: revokedAt },
  });
  notifyTripLiveSync(tripId);
  return {
    tripId,
    shareToken: context.trip.shareToken,
    invitePath: null,
    expiresAt: context.trip.shareTokenExpiresAt?.toISOString() ?? null,
    status: "revoked",
    isDemo: false,
  };
}

export async function deleteTripForOrganizer(params: {
  request: Request;
  tripId: string;
}): Promise<{ deletedTripId: string }> {
  const context = await getActiveMemberContext(
    params.request,
    params.tripId,
  );
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以移除整趟旅行计划",
    );
  }
  await prisma.trip.delete({ where: { id: params.tripId } });
  notifyTripLiveSync(params.tripId);
  return { deletedTripId: params.tripId };
}

export async function updateDatabaseTripDates(params: {
  request: Request;
  tripId: string;
  startAt: string;
  endAt: string;
}): Promise<{ tripId: string; startAt: string; endAt: string }> {
  const context = await getActiveMemberContext(
    params.request,
    params.tripId,
  );
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以修改旅行日期",
    );
  }
  if (context.trip.currentVersion > 0) {
    throw new MockServiceError(
      409,
      "VERSION_CONFLICT",
      "方案已经发布，不能直接修改旅行日期",
    );
  }
  const start = new Date(params.startAt);
  const end = new Date(params.endAt);
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end.getTime() <= start.getTime()
  ) {
    throw new MockServiceError(
      400,
      "INVALID_DATE_RANGE",
      "返程时间必须晚于出发时间",
      "endAt",
    );
  }
  const updated = await prisma.trip.update({
    where: { id: params.tripId },
    data: { startAt: start, endAt: end },
    select: { id: true, startAt: true, endAt: true },
  });
  notifyTripLiveSync(params.tripId);
  return {
    tripId: updated.id,
    startAt: updated.startAt.toISOString(),
    endAt: updated.endAt.toISOString(),
  };
}

export async function updateDatabaseLodging(params: {
  request: Request;
  tripId: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}): Promise<TripLodging> {
  const context = await getActiveMemberContext(
    params.request,
    params.tripId,
  );
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有发起人可以设置共同住宿地点",
    );
  }
  const stored = parseWorkspaceJson(context.trip.workspaceJson);
  const lodging: TripLodging = {
    name: params.name,
    address: params.address,
    latitude: params.latitude,
    longitude: params.longitude,
    updatedAt: new Date().toISOString(),
    updatedByMemberId: context.member.id,
  };
  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        lodging,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);
  return lodging;
}

export async function getDatabaseWorkspace(
  request: Request,
  tripId: string,
): Promise<TripWorkspaceV04> {
  await getActiveMemberContext(request, tripId);
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      members: { orderBy: { createdAt: "asc" } },
      confirmations: true,
    },
  });

  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const stored = parseWorkspaceJson(trip.workspaceJson);
  const consensus = resolveConsensus(stored.consensus, trip.confirmations);
  const unresolvedBlockingConflicts = consensus.conflicts.filter(
    (conflict) =>
      conflict.severity === "blocking" &&
      conflict.resolutionStatus !== "resolved",
  );
  const pendingConflictMemberIds = Array.from(
    new Set(
      unresolvedBlockingConflicts.flatMap((conflict) =>
        conflict.memberIds.filter(
          (memberId) => !conflict.confirmedByMemberIds.includes(memberId),
        ),
      ),
    ),
  );
  const latestUpdate = latestDate(
    trip.updatedAt,
    ...trip.confirmations.map((item) => item.updatedAt),
  );
  const materialUpdatedAt = stored.materialApplication?.lastUpdatedAt
    ? new Date(stored.materialApplication.lastUpdatedAt)
    : null;
  const effectiveUpdatedAt =
    materialUpdatedAt && materialUpdatedAt.getTime() > latestUpdate.getTime()
      ? materialUpdatedAt
      : latestUpdate;

  return {
    trip: {
      id: trip.id,
      title: trip.title,
      origin: trip.origin,
      destinationPreference: trip.destinationPreference,
      expectedMemberCount: trip.expectedMemberCount,
      startAt: trip.startAt.toISOString(),
      endAt: trip.endAt.toISOString(),
      status: trip.status as TripWorkspaceV04["trip"]["status"],
      isDemo: false,
    },
    members: trip.members.map((member) => ({
      id: member.id,
      name: member.name,
      role: member.role === "organizer" ? "organizer" : "member",
      budgetStatus: member.maxBudget == null ? "not_shared" : "within",
      ageBand: toMemberAgeBand(member.age),
    })),
    signals: stored.signals,
    consensus,
    lodging: stored.lodging ?? null,
    governance: normalizeGovernance(stored.governance),
    nextPage: `/trips/${trip.id}/plans`,
    sharedState: {
      currentPlanId: trip.currentPlanId,
      currentVersion: trip.currentVersion,
      publishedByMemberId: trip.publishedByMemberId,
      publishedAt: trip.publishedAt?.toISOString() ?? null,
      lastUpdatedAt: effectiveUpdatedAt.toISOString(),
      pendingConflictMemberIds,
      unresolvedBlockingConflictIds: unresolvedBlockingConflicts.map(
        (conflict) => conflict.id,
      ),
    },
  };
}

export async function updateDatabaseSignal(params: {
  request: Request;
  tripId: string;
  signalId: string;
  action: "confirm" | "edit" | "reject";
  content?: string;
  hardness?: "hard" | "soft" | "unknown";
  reason?: string;
}): Promise<MemberSignal> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: { members: true },
  });

  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const stored = parseWorkspaceJson(trip.workspaceJson);
  const signal = stored.signals.find((item) => item.id === params.signalId);

  if (!signal) {
    throw new MockServiceError(
      404,
      "SIGNAL_NOT_FOUND",
      "找不到这条约束",
      "signalId",
    );
  }

  if (
    context.member.role !== "organizer" &&
    signal.memberId !== context.member.id
  ) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只能修改与自己相关的信号",
    );
  }

  if (context.member.role === "organizer" && signal.memberId !== context.member.id) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "发起人不能静默修改他人的硬约束",
    );
  }

  if (params.action === "edit") {
    if (!params.content?.trim()) {
      throw new MockServiceError(
        400,
        "INVALID_REQUEST",
        "修改信号时必须提供内容",
        "content",
      );
    }
    signal.content = params.content.trim();
    if (params.hardness) {
      signal.hardness = params.hardness;
    }
    signal.status = "confirmed";
    signal.source = {
      type: "user_correction",
      label: "成员修改",
      quote: signal.content,
    };
  } else if (params.action === "confirm") {
    signal.status = "confirmed";
  } else {
    signal.status = "rejected";
    signal.source = {
      type: "user_correction",
      label: "成员否定",
      quote: params.reason,
    };
  }

  signal.updatedAt = new Date().toISOString();

  const members: ContractMember[] = trip.members.map((member) => ({
    id: member.id,
    name: member.name,
    role: member.role === "organizer" ? "organizer" : "member",
    maxBudgetCents: member.maxBudget,
  }));
  const ruleConflicts = detectDeterministicConflicts({
    members,
    signals: stored.signals,
  });
  const priorById = new Map(
    stored.consensus.conflicts.map((conflict) => [
      conflict.id,
      conflict,
    ]),
  );
  const mergedConflicts = mergeAndDeduplicateConflicts(
    ruleConflicts,
    stored.consensus.conflicts,
  ).map((conflict) => {
    const prior = priorById.get(conflict.id);
    return prior
      ? {
          ...conflict,
          resolutionStatus: prior.resolutionStatus,
          confirmedByMemberIds: prior.confirmedByMemberIds,
          declinedByMemberIds: prior.declinedByMemberIds,
        }
      : conflict;
  });
  stored.consensus = buildConsensusBoard({
    signals: stored.signals,
    conflicts: mergedConflicts,
    unknowns: stored.consensus.unknowns,
  });

  await prisma.trip.update({
    where: { id: params.tripId },
    data: {
      workspaceJson: JSON.stringify({
        ...stored,
        signals: stored.signals,
        consensus: stored.consensus,
      } satisfies StoredWorkspace),
    },
  });
  notifyTripLiveSync(params.tripId);

  return signal;
}

export async function confirmDatabaseConflict(params: {
  request: Request;
  tripId: string;
  conflictId: string;
  memberId: string;
  decision: "accept" | "decline";
  comment?: string;
}): Promise<ConsensusConflict> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  const trip = await prisma.trip.findUnique({
    where: { id: params.tripId },
    include: { confirmations: true },
  });

  if (!trip) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  if (context.member.id !== params.memberId) {
    throw new MockServiceError(403, "FORBIDDEN", "不能代替其他成员确认冲突");
  }

  const stored = parseWorkspaceJson(trip.workspaceJson);
  const conflict = stored.consensus.conflicts.find(
    (item) => item.id === params.conflictId,
  );

  if (!conflict) {
    throw new MockServiceError(
      404,
      "CONFLICT_NOT_FOUND",
      "找不到该冲突",
      "conflictId",
    );
  }

  if (!conflict.memberIds.includes(params.memberId)) {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "该成员不在冲突影响范围内",
    );
  }

  await prisma.conflictConfirmation.upsert({
    where: {
      tripId_conflictId_memberId: {
        tripId: params.tripId,
        conflictId: params.conflictId,
        memberId: params.memberId,
      },
    },
    create: {
      tripId: params.tripId,
      conflictId: params.conflictId,
      memberId: params.memberId,
      decision: params.decision,
      comment: params.comment,
    },
    update: {
      decision: params.decision,
      comment: params.comment,
    },
  });

  const confirmations = await prisma.conflictConfirmation.findMany({
    where: { tripId: params.tripId },
  });
  notifyTripLiveSync(params.tripId);
  const hydrated = resolveConsensus(stored.consensus, confirmations);

  return hydrated.conflicts.find(
    (item) => item.id === params.conflictId,
  )!;
}

export function isDatabaseMode(): boolean {
  return process.env.TRIP_DATA_MODE === "db";
}

export const sessionCookieName = MEMBER_SESSION_COOKIE;
