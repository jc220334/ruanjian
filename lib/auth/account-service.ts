import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";

import {
  isEmailConfigured,
  sendEmailVerificationCode,
} from "@/lib/auth/email-provider";
import {
  isOAuthProviderConfigured,
  isWechatMiniConfigured,
  type OAuthProfile,
} from "@/lib/auth/oauth-providers";
import {
  isSmsConfigured,
  sendSmsVerificationCode,
} from "@/lib/auth/sms-provider";
import {
  createNumericOtp,
  createOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  hashWithPepper,
  verifyPassword,
} from "@/lib/auth/token";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  consumeDailyQuotaRedis,
  consumeSlidingWindowRateLimit,
} from "@/lib/infra/redis";
import { MockServiceError } from "@/lib/mock-services/errors";
import { ACCOUNT_SESSION_COOKIE } from "@/lib/services/account-recipe-service";

export const ACCOUNT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;

export type AuthUserView = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  maskedContact: string | null;
  role: string;
  identities: Array<{
    provider: string;
    verifiedAt: string | null;
    createdAt: string;
  }>;
  tripIds: string[];
  createdAt: string;
};

type MemoryOtpRecord = {
  id: string;
  channel: "sms" | "email";
  targetHash: string;
  purpose: "login" | "bind" | "reset";
  codeHash: string;
  attempts: number;
  expiresAtMs: number;
  consumed: boolean;
};

const globalAuthMem = globalThis as typeof globalThis & {
  __weekendAuthOtps?: Map<string, MemoryOtpRecord>;
};

function getMemOtps(): Map<string, MemoryOtpRecord> {
  if (!globalAuthMem.__weekendAuthOtps) {
    globalAuthMem.__weekendAuthOtps = new Map();
  }
  return globalAuthMem.__weekendAuthOtps;
}

export function normalizeTarget(
  channel: "sms" | "email",
  raw: string,
): string {
  const trimmed = raw.trim();
  if (channel === "email") {
    return trimmed.toLowerCase();
  }
  const digits = trimmed.replace(/[\s\-()]/g, "");
  return digits.startsWith("+86") ? digits.slice(3) : digits;
}

export function validateContactTarget(
  channel: "sms" | "email",
  raw: string,
): string {
  const normalized = normalizeTarget(channel, raw);
  if (channel === "email") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      throw new MockServiceError(400, "INVALID_REQUEST", "邮箱格式不正确", "target");
    }
    return normalized;
  }
  if (!/^1[3-9]\d{9}$/.test(normalized) && !/^\+\d{7,15}$/.test(normalized)) {
    throw new MockServiceError(400, "INVALID_REQUEST", "手机号格式不正确", "target");
  }
  return normalized;
}

export function maskTarget(channel: "sms" | "email", target: string): string {
  if (channel === "email") {
    const [local = "", domain = ""] = target.split("@");
    return `${local.slice(0, 2)}***@${domain}`;
  }
  if (target.length >= 7) {
    return `${target.slice(0, 3)}****${target.slice(-4)}`;
  }
  return `${target.slice(0, 2)}***`;
}

export function hashIdentityTarget(
  provider: "phone" | "email",
  normalizedTarget: string,
): string {
  return hashWithPepper(`${provider}:${normalizedTarget}`, "identity");
}

function readAccountCookie(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === ACCOUNT_SESSION_COOKIE) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function serializeAccountSessionCookie(
  token: string,
  expiresAt: Date,
): string {
  const secure = process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";
  return `${ACCOUNT_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}; Max-Age=${ACCOUNT_SESSION_TTL_SECONDS}${secure}`;
}

export function serializeClearedAccountSessionCookie(): string {
  const secure = process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";
  return `${ACCOUNT_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`;
}

export function getEnabledAuthProviders() {
  return {
    phone_otp: isSmsConfigured(),
    email_otp: isEmailConfigured(),
    password: true,
    wechat_open: isOAuthProviderConfigured("wechat_open"),
    wechat_mini: isWechatMiniConfigured(),
    github: isOAuthProviderConfigured("github"),
    guest_upgrade: true,
  };
}

