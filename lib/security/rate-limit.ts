import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import {
  consumeDailyQuotaRedis,
  consumeSlidingWindowRateLimit,
  isRedisConfigured,
  redisCacheDelete,
  redisCacheGetJson,
  redisCacheSetJson,
} from "@/lib/infra/redis";
import { MockServiceError } from "@/lib/mock-services/errors";

type Bucket = {
  windowStart: number;
  count: number;
};

type RateLimitState = {
  minuteBuckets: Map<string, Bucket>;
  dailyBuckets: Map<string, Bucket>;
};

const globalRateLimit = globalThis as typeof globalThis & {
  __weekendAiRateLimit?: RateLimitState;
};

function getState(): RateLimitState {
  if (!globalRateLimit.__weekendAiRateLimit) {
    globalRateLimit.__weekendAiRateLimit = {
      minuteBuckets: new Map(),
      dailyBuckets: new Map(),
    };
  }
  return globalRateLimit.__weekendAiRateLimit;
}

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function dayKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function secondsUntilChinaMidnight(now: Date): number {
  const cn = new Date(now.getTime() + 8 * 3600_000);
  const next = new Date(cn);
  next.setUTCHours(24, 0, 0, 0);
  return Math.max(60, Math.ceil((next.getTime() - cn.getTime()) / 1000));
}

export function consumeAiQuota(params: {
  tripId: string;
  memberId: string;
  now?: Date;
}): void {
  const now = params.now ?? new Date();
  const state = getState();
  const actor = `${params.tripId}:${params.memberId}`;
  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const minuteKey = `${actor}:${minuteWindow}`;
  const dailyKey = `${actor}:${dayKey(now)}`;
  const minuteLimit = positiveInteger("AI_RATE_LIMIT_PER_MINUTE", 10);
  const dailyLimit = positiveInteger("AI_DAILY_QUOTA", 100);
  const minute = state.minuteBuckets.get(minuteKey);
  const daily = state.dailyBuckets.get(dailyKey);

  if (minute && minute.count >= minuteLimit) {
    throw new MockServiceError(429, "AI_RATE_LIMITED", "AI请求过于频繁，请稍后再试");
  }
  if (daily && daily.count >= dailyLimit) {
    throw new MockServiceError(
      429,
      "AI_DAILY_QUOTA_EXHAUSTED",
      "今日AI使用额度已用完，请明天再试",
    );
  }

  state.minuteBuckets.set(minuteKey, {
    windowStart: minuteWindow,
    count: (minute?.count ?? 0) + 1,
  });
  state.dailyBuckets.set(dailyKey, {
    windowStart: now.getTime(),
    count: (daily?.count ?? 0) + 1,
  });

  if (state.minuteBuckets.size > 2_000) {
    for (const [key, bucket] of state.minuteBuckets) {
      if (bucket.windowStart < minuteWindow - 2) {
        state.minuteBuckets.delete(key);
      }
    }
  }
}

export function resetAiRateLimitForTests(): void {
  globalRateLimit.__weekendAiRateLimit = {
    minuteBuckets: new Map(),
    dailyBuckets: new Map(),
  };
}

const globalRecoveryLimit = globalThis as typeof globalThis & {
  __weekendRecoveryRateLimit?: Map<string, Bucket>;
};

function getRecoveryBuckets(): Map<string, Bucket> {
  if (!globalRecoveryLimit.__weekendRecoveryRateLimit) {
    globalRecoveryLimit.__weekendRecoveryRateLimit = new Map();
  }
  return globalRecoveryLimit.__weekendRecoveryRateLimit;
}

export function consumeRecoveryAttemptQuota(
  tripId: string,
  now: Date = new Date(),
): void {
  const buckets = getRecoveryBuckets();
  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const key = `${tripId}:${minuteWindow}`;
  const bucket = buckets.get(key);
  if (bucket && bucket.count >= 10) {
    throw new MockServiceError(429, "RATE_LIMITED", "恢复码尝试过于频繁，请稍后再试");
  }
  buckets.set(key, {
    windowStart: minuteWindow,
    count: (bucket?.count ?? 0) + 1,
  });
  if (buckets.size > 1_000) {
    for (const [entryKey, entry] of buckets) {
      if (entry.windowStart < minuteWindow - 2) {
        buckets.delete(entryKey);
      }
    }
  }
}

export function resetRecoveryRateLimitForTests(): void {
  globalRecoveryLimit.__weekendRecoveryRateLimit = new Map();
}

