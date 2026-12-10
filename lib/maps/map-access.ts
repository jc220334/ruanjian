import type { MapRouteSearchResult } from "@/lib/providers";
import { demoMembers } from "@/lib/mock-data/five-person-trip";
import { getRequestMemberId, isDemoTrip } from "@/lib/mock-services/store";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";

export class MapAccessError extends Error {
  constructor(
    public readonly status: number,
    public readonly code:
      | "TRIP_NOT_FOUND"
      | "FORBIDDEN"
      | "MAP_RATE_LIMITED"
      | "MAP_DAILY_QUOTA_EXHAUSTED",
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "MapAccessError";
  }
}

type LimitBucket = {
  windowStart: number;
  count: number;
};

type RouteCacheEntry = {
  expiresAt: number;
  value: MapRouteSearchResult;
};

type MapAccessState = {
  minuteBuckets: Map<string, LimitBucket>;
  dailyBuckets: Map<string, LimitBucket>;
  routeCache: Map<string, RouteCacheEntry>;
};

const globalMapAccess = globalThis as typeof globalThis & {
  __weekendMapAccessState?: MapAccessState;
};

function getState(): MapAccessState {
  if (!globalMapAccess.__weekendMapAccessState) {
    globalMapAccess.__weekendMapAccessState = {
      minuteBuckets: new Map(),
      dailyBuckets: new Map(),
      routeCache: new Map(),
    };
  }
  return globalMapAccess.__weekendMapAccessState;
}

function positiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function chinaDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export async function authorizeMapAccess(params: {
  request: Request;
  tripId: string;
}): Promise<{ memberId: string; role: string }> {
  if (isDatabaseMode()) {
    const context = await getActiveMemberContext(
      params.request,
      params.tripId,
    );
    return {
      memberId: context.member.id,
      role:
        context.member.role === "organizer" ? "organizer" : "member",
    };
  }

  if (!isDemoTrip(params.tripId)) {
    throw new MapAccessError(404, "TRIP_NOT_FOUND", "找不到该旅行");
  }
  const memberId = getRequestMemberId(params.request);
  const member = demoMembers.find((item) => item.id === memberId);
  if (!member) {
    throw new MapAccessError(403, "FORBIDDEN", "当前成员不在旅行中");
  }
  return { memberId: member.id, role: member.role };
}

export function consumeMapQuota(params: {
  tripId: string;
  memberId: string;
  now?: Date;
}): void {
  const state = getState();
  const now = params.now ?? new Date();
  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const minuteLimit = positiveInteger(
    "MAP_RATE_LIMIT_PER_MINUTE",
    20,
  );
  const dailyLimit = positiveInteger("MAP_DAILY_QUOTA", 200);
  const actorKey = `${params.tripId}:${params.memberId}`;
  const minuteKey = `${actorKey}:${minuteWindow}`;
  const dayKey = `${actorKey}:${chinaDayKey(now)}`;

  const currentMinute = state.minuteBuckets.get(minuteKey);
  if (currentMinute && currentMinute.count >= minuteLimit) {
    const retryAfterSeconds =
      60 - Math.floor((now.getTime() / 1000) % 60);
    throw new MapAccessError(
      429,
      "MAP_RATE_LIMITED",
      "地图请求过于频繁，请稍后再试",
      retryAfterSeconds,
    );
  }

  const currentDay = state.dailyBuckets.get(dayKey);
  if (currentDay && currentDay.count >= dailyLimit) {
    throw new MapAccessError(
      429,
      "MAP_DAILY_QUOTA_EXHAUSTED",
      "今日地图查询额度已用完，请明天再试",
    );
  }

  state.minuteBuckets.set(minuteKey, {
    windowStart: minuteWindow,
    count: (currentMinute?.count ?? 0) + 1,
  });
  state.dailyBuckets.set(dayKey, {
    windowStart: now.getTime(),
    count: (currentDay?.count ?? 0) + 1,
  });

  if (state.minuteBuckets.size > 2_000) {
    for (const [key, bucket] of state.minuteBuckets) {
      if (bucket.windowStart < minuteWindow - 2) {
        state.minuteBuckets.delete(key);
      }
    }
  }
}

export function routeCacheKey(params: {
  tripId: string;
  mode: string;
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  city?: string;
  originCity?: string;
  destinationCity?: string;
}): string {
  return JSON.stringify([
    params.tripId,
    params.mode,
    params.origin.latitude,
    params.origin.longitude,
    params.destination.latitude,
    params.destination.longitude,
    params.city ?? "",
    params.originCity ?? "",
    params.destinationCity ?? "",
  ]);
}

export function getCachedMapRoute(key: string): MapRouteSearchResult | null {
  const state = getState();
  const entry = state.routeCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    state.routeCache.delete(key);
    return null;
  }
  return structuredClone(entry.value);
}

export function cacheMapRoute(
  key: string,
  value: MapRouteSearchResult,
): void {
  const ttlSeconds = positiveInteger("MAP_ROUTE_CACHE_TTL_SECONDS", 300);
  const state = getState();
  state.routeCache.set(key, {
    expiresAt: Date.now() + ttlSeconds * 1000,
    value: structuredClone(value),
  });
  if (state.routeCache.size > 500) {
    const now = Date.now();
    for (const [entryKey, entry] of state.routeCache) {
      if (entry.expiresAt <= now) state.routeCache.delete(entryKey);
    }
  }
}

export function resetMapAccessStateForTests(): void {
  globalMapAccess.__weekendMapAccessState = {
    minuteBuckets: new Map(),
    dailyBuckets: new Map(),
    routeCache: new Map(),
  };
}