export async function toAuthUserView(userId: string): Promise<AuthUserView | null> {
  if (!isDatabaseMode()) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      identities: {
        select: { provider: true, verifiedAt: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      },
      memberships: { select: { tripId: true } },
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    maskedContact: user.maskedContact,
    role: user.role,
    identities: user.identities.map((i) => ({
      provider: i.provider,
      verifiedAt: i.verifiedAt ? i.verifiedAt.toISOString() : null,
      createdAt: i.createdAt.toISOString(),
    })),
    tripIds: Array.from(new Set(user.memberships.map((m) => m.tripId))),
    createdAt: user.createdAt.toISOString(),
  };
}

export async function resolveAuthenticatedUser(
  request: Request,
): Promise<AuthUserView | null> {
  if (!isDatabaseMode()) return null;
  let token = readAccountCookie(request);
  if (!token) {
    try {
      const store = await cookies();
      token = store.get(ACCOUNT_SESSION_COOKIE)?.value ?? null;
    } catch {
      token = null;
    }
  }
  if (!token) return null;

  const session = await prisma.accountSession.findUnique({
    where: { tokenHash: hashOpaqueToken(token) },
    select: { userId: true, revokedAt: true, expiresAt: true },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return toAuthUserView(session.userId);
}

export async function issueAccountSession(params: {
  userId: string;
  request?: Request;
}): Promise<{ token: string; expiresAt: Date; cookieHeader: string }> {
  const token = createOpaqueToken();
  const expiresAt = new Date(Date.now() + ACCOUNT_SESSION_TTL_SECONDS * 1000);
  if (isDatabaseMode()) {
    await prisma.accountSession.create({
      data: {
        userId: params.userId,
        tokenHash: hashOpaqueToken(token),
        expiresAt,
        userAgent: params.request?.headers.get("user-agent")?.slice(0, 240) ?? null,
        ipAddress:
          params.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) ??
          null,
      },
    });
  }
  return {
    token,
    expiresAt,
    cookieHeader: serializeAccountSessionCookie(token, expiresAt),
  };
}

export async function revokeAccountSession(request: Request): Promise<void> {
  const token = readAccountCookie(request);
  if (!token || !isDatabaseMode()) return;
  await prisma.accountSession.updateMany({
    where: {
      tokenHash: hashOpaqueToken(token),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
}

export async function upgradeGuestMemberToUser(params: {
  request: Request;
  tripId?: string;
  userId: string;
}): Promise<boolean> {
  if (!params.tripId || !isDatabaseMode()) return false;
  try {
    const memberCtx = await getActiveMemberContext(params.request, params.tripId);
    if (!memberCtx.member.userId) {
      await prisma.member.update({
        where: { id: memberCtx.member.id },
        data: { userId: params.userId },
      });
      return true;
    }
    return memberCtx.member.userId === params.userId;
  } catch {
    return false;
  }
}

export async function sendVerificationCode(params: {
  channel: "sms" | "email";
  target: string;
  purpose: "login" | "bind" | "reset";
  ip?: string;
}): Promise<{
  sent: true;
  provider: string;
  maskedTarget: string;
  expiresInSeconds: number;
  devCode?: string;
}> {
  const normalized = validateContactTarget(params.channel, params.target);
  const providerKey = params.channel === "sms" ? "phone" : "email";
  const targetHash = hashIdentityTarget(providerKey, normalized);

  const cooldown = await consumeSlidingWindowRateLimit({
    key: `otp:cooldown:${params.channel}:${targetHash}`,
    limit: 1,
    windowSeconds: 60,
  });
  if (!cooldown.allowed) {
    throw new MockServiceError(
      429,
      "RATE_LIMITED",
      `发送过于频繁，请 ${cooldown.retryAfterSeconds} 秒后重试`,
    );
  }

  const daily = await consumeDailyQuotaRedis({
    key: `otp:daily:${params.channel}:${targetHash}`,
    limit: 10,
    ttlSeconds: 86_400,
  });
  if (!daily.allowed) {
    throw new MockServiceError(429, "RATE_LIMITED", "今日验证码发送次数已达上限");
  }

  if (params.ip) {
    const ipLimit = await consumeSlidingWindowRateLimit({
      key: `otp:ip:${params.ip}`,
      limit: 20,
      windowSeconds: 300,
    });
    if (!ipLimit.allowed) {
      throw new MockServiceError(429, "RATE_LIMITED", "当前网络请求过于频繁，请稍后重试");
    }
  }

  const code = createNumericOtp(6);
  const codeHash = hashWithPepper(`${params.channel}:${targetHash}:${code}`, "otp");
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  if (isDatabaseMode()) {
    await prisma.verificationCode.create({
      data: {
        channel: params.channel,
        targetHash,
        purpose: params.purpose,
        codeHash,
        expiresAt,
      },
    });
  } else {
    const id = randomUUID();
    getMemOtps().set(`${params.channel}:${targetHash}:${params.purpose}`, {
      id,
      channel: params.channel,
      targetHash,
      purpose: params.purpose,
      codeHash,
      attempts: 0,
      expiresAtMs: expiresAt.getTime(),
      consumed: false,
    });
  }

  const sendResult =
    params.channel === "sms"
      ? await sendSmsVerificationCode({ phone: normalized, code })
      : await sendEmailVerificationCode({
          email: normalized,
          code,
          purpose: params.purpose,
        });

  return {
    sent: true,
    provider: sendResult.provider,
    maskedTarget: maskTarget(params.channel, normalized),
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    ...(sendResult.devCode ? { devCode: sendResult.devCode } : {}),
  };
}

export async function verifyOtpCodeOrThrow(params: {
  channel: "sms" | "email";
  target: string;
  code: string;
  purpose: "login" | "bind" | "reset";
}): Promise<{ normalizedTarget: string; targetHash: string; masked: string }> {
  const normalizedTarget = validateContactTarget(params.channel, params.target);
  const providerKey = params.channel === "sms" ? "phone" : "email";
  const targetHash = hashIdentityTarget(providerKey, normalizedTarget);
  const expectedHash = hashWithPepper(
    `${params.channel}:${targetHash}:${params.code.trim()}`,
    "otp",
  );
  const now = new Date();

  if (isDatabaseMode()) {
    const latest = await prisma.verificationCode.findFirst({
      where: {
        channel: params.channel,
        targetHash,
        purpose: params.purpose,
        consumedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (!latest || latest.expiresAt.getTime() <= now.getTime()) {
      throw new MockServiceError(400, "INVALID_REQUEST", "验证码不存在或已过期，请重新获取");
    }
    if (latest.attempts >= OTP_MAX_ATTEMPTS) {
      throw new MockServiceError(429, "RATE_LIMITED", "验证码输错次数过多，请重新获取");
    }
    if (latest.codeHash !== expectedHash) {
      await prisma.verificationCode.update({
        where: { id: latest.id },
        data: { attempts: { increment: 1 } },
      });
      throw new MockServiceError(400, "INVALID_REQUEST", "验证码不正确", "code");
    }

    await prisma.verificationCode.update({
      where: { id: latest.id },
      data: { consumedAt: now },
    });
  } else {
    const key = `${params.channel}:${targetHash}:${params.purpose}`;
    const rec = getMemOtps().get(key);
    if (!rec || rec.consumed || rec.expiresAtMs <= now.getTime()) {
      throw new MockServiceError(400, "INVALID_REQUEST", "验证码不存在或已过期，请重新获取");
    }
    if (rec.attempts >= OTP_MAX_ATTEMPTS) {
      throw new MockServiceError(429, "RATE_LIMITED", "验证码输错次数过多，请重新获取");
    }
    if (rec.codeHash !== expectedHash) {
      rec.attempts += 1;
      throw new MockServiceError(400, "INVALID_REQUEST", "验证码不正确", "code");
    }
    rec.consumed = true;
  }

  return {
    normalizedTarget,
    targetHash,
    masked: maskTarget(params.channel, normalizedTarget),
  };
}

export async function loginWithVerificationCode(params: {
  channel: "sms" | "email";
  target: string;
  code: string;
  displayName?: string;
  bindTripId?: string;
  request: Request;
}): Promise<{ user: AuthUserView; cookieHeader: string; upgradedGuest: boolean }> {
  const verified = await verifyOtpCodeOrThrow({
    channel: params.channel,
    target: params.target,
    code: params.code,
    purpose: "login",
  });
  const provider = params.channel === "sms" ? "phone" : "email";

  if (!isDatabaseMode()) {
    throw new MockServiceError(400, "INVALID_REQUEST", "演示模式不支持数据库正式账号登录");
  }

  const existing = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: {
        provider,
        providerAccountId: verified.targetHash,
      },
    },
    select: { userId: true, verifiedAt: true, id: true },
  });

  let userId: string;
  if (existing) {
    userId = existing.userId;
    if (!existing.verifiedAt) {
      await prisma.userIdentity.update({
        where: { id: existing.id },
        data: { verifiedAt: new Date() },
      });
    }
  } else {
    const created = await prisma.user.create({
      data: {
        displayName: params.displayName?.trim() || verified.masked,
        maskedContact: verified.masked,
        identities: {
          create: {
            provider,
            providerAccountId: verified.targetHash,
            verifiedAt: new Date(),
          },
        },
      },
      select: { id: true },
    });
    userId = created.id;
  }

  const upgradedGuest = await upgradeGuestMemberToUser({
    request: params.request,
    tripId: params.bindTripId,
    userId,
  });
  const session = await issueAccountSession({ userId, request: params.request });
  const user = await toAuthUserView(userId);
  if (!user) {
    throw new MockServiceError(500, "INTERNAL_ERROR", "账号加载失败");
  }
  return { user, cookieHeader: session.cookieHeader, upgradedGuest };
}

export async function registerWithPassword(params: {
  contact: string;
  password: string;
  displayName: string;
  bindTripId?: string;
  request: Request;
}): Promise<{ user: AuthUserView; cookieHeader: string; upgradedGuest: boolean }> {
  if (!isDatabaseMode()) {
    throw new MockServiceError(400, "INVALID_REQUEST", "演示模式不支持数据库注册");
  }
  const channel: "sms" | "email" = params.contact.includes("@") ? "email" : "sms";
  const normalized = validateContactTarget(channel, params.contact);
  const provider = channel === "sms" ? "phone" : "email";
  const targetHash = hashIdentityTarget(provider, normalized);
  const masked = maskTarget(channel, normalized);

  if (params.password.length < 8) {
    throw new MockServiceError(400, "INVALID_REQUEST", "密码长度至少 8 位", "password");
  }

  const existing = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: { provider, providerAccountId: targetHash },
    },
    select: { id: true },
  });
  if (existing) {
    throw new MockServiceError(409, "INVALID_REQUEST", "该手机号或邮箱已注册，请直接登录");
  }

  const passwordHash = await hashPassword(params.password);
  const created = await prisma.user.create({
    data: {
      displayName: params.displayName.trim() || masked,
      maskedContact: masked,
      passwordHash,
      identities: {
        create: {
          provider,
          providerAccountId: targetHash,
          verifiedAt: null,
        },
      },
    },
    select: { id: true },
  });

  const upgradedGuest = await upgradeGuestMemberToUser({
    request: params.request,
    tripId: params.bindTripId,
    userId: created.id,
  });
  const session = await issueAccountSession({ userId: created.id, request: params.request });
  const user = await toAuthUserView(created.id);
  if (!user) {
    throw new MockServiceError(500, "INTERNAL_ERROR", "账号加载失败");
  }
  return { user, cookieHeader: session.cookieHeader, upgradedGuest };
}

export async function loginWithPassword(params: {
  contact: string;
  password: string;
  bindTripId?: string;
  request: Request;
}): Promise<{ user: AuthUserView; cookieHeader: string; upgradedGuest: boolean }> {
  if (!isDatabaseMode()) {
    throw new MockServiceError(400, "INVALID_REQUEST", "演示模式不支持数据库密码登录");
  }
  const channel: "sms" | "email" = params.contact.includes("@") ? "email" : "sms";
  const normalized = validateContactTarget(channel, params.contact);
  const provider = channel === "sms" ? "phone" : "email";
  const targetHash = hashIdentityTarget(provider, normalized);

  const rl = await consumeSlidingWindowRateLimit({
    key: `pwd-login:${targetHash}`,
    limit: 10,
    windowSeconds: 300,
  });
  if (!rl.allowed) {
    throw new MockServiceError(429, "RATE_LIMITED", "登录尝试过于频繁，请 5 分钟后再试");
  }

  const identity = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: { provider, providerAccountId: targetHash },
    },
    include: { user: true },
  });
  if (!identity || !identity.user.passwordHash) {
    throw new MockServiceError(401, "SESSION_INVALID", "账号或密码不正确");
  }
  const ok = await verifyPassword(params.password, identity.user.passwordHash);
  if (!ok) {
    throw new MockServiceError(401, "SESSION_INVALID", "账号或密码不正确");
  }

  const upgradedGuest = await upgradeGuestMemberToUser({
    request: params.request,
    tripId: params.bindTripId,
    userId: identity.userId,
  });
  const session = await issueAccountSession({
    userId: identity.userId,
    request: params.request,
  });
  const user = await toAuthUserView(identity.userId);
  if (!user) {
    throw new MockServiceError(500, "INTERNAL_ERROR", "账号加载失败");
  }
  return { user, cookieHeader: session.cookieHeader, upgradedGuest };
}

