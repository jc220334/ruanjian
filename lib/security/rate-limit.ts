import { prisma } from "@/lib/db";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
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
  const minuteLimit = positiveInteger(
    "AI_RATE_LIMIT_PER_MINUTE",
    10,
  );
  const dailyLimit = positiveInteger("AI_DAILY_QUOTA", 100);
  const minute = state.minuteBuckets.get(minuteKey);
  const daily = state.dailyBuckets.get(dailyKey);

  if (minute && minute.count >= minuteLimit) {
    throw new MockServiceError(
      429,
      "AI_RATE_LIMITED",
      "AI请求过于频繁，请稍后再试",
    );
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
    throw new MockServiceError(
      429,
      "RATE_LIMITED",
      "恢复码尝试过于频繁，请稍后再试",
    );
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
  if (!isDatabaseMode()) {
    consumeAiQuota(params);
    return;
  }

  const now = params.now ?? new Date();
  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const currentDayKey = dayKey(now);
  const minuteLimit = positiveInteger("AI_RATE_LIMIT_PER_MINUTE", 10);
  const dailyLimit = positiveInteger("AI_DAILY_QUOTA", 100);
  const actor = `${params.tripId}:${params.memberId}`;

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
      throw new MockServiceError(
        429,
        "AI_RATE_LIMITED",
        "AI请求过于频繁，请稍后再试",
      );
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
