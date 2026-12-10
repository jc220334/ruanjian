import type { Member, MemberSession, Trip } from "@prisma/client";

import {
  MEMBER_SESSION_MAX_AGE_SECONDS,
  readSessionToken,
} from "@/lib/auth/session";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/auth/token";
import { prisma } from "@/lib/db";
import { assertInviteTokenActive } from "@/lib/invite-token";
import { MockServiceError } from "@/lib/mock-services/errors";
import type { MemberSession as MemberSessionView } from "@/types/trip";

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
  const token = readSessionToken(request);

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
  const token = readSessionToken(request);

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
}): Promise<{
  member: MemberSessionView;
  token: string;
  expiresAt: Date;
}> {
  const trip = await prisma.trip.findFirst({
    where: {
      id: params.tripId,
      shareToken: params.shareToken,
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
  const expiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );

  const result = await prisma.$transaction(async (tx) => {
    const member = await tx.member.create({
      data: {
        tripId: trip.id,
        name: params.name,
        role: "member",
      },
    });

    await tx.memberSession.create({
      data: {
        memberId: member.id,
        tokenHash: hashOpaqueToken(token),
        expiresAt,
      },
    });

    return member;
  });

  return {
    member: toMemberView(result),
    token,
    expiresAt,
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

export async function revokeCurrentSession(request: Request): Promise<void> {
  const token = readSessionToken(request);

  if (!token) {
    return;
  }

  await prisma.memberSession.updateMany({
    where: {
      tokenHash: hashOpaqueToken(token),
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
}