export async function loginWithOAuthIdentity(params: {
  profile: OAuthProfile;
  bindTripId?: string;
  request: Request;
}): Promise<{ user: AuthUserView; cookieHeader: string; upgradedGuest: boolean }> {
  if (!isDatabaseMode()) {
    throw new MockServiceError(400, "INVALID_REQUEST", "演示模式不支持 OAuth 登录");
  }
  const { profile } = params;

  const existing = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: {
        provider: profile.provider,
        providerAccountId: profile.providerAccountId,
      },
    },
    select: { userId: true },
  });

  let userId: string | null = existing?.userId ?? null;

  // Match across WeChat Open/Mini via UnionID automatically
  if (!userId && profile.unionId) {
    const byUnion = await prisma.userIdentity.findFirst({
      where: { unionId: profile.unionId },
      select: { userId: true },
    });
    if (byUnion) {
      userId = byUnion.userId;
      await prisma.userIdentity.create({
        data: {
          userId,
          provider: profile.provider,
          providerAccountId: profile.providerAccountId,
          unionId: profile.unionId,
          verifiedAt: new Date(),
        },
      });
    }
  }

  if (!userId) {
    const created = await prisma.user.create({
      data: {
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl ?? null,
        maskedContact: profile.provider === "github" ? "GitHub 账号" : "微信账号",
        identities: {
          create: {
            provider: profile.provider,
            providerAccountId: profile.providerAccountId,
            unionId: profile.unionId ?? null,
            verifiedAt: new Date(),
          },
        },
      },
      select: { id: true },
    });
    userId = created.id;
  }

  const upgradedGuest = await upgradeGuestMemberToUser({
    request: params.request,
    tripId: params.bindTripId,
    userId,
  });
  const session = await issueAccountSession({ userId, request: params.request });
  const user = await toAuthUserView(userId);
  if (!user) {
    throw new MockServiceError(500, "INTERNAL_ERROR", "账号加载失败");
  }
  return { user, cookieHeader: session.cookieHeader, upgradedGuest };
}

