import type { Member, MemberSession, Trip } from "@prisma/client";

import {
  buildConsensusBoard,
  canLeaveTrip,
  canRemoveTripMember,
  type TripStatus as ContractTripStatus,
} from "@/ai";
import {
  MEMBER_SESSION_MAX_AGE_SECONDS,
  readAllSessionTokens,
  readSessionToken,
} from "@/lib/auth/session";
import {
  createOpaqueToken,
  createRecoveryCode,
  hashOpaqueToken,
  hashPersonalPin,
  hashRecoveryCode,
  normalizeRecoveryCode,
  validatePersonalPin,
  verifyPersonalPin,
} from "@/lib/auth/token";
import { prisma } from "@/lib/db";
import { assertInviteTokenActive } from "@/lib/invite-token";
import { MockServiceError } from "@/lib/mock-services/errors";
import {
  assertPinNotLockedPersistent,
  clearPinFailuresPersistent,
  consumeRecoveryAttemptQuotaPersistent,
  recordPinFailurePersistent,
} from "@/lib/security/rate-limit";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import { normalizeGovernance } from "@/lib/services/governance-service";
import type {
  ConsensusCard,
  MemberSession as MemberSessionView,
  MemberSignal,
  MyTripListItem,
  ParticipationMode,
  TripGovernanceState,
  TripStatus,
} from "@/types/trip";

export type ActiveMemberContext = {
  member: Member;
  session: MemberSession;
  trip: Trip;
};

function toMemberView(member: Member): MemberSessionView {
  return {
    memberId: member.id,
    name: member.name,
    role: member.role === "organizer" ? "organizer" : "member",
    budgetStatus: "not_shared",
  };
}

export async function getActiveMemberContext(
  request: Request,
  tripId: string,
): Promise<ActiveMemberContext> {
  const token = readSessionToken(request, tripId);

  if (!token) {
    throw new MockServiceError(401, "SESSION_INVALID", "成员身份已失效");
  }

  const session = await prisma.memberSession.findUnique({
    where: { tokenHash: hashOpaqueToken(token) },
    include: {
      member: {
        include: { trip: true },
      },
    },
  });

  if (
    !session ||
    session.revokedAt ||
    session.expiresAt.getTime() <= Date.now() ||
    session.member.tripId !== tripId
  ) {
    throw new MockServiceError(401, "SESSION_INVALID", "成员身份已失效");
  }

  return {
    member: session.member,
    session,
    trip: session.member.trip,
  };
}

export async function findExistingTripSession(
  request: Request,
  tripId: string,
): Promise<MemberSessionView | null> {
  const token = readSessionToken(request, tripId);

  if (!token) {
    return null;
  }

  const session = await prisma.memberSession.findUnique({
    where: { tokenHash: hashOpaqueToken(token) },
    include: { member: true },
  });

  if (
    !session ||
    session.revokedAt ||
    session.expiresAt.getTime() <= Date.now() ||
    session.member.tripId !== tripId
  ) {
    return null;
  }

  return toMemberView(session.member);
}