async function consumePersistentCounter(params: {
  scopeKey: string;
  dayKey: string;
  limit: number;
  errorCode: "AI_RATE_LIMITED" | "AI_DAILY_QUOTA_EXHAUSTED" | "RATE_LIMITED";
  errorMessage: string;
}): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "MapQuotaCounter" (
      "id",
      "scopeKey",
      "dayKey",
      "count",
      "updatedAt"
    )
    VALUES (
      ${crypto.randomUUID()},
      ${params.scopeKey},
      ${params.dayKey},
      1,
      CURRENT_TIMESTAMP
    )
    ON CONFLICT("scopeKey", "dayKey")
    DO UPDATE SET
      "count" = "MapQuotaCounter"."count" + 1,
      "updatedAt" = CURRENT_TIMESTAMP
    WHERE "MapQuotaCounter"."count" < ${params.limit}
    RETURNING "count"
  `;
  if (rows.length === 0) {
    throw new MockServiceError(429, params.errorCode, params.errorMessage);
  }
}

export async function consumeAiQuotaPersistent(params: {
  tripId: string;
  memberId: string;
  now?: Date;
}): Promise<void> {
  const now = params.now ?? new Date();
  const minuteLimit = positiveInteger("AI_RATE_LIMIT_PER_MINUTE", 10);
  const dailyLimit = positiveInteger("AI_DAILY_QUOTA", 100);
  const actor = `${params.tripId}:${params.memberId}`;
  const currentDayKey = dayKey(now);

  if (isRedisConfigured()) {
    const minuteRes = await consumeSlidingWindowRateLimit({
      key: `rl:ai-min:${actor}`,
      limit: minuteLimit,
      windowSeconds: 60,
      nowMs: now.getTime(),
    });
    if (!minuteRes.allowed) {
      throw new MockServiceError(429, "AI_RATE_LIMITED", "AI请求过于频繁，请稍后再试");
    }

    const dailyRes = await consumeDailyQuotaRedis({
      key: `rl:ai-day:${actor}:${currentDayKey}`,
      limit: dailyLimit,
      ttlSeconds: secondsUntilChinaMidnight(now),
      nowMs: now.getTime(),
    });
    if (!dailyRes.allowed) {
      throw new MockServiceError(
        429,
        "AI_DAILY_QUOTA_EXHAUSTED",
        "今日AI使用额度已用完，请明天再试",
      );
    }
    return;
  }

  if (!isDatabaseMode()) {
    consumeAiQuota(params);
    return;
  }

  const minuteWindow = Math.floor(now.getTime() / 60_000);
  await prisma.$transaction(async (tx) => {
    const minuteRows = await tx.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "MapQuotaCounter" (
        "id",
        "scopeKey",
        "dayKey",
        "count",
        "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${`ai-min:${actor}`},
        ${`${currentDayKey}:m:${minuteWindow}`},
        1,
        CURRENT_TIMESTAMP
      )
      ON CONFLICT("scopeKey", "dayKey")
      DO UPDATE SET
        "count" = "MapQuotaCounter"."count" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "MapQuotaCounter"."count" < ${minuteLimit}
      RETURNING "count"
    `;
    if (minuteRows.length === 0) {
      throw new MockServiceError(429, "AI_RATE_LIMITED", "AI请求过于频繁，请稍后再试");
    }

    const dailyRows = await tx.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "MapQuotaCounter" (
        "id",
        "scopeKey",
        "dayKey",
        "count",
        "updatedAt"
      )
      VALUES (
        ${crypto.randomUUID()},
        ${`ai-day:${actor}`},
        ${currentDayKey},
        1,
        CURRENT_TIMESTAMP
      )
      ON CONFLICT("scopeKey", "dayKey")
      DO UPDATE SET
        "count" = "MapQuotaCounter"."count" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      WHERE "MapQuotaCounter"."count" < ${dailyLimit}
      RETURNING "count"
    `;
    if (dailyRows.length === 0) {
      throw new MockServiceError(
        429,
        "AI_DAILY_QUOTA_EXHAUSTED",
        "今日AI使用额度已用完，请明天再试",
      );
    }
  });
}

export async function consumeRecoveryAttemptQuotaPersistent(
  tripId: string,
  now: Date = new Date(),
): Promise<void> {
  if (isRedisConfigured()) {
    const res = await consumeSlidingWindowRateLimit({
      key: `rl:recovery:${tripId}`,
      limit: 10,
      windowSeconds: 60,
      nowMs: now.getTime(),
    });
    if (!res.allowed) {
      throw new MockServiceError(429, "RATE_LIMITED", "恢复码尝试过于频繁，请稍后再试");
    }
    return;
  }

  if (!isDatabaseMode()) {
    consumeRecoveryAttemptQuota(tripId, now);
    return;
  }

  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const currentDayKey = dayKey(now);
  await consumePersistentCounter({
    scopeKey: `recovery-min:${tripId}`,
    dayKey: `${currentDayKey}:m:${minuteWindow}`,
    limit: 10,
    errorCode: "RATE_LIMITED",
    errorMessage: "恢复码尝试过于频繁，请稍后再试",
  });
}

export const PIN_MAX_FAILURES = 5;
export const PIN_LOCKOUT_MS = 30 * 60 * 1000;

type PinLockoutState = {
  failures: number;
  lockedUntilMs: number | null;
};

const globalPinLockout = globalThis as typeof globalThis & {
  __weekendPinLockout?: Map<string, PinLockoutState>;
};

function getPinLockoutMap(): Map<string, PinLockoutState> {
  if (!globalPinLockout.__weekendPinLockout) {
    globalPinLockout.__weekendPinLockout = new Map();
  }
  return globalPinLockout.__weekendPinLockout;
}

function pinLockoutKey(tripId: string, memberId: string): string {
  return `pin-lockout:${tripId}:${memberId}`;
}

export async function assertPinNotLockedPersistent(
  tripId: string,
  memberId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  const key = pinLockoutKey(tripId, memberId);
  let state: PinLockoutState | null = null;

  if (isRedisConfigured()) {
    state = await redisCacheGetJson<PinLockoutState>(key, "pin-lockout");
  } else if (isDatabaseMode()) {
    const row = await prisma.mapCacheEntry.findUnique({ where: { key } });
    if (row) {
      try {
        state = JSON.parse(row.valueJson) as PinLockoutState;
      } catch {
        state = null;
      }
    }
  } else {
    state = getPinLockoutMap().get(key) ?? null;
  }

  if (state?.lockedUntilMs && nowMs < state.lockedUntilMs) {
    const minutesLeft = Math.max(
      1,
      Math.ceil((state.lockedUntilMs - nowMs) / 60_000),
    );
    throw new MockServiceError(
      429,
      "PIN_LOCKED",
      `个人口令连续输错已达 ${PIN_MAX_FAILURES} 次，已锁定，请约 ${minutesLeft} 分钟后重试或使用恢复码/本人微信找回`,
    );
  }
}

export async function recordPinFailurePersistent(
  tripId: string,
  memberId: string,
  nowMs: number = Date.now(),
): Promise<PinLockoutState> {
  const key = pinLockoutKey(tripId, memberId);
  let current: PinLockoutState = { failures: 0, lockedUntilMs: null };

  if (isRedisConfigured()) {
    current = (await redisCacheGetJson<PinLockoutState>(key, "pin-lockout")) ?? current;
  } else if (isDatabaseMode()) {
    const row = await prisma.mapCacheEntry.findUnique({ where: { key } });
    if (row) {
      try {
        current = JSON.parse(row.valueJson) as PinLockoutState;
      } catch {
        current = { failures: 0, lockedUntilMs: null };
      }
    }
  } else {
    current = getPinLockoutMap().get(key) ?? current;
  }

  if (current.lockedUntilMs && nowMs >= current.lockedUntilMs) {
    current = { failures: 0, lockedUntilMs: null };
  }

  const failures = current.failures + 1;
  const next: PinLockoutState = {
    failures,
    lockedUntilMs:
      failures >= PIN_MAX_FAILURES ? nowMs + PIN_LOCKOUT_MS : null,
  };

  if (isRedisConfigured()) {
    await redisCacheSetJson(
      key,
      next,
      Math.ceil((PIN_LOCKOUT_MS + 60_000) / 1000),
      "pin-lockout",
    );
  } else if (isDatabaseMode()) {
    const nowDate = new Date(nowMs);
    const expiresAt = new Date(nowMs + PIN_LOCKOUT_MS + 60_000);
    await prisma.mapCacheEntry.upsert({
      where: { key },
      create: {
        key,
        kind: "pin_lockout",
        valueJson: JSON.stringify(next),
        fetchedAt: nowDate,
        expiresAt,
        staleUntil: expiresAt,
      },
      update: {
        valueJson: JSON.stringify(next),
        fetchedAt: nowDate,
        expiresAt,
        staleUntil: expiresAt,
      },
    });
  } else {
    getPinLockoutMap().set(key, next);
  }
  return next;
}

export async function clearPinFailuresPersistent(
  tripId: string,
  memberId: string,
): Promise<void> {
  const key = pinLockoutKey(tripId, memberId);
  if (isRedisConfigured()) {
    await redisCacheDelete(key);
    return;
  }
  if (isDatabaseMode()) {
    await prisma.mapCacheEntry.deleteMany({ where: { key } });
  } else {
    getPinLockoutMap().delete(key);
  }
}

export function resetPinLockoutForTests(): void {
  globalPinLockout.__weekendPinLockout = new Map();
}