export async function bindIdentityToUser(params: {
  userId: string;
  provider: string;
  providerAccountId: string;
  unionId?: string;
  verifiedAt?: Date | null;
}): Promise<AuthUserView> {
  const existing = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: {
        provider: params.provider,
        providerAccountId: params.providerAccountId,
      },
    },
    select: { userId: true },
  });
  if (existing && existing.userId !== params.userId) {
    throw new MockServiceError(409, "INVALID_REQUEST", "该登录方式已被其他账号绑定");
  }
  if (!existing) {
    await prisma.userIdentity.create({
      data: {
        userId: params.userId,
        provider: params.provider,
        providerAccountId: params.providerAccountId,
        unionId: params.unionId ?? null,
        verifiedAt: params.verifiedAt ?? new Date(),
      },
    });
  }
  const user = await toAuthUserView(params.userId);
  if (!user) throw new MockServiceError(404, "SESSION_INVALID", "账号不存在");
  return user;
}

export async function unbindIdentityFromUser(params: {
  userId: string;
  provider: string;
}): Promise<AuthUserView> {
  const identities = await prisma.userIdentity.findMany({
    where: { userId: params.userId },
    select: { id: true, provider: true },
  });
  if (identities.length <= 1) {
    throw new MockServiceError(
      400,
      "INVALID_REQUEST",
      "至少需要保留一种登录方式，无法解绑最后一个登录凭证",
    );
  }
  const target = identities.find((i) => i.provider === params.provider);
  if (!target) {
    throw new MockServiceError(404, "INVALID_REQUEST", "未绑定该登录方式");
  }
  await prisma.userIdentity.delete({ where: { id: target.id } });
  const user = await toAuthUserView(params.userId);
  if (!user) throw new MockServiceError(404, "SESSION_INVALID", "账号不存在");
  return user;
}

export function resetAuthMemoryForTests(): void {
  globalAuthMem.__weekendAuthOtps = new Map();
}