export async function createMemberSession(params: {
  tripId: string;
  shareToken: string;
  name: string;
  age?: number;
  maxBudgetCents?: number;
  participationMode?: ParticipationMode;
  pin?: string;
}): Promise<{
  member: MemberSessionView;
  token: string;
  expiresAt: Date;
  recoveryCode: string;
}> {
  let validatedPin: string | null = null;
  if (params.pin !== undefined && params.pin.trim() !== "") {
    const check = validatePersonalPin(params.pin);
    if (!check.valid) {
      throw new MockServiceError(400, "INVALID_PIN", check.reason, "pin");
    }
    validatedPin = check.pin;
  }
  const trip = await prisma.trip.findFirst({
    where: {
      id: params.tripId,
      shareToken: params.shareToken,
    },
    include: {
      members: {
        where: { role: "organizer" },
        select: { id: true },
        take: 1,
      },
    },
  });

  if (!trip) {
    throw new MockServiceError(
      404,
      "TRIP_NOT_FOUND",
      "邀请无效或旅行不存在",
      "shareToken",
    );
  }
  assertInviteTokenActive(trip);

  const token = createOpaqueToken();
  const recoveryCode = createRecoveryCode();
  const expiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );

  const result = await prisma.$transaction(async (tx) => {
    const member = await tx.member.create({
      data: {
        tripId: trip.id,
        name: params.name,
        role: "member",
        age: params.age ?? null,
        maxBudget: params.maxBudgetCents ?? null,
        recoveryCodeHash: hashRecoveryCode(recoveryCode),
      },
    });

    await tx.memberSession.create({
      data: {
        memberId: member.id,
        tokenHash: hashOpaqueToken(token),
        expiresAt,
      },
    });

    if (validatedPin) {
      await tx.privateTripProfile.upsert({
        where: {
          tripId_memberId: {
            tripId: trip.id,
            memberId: member.id,
          },
        },
        create: {
          tripId: trip.id,
          memberId: member.id,
          dataJson: JSON.stringify({
            pinHash: hashPersonalPin(trip.id, member.id, validatedPin),
            pinSetAt: new Date().toISOString(),
          }),
        },
        update: {
          dataJson: JSON.stringify({
            pinHash: hashPersonalPin(trip.id, member.id, validatedPin),
            pinSetAt: new Date().toISOString(),
          }),
        },
      });
    }

    if (params.participationMode) {
      let parsedWorkspace: Record<string, unknown> = {};
      try {
        parsedWorkspace = JSON.parse(trip.workspaceJson) as Record<
          string,
          unknown
        >;
      } catch {
        parsedWorkspace = {};
      }
      const governance = normalizeGovernance(
        parsedWorkspace.governance as Parameters<typeof normalizeGovernance>[0],
      );
      const organizerId = trip.members[0]?.id ?? null;
      const mode: ParticipationMode =
        params.participationMode === "delegated" && !organizerId
          ? "follow_group"
          : params.participationMode;
      governance.memberPreferences[member.id] = {
        memberId: member.id,
        participationMode: mode,
        proxyMemberId: mode === "delegated" ? organizerId : null,
        updatedAt: new Date().toISOString(),
      };
      await tx.trip.update({
        where: { id: trip.id },
        data: {
          workspaceJson: JSON.stringify({
            ...parsedWorkspace,
            governance,
          }),
        },
      });
    }

    return member;
  });
  notifyTripLiveSync(trip.id);

  return {
    member: toMemberView(result),
    token,
    expiresAt,
    recoveryCode,
  };
}

export async function createOrganizerSession(params: {
  tripId: string;
  memberId: string;
}): Promise<{
  token: string;
  expiresAt: Date;
}> {
  const token = createOpaqueToken();
  const expiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );

  await prisma.memberSession.create({
    data: {
      memberId: params.memberId,
      tokenHash: hashOpaqueToken(token),
      expiresAt,
    },
  });

  return { token, expiresAt };
}

export async function getCurrentMember(
  request: Request,
  tripId: string,
): Promise<MemberSessionView> {
  const context = await getActiveMemberContext(request, tripId);
  return toMemberView(context.member);
}

