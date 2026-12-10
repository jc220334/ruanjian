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
