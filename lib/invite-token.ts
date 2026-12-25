import { MockServiceError } from "@/lib/mock-services/errors";

export const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type InviteTokenState = "active" | "expired" | "revoked";

export function createInviteTokenDates(now = new Date()): {
  createdAt: Date;
  expiresAt: Date;
} {
  return {
    createdAt: now,
    expiresAt: new Date(now.getTime() + INVITE_TOKEN_TTL_MS),
  };
}

export function getInviteTokenState(
  trip: {
    shareTokenExpiresAt: Date | null;
    shareTokenRevokedAt: Date | null;
  },
  now = new Date(),
): InviteTokenState {
  if (trip.shareTokenRevokedAt) return "revoked";
  if (trip.shareTokenExpiresAt && trip.shareTokenExpiresAt <= now) {
    return "expired";
  }
  return "active";
}

export function assertInviteTokenActive(trip: {
  shareTokenExpiresAt: Date | null;
  shareTokenRevokedAt: Date | null;
}): void {
  const status = getInviteTokenState(trip);
  if (status === "revoked") {
    throw new MockServiceError(
      410,
      "INVITE_REVOKED",
      "邀请链接已撤销，请联系发起人获取新链接",
    );
  }
  if (status === "expired") {
    throw new MockServiceError(
      410,
      "INVITE_EXPIRED",
      "邀请链接已过期，请联系发起人获取新链接",
    );
  }
}