export async function revokeCurrentSession(
  request: Request,
  tripId?: string,
): Promise<void> {
  const tokens = tripId
    ? (() => {
        const token = readSessionToken(request, tripId);
        return token ? [token] : [];
      })()
    : readAllSessionTokens(request);

  if (!tokens.length) {
    return;
  }

  await prisma.memberSession.updateMany({
    where: {
      tokenHash: { in: tokens.map(hashOpaqueToken) },
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}

export async function listTripsForRequest(
  request: Request,
): Promise<MyTripListItem[]> {
  const tokens = readAllSessionTokens(request);
  if (!tokens.length) {
    return [];
  }

  const now = new Date();
  const sessions = await prisma.memberSession.findMany({
    where: {
      tokenHash: { in: tokens.map(hashOpaqueToken) },
      revokedAt: null,
      expiresAt: { gt: now },
    },
    include: {
      member: {
        include: {
          trip: {
            include: {
              _count: {
                select: { members: true },
              },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const byTripId = new Map<string, MyTripListItem>();
  for (const session of sessions) {
    const { member } = session;
    const { trip } = member;
    if (byTripId.has(trip.id)) {
      continue;
    }
    byTripId.set(trip.id, {
      tripId: trip.id,
      title: trip.title,
      origin: trip.origin,
      destinationPreference: trip.destinationPreference,
      startAt: trip.startAt.toISOString(),
      endAt: trip.endAt.toISOString(),
      status: trip.status as TripStatus,
      memberCount: trip._count.members,
      currentVersion: trip.currentVersion,
      updatedAt: trip.updatedAt.toISOString(),
      myMemberId: member.id,
      myMemberName: member.name,
      myRole: member.role === "organizer" ? "organizer" : "member",
      nextPage:
        trip.currentVersion > 0
          ? `/trips/${trip.id}/plan`
          : `/trips/${trip.id}/collaborate`,
    });
  }

  return Array.from(byTripId.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

export async function rotateMemberRecoveryCode(
  request: Request,
  tripId: string,
): Promise<{ recoveryCode: string }> {
  const context = await getActiveMemberContext(request, tripId);
  const recoveryCode = createRecoveryCode();
  await prisma.member.update({
    where: { id: context.member.id },
    data: { recoveryCodeHash: hashRecoveryCode(recoveryCode) },
  });
  return { recoveryCode };
}

export async function recoverMemberSession(params: {
  tripId: string;
  recoveryCode: string;
}): Promise<{
  member: MemberSessionView;
  token: string;
  expiresAt: Date;
}> {
  await consumeRecoveryAttemptQuotaPersistent(params.tripId);
  const normalized = normalizeRecoveryCode(params.recoveryCode);
  if (normalized.length < 8) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "请输入完整的身份恢复码",
      "recoveryCode",
    );
  }

  const member = await prisma.member.findFirst({
    where: {
      tripId: params.tripId,
      recoveryCodeHash: hashRecoveryCode(normalized),
    },
  });

  if (!member) {
    throw new MockServiceError(
      401,
      "INVALID_RECOVERY_CODE",
      "恢复码无效或与当前旅行不匹配",
      "recoveryCode",
    );
  }

  const token = createOpaqueToken();
  const expiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );
  await prisma.memberSession.create({
    data: {
      memberId: member.id,
      tokenHash: hashOpaqueToken(token),
      expiresAt,
    },
  });

  return {
    member: toMemberView(member),
    token,
    expiresAt,
  };
}

export async function setMemberPersonalPin(params: {
  request: Request;
  tripId: string;
  pin: string;
}): Promise<{ pinSet: true; pinSetAt: string }> {
  const check = validatePersonalPin(params.pin);
  if (!check.valid) {
    throw new MockServiceError(400, "INVALID_PIN", check.reason, "pin");
  }
  const context = await getActiveMemberContext(params.request, params.tripId);
  const existing = await prisma.privateTripProfile.findUnique({
    where: {
      tripId_memberId: {
        tripId: params.tripId,
        memberId: context.member.id,
      },
    },
  });
  let parsed: Record<string, unknown> = {};
  if (existing) {
    try {
      parsed = JSON.parse(existing.dataJson) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }
  const pinSetAt = new Date().toISOString();
  const nextData = {
    ...parsed,
    pinHash: hashPersonalPin(params.tripId, context.member.id, check.pin),
    pinSetAt,
  };
  await prisma.privateTripProfile.upsert({
    where: {
      tripId_memberId: {
        tripId: params.tripId,
        memberId: context.member.id,
      },
    },
    create: {
      tripId: params.tripId,
      memberId: context.member.id,
      dataJson: JSON.stringify(nextData),
    },
    update: {
      dataJson: JSON.stringify(nextData),
    },
  });
  await clearPinFailuresPersistent(params.tripId, context.member.id);
  return { pinSet: true, pinSetAt };
}

export async function recoverMemberSessionByPin(params: {
  tripId: string;
  memberName: string;
  pin: string;
}): Promise<{
  member: MemberSessionView;
  token: string;
  expiresAt: Date;
}> {
  await consumeRecoveryAttemptQuotaPersistent(params.tripId);
  const member = await prisma.member.findFirst({
    where: {
      tripId: params.tripId,
      name: params.memberName.trim(),
    },
  });
  if (!member) {
    throw new MockServiceError(
      401,
      "INVALID_PIN",
      "成员昵称或 4 位个人口令不正确",
      "pin",
    );
  }
  await assertPinNotLockedPersistent(params.tripId, member.id);

  const profile = await prisma.privateTripProfile.findUnique({
    where: {
      tripId_memberId: {
        tripId: params.tripId,
        memberId: member.id,
      },
    },
  });
  let pinHash = "";
  if (profile) {
    try {
      const data = JSON.parse(profile.dataJson) as { pinHash?: string };
      pinHash = typeof data.pinHash === "string" ? data.pinHash : "";
    } catch {
      pinHash = "";
    }
  }
  if (!pinHash || !verifyPersonalPin(params.tripId, member.id, params.pin, pinHash)) {
    const state = await recordPinFailurePersistent(params.tripId, member.id);
    if (state.lockedUntilMs) {
      throw new MockServiceError(
        429,
        "PIN_LOCKED",
        "个人口令连续输错已达 5 次，已锁定 30 分钟",
        "pin",
      );
    }
    throw new MockServiceError(
      401,
      "INVALID_PIN",
      "成员昵称或 4 位个人口令不正确",
      "pin",
    );
  }

  await clearPinFailuresPersistent(params.tripId, member.id);
  const token = createOpaqueToken();
  const expiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );
  await prisma.memberSession.create({
    data: {
      memberId: member.id,
      tokenHash: hashOpaqueToken(token),
      expiresAt,
    },
  });

  return {
    member: toMemberView(member),
    token,
    expiresAt,
  };
}

function parseParticipantIds(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export async function removeOrLeaveDatabaseMember(params: {
  request: Request;
  tripId: string;
  targetMemberId: string;
}): Promise<{ removedMemberId: string; selfLeft: boolean }> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  const target = await prisma.member.findFirst({
    where: { id: params.targetMemberId, tripId: params.tripId },
  });

  if (!target) {
    throw new MockServiceError(404, "MEMBER_NOT_FOUND", "找不到该成员");
  }

  const actorMember = {
    id: context.member.id,
    role: (context.member.role === "organizer" ? "organizer" : "member") as
      | "organizer"
      | "member",
  };
  const targetMember = {
    id: target.id,
    role: (target.role === "organizer" ? "organizer" : "member") as
      | "organizer"
      | "member",
  };
  const tripStatus = context.trip.status as ContractTripStatus;
  const selfLeft = context.member.id === target.id;

  const perm = selfLeft
    ? canLeaveTrip({ actorMember, tripStatus })
    : canRemoveTripMember({ actorMember, targetMember, tripStatus });
  if (!perm.allowed) {
    throw new MockServiceError(
      perm.code === "TRIP_COMPLETED_LOCKED" ? 409 : 403,
      perm.code,
      perm.message,
    );
  }

  if (!selfLeft) {
    let parsedWorkspace: { signals?: MemberSignal[] } = {};
    try {
      parsedWorkspace = JSON.parse(context.trip.workspaceJson) as {
        signals?: MemberSignal[];
      };
    } catch {
      parsedWorkspace = {};
    }
    const hasConfirmedHardConstraint = (parsedWorkspace.signals ?? []).some(
      (signal) =>
        signal.memberId === target.id &&
        signal.status === "confirmed" &&
        (signal.hardness === "hard" || signal.kind === "hard_constraint"),
    );
    if (hasConfirmedHardConstraint) {
      throw new MockServiceError(
        409,
        "HARD_CONSTRAINT_WIPE_FORBIDDEN",
        "该成员已有本人确认的硬约束，发起人不能直接删除其会话与约束；请改用「待定分支隔离」冻结留痕",
      );
    }
  }

  const costItems = await prisma.costItem.findMany({
    where: { tripId: params.tripId },
  });
  const hasCostItem = costItems.some(
    (item) =>
      item.payerId === target.id ||
      parseParticipantIds(item.participantIdsJson).includes(target.id),
  );
  if (hasCostItem) {
    throw new MockServiceError(
      409,
      "MEMBER_HAS_COST_ITEMS",
      "该成员已有记账记录，请先处理相关消费后再移除",
    );
  }

  const transportEvidence = await prisma.userTransportEvidence.findMany({
    where: {
      tripId: params.tripId,
      selectionStatus: { not: "cancelled" },
    },
    select: {
      uploadedByMemberId: true,
      applicableMemberIdsJson: true,
    },
  });
  const hasTransportEvidence = transportEvidence.some(
    (item) =>
      item.uploadedByMemberId === target.id ||
      parseParticipantIds(item.applicableMemberIdsJson).includes(target.id),
  );
  if (hasTransportEvidence) {
    throw new MockServiceError(
      409,
      "MEMBER_HAS_TRANSPORT_EVIDENCE",
      "该成员仍有有效交通截图证据，请先取消或处理相关交通方案后再移除",
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.conflictConfirmation.deleteMany({
      where: { tripId: params.tripId, memberId: target.id },
    });
    await tx.changeConfirmation.deleteMany({
      where: { tripId: params.tripId, memberId: target.id },
    });
    await tx.notification.deleteMany({
      where: { tripId: params.tripId, memberId: target.id },
    });
    await tx.planVote.deleteMany({
      where: { tripId: params.tripId, memberId: target.id },
    });
    await tx.privateTripProfile.deleteMany({
      where: { tripId: params.tripId, memberId: target.id },
    });
    await tx.memberSession.deleteMany({
      where: { memberId: target.id },
    });
    await tx.member.delete({
      where: { id: target.id },
    });

    const trip = await tx.trip.findUniqueOrThrow({
      where: { id: params.tripId },
    });

    let stored: {
      signals?: MemberSignal[];
      consensus?: ConsensusCard;
      materialApplication?: {
        idempotencyKeys: string[];
        lastUpdatedAt: string | null;
      };
      governance?: TripGovernanceState;
      [key: string]: unknown;
    } = {};
    try {
      stored = JSON.parse(trip.workspaceJson);
    } catch {
      stored = {};
    }

    const nextSignals = (
      Array.isArray(stored.signals) ? stored.signals : []
    ).filter((signal) => signal.memberId !== target.id);
    const nextConflicts = (stored.consensus?.conflicts ?? [])
      .map((conflict) => ({
        ...conflict,
        memberIds: conflict.memberIds.filter((id) => id !== target.id),
        confirmedByMemberIds: conflict.confirmedByMemberIds.filter(
          (id) => id !== target.id,
        ),
        declinedByMemberIds: conflict.declinedByMemberIds.filter(
          (id) => id !== target.id,
        ),
      }))
      .filter((conflict) => conflict.memberIds.length > 0);
    const nextUnknowns = (stored.consensus?.unknowns ?? []).map((item) => ({
      ...item,
      affectedMemberIds: item.affectedMemberIds.filter(
        (id) => id !== target.id,
      ),
    }));

    const consensus = buildConsensusBoard({
      signals: nextSignals,
      conflicts: nextConflicts,
      unknowns: nextUnknowns,
    });

    let nextGovernance = stored.governance;
    if (nextGovernance) {
      const cleaned = normalizeGovernance(nextGovernance);
      const nowIso = new Date().toISOString();
      delete cleaned.memberPreferences[target.id];
      for (const [memberId, pref] of Object.entries(cleaned.memberPreferences)) {
        if (pref.proxyMemberId === target.id) {
          cleaned.memberPreferences[memberId] = {
            ...pref,
            participationMode: "follow_group",
            proxyMemberId: null,
            updatedAt: nowIso,
          };
        }
      }
      cleaned.quickDecisions = cleaned.quickDecisions.map((decision) => ({
        ...decision,
        targetMemberIds: decision.targetMemberIds.filter((id) => id !== target.id),
        responses: decision.responses.filter((r) => r.memberId !== target.id),
      }));
      if (cleaned.planVoteProxies) {
        const nextProxies: typeof cleaned.planVoteProxies = {};
        for (const [planId, proxyMap] of Object.entries(cleaned.planVoteProxies)) {
          const filteredMap: typeof proxyMap = {};
          for (const [memberId, meta] of Object.entries(proxyMap)) {
            if (memberId !== target.id && meta.actedByMemberId !== target.id) {
              filteredMap[memberId] = meta;
            }
          }
          nextProxies[planId] = filteredMap;
        }
        cleaned.planVoteProxies = nextProxies;
      }
      nextGovernance = cleaned;
    }

    await tx.trip.update({
      where: { id: params.tripId },
      data: {
        workspaceJson: JSON.stringify({
          ...stored,
          signals: nextSignals,
          consensus,
          ...(nextGovernance ? { governance: nextGovernance } : {}),
        }),
      },
    });
  });
  notifyTripLiveSync(params.tripId);

  return { removedMemberId: target.id, selfLeft };
}

export async function transferDatabaseOrganizer(params: {
  request: Request;
  tripId: string;
  targetMemberId: string;
}): Promise<{ previousOrganizerId: string; newOrganizerId: string }> {
  const context = await getActiveMemberContext(params.request, params.tripId);
  if (context.trip.status === "completed") {
    throw new MockServiceError(
      409,
      "TRIP_COMPLETED_LOCKED",
      "旅行已完成锁定，禁止转让发起人",
    );
  }
  if (context.member.role !== "organizer") {
    throw new MockServiceError(
      403,
      "FORBIDDEN",
      "只有当前发起人可以转让角色",
    );
  }
  if (context.member.id === params.targetMemberId) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "你已经是当前发起人",
    );
  }

  const target = await prisma.member.findFirst({
    where: { id: params.targetMemberId, tripId: params.tripId },
  });
  if (!target) {
    throw new MockServiceError(404, "MEMBER_NOT_FOUND", "找不到该成员");
  }

  await prisma.$transaction([
    prisma.member.update({
      where: { id: context.member.id },
      data: { role: "member" },
    }),
    prisma.member.update({
      where: { id: target.id },
      data: { role: "organizer" },
    }),
  ]);
  notifyTripLiveSync(params.tripId);

  return {
    previousOrganizerId: context.member.id,
    newOrganizerId: target.id,
  };
}
