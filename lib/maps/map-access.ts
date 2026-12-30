import type { MapRouteSearchResult } from "@/lib/providers";
import { demoMembers } from "@/lib/mock-data/five-person-trip";
import { getRequestMemberId, isDemoTrip } from "@/lib/mock-services/store";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { prisma } from "@/lib/db";
import {
  consumeDailyQuotaRedis,
  consumeSlidingWindowRateLimit,
  isRedisConfigured,
  redisCacheGetJson,
  redisCacheSetJson,
} from "@/lib/infra/redis";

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

function secondsUntilChinaMidnight(now = new Date()): number {
  const cn = new Date(now.getTime() + 8 * 3600_000);
  const next = new Date(cn);
  next.setUTCHours(24, 0, 0, 0);
  return Math.max(60, Math.ceil((next.getTime() - cn.getTime()) / 1000));
}

export async function authorizeMapAccess(params: {
  request: Request;
  tripId: string;
}): Promise<{ memberId: string; role: string }> {
  if (isDatabaseMode()) {
    const context = await getActiveMemberContext(params.request, params.tripId);
    return {
      memberId: context.member.id,
      role: context.member.role === "organizer" ? "organizer" : "member",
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

export async function consumeMapQuota(params: {
  tripId: string;
  memberId: string;
  now?: Date;
}): Promise<void> {
  const now = params.now ?? new Date();
  const minuteLimit = positiveInteger("MAP_RATE_LIMIT_PER_MINUTE", 20);
  const dailyLimit = positiveInteger("MAP_DAILY_QUOTA", 300);
  const providerDailyLimit = positiveInteger("MAP_PROVIDER_DAILY_QUOTA", 300);
  const actorKey = `${params.tripId}:${params.memberId}`;
  const currentDay = chinaDayKey(now);

  if (isRedisConfigured()) {
    const minRes = await consumeSlidingWindowRateLimit({
      key: `rl:map-min:${actorKey}`,
      limit: minuteLimit,
      windowSeconds: 60,
      nowMs: now.getTime(),
    });
    if (!minRes.allowed) {
      throw new MapAccessError(
        429,
        "MAP_RATE_LIMITED",
        "地图请求过于频繁，请稍后再试",
        minRes.retryAfterSeconds,
      );
    }

    const ttl = secondsUntilChinaMidnight(now);
    const dayRes = await consumeDailyQuotaRedis({
      key: `rl:map-day:${actorKey}:${currentDay}`,
      limit: dailyLimit,
      ttlSeconds: ttl,
      nowMs: now.getTime(),
    });
    if (!dayRes.allowed) {
      throw new MapAccessError(
        429,
        "MAP_DAILY_QUOTA_EXHAUSTED",
        "今日地图查询额度已用完，请明天再试",
      );
    }

    const providerRes = await consumeDailyQuotaRedis({
      key: `rl:map-provider:baidu:${currentDay}`,
      limit: providerDailyLimit,
      ttlSeconds: ttl,
      nowMs: now.getTime(),
    });
    if (!providerRes.allowed) {
      throw new MapAccessError(
        429,
        "MAP_DAILY_QUOTA_EXHAUSTED",
        "今日地图服务总额度已达到免费额度保护上限，请明天再试",
      );
    }
    return;
  }

  const state = getState();
  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const minuteKey = `${actorKey}:${minuteWindow}`;
  const dayKey = `${actorKey}:${currentDay}`;
  const providerDayKey = `baidu-provider:${currentDay}`;

  const currentMinute = state.minuteBuckets.get(minuteKey);
  if (currentMinute && currentMinute.count >= minuteLimit) {
    const retryAfterSeconds = 60 - Math.floor((now.getTime() / 1000) % 60);
    throw new MapAccessError(
      429,
      "MAP_RATE_LIMITED",
      "地图请求过于频繁，请稍后再试",
      retryAfterSeconds,
    );
  }

  if (isDatabaseMode()) {
    await prisma.$transaction(async (tx) => {
      const memberRows = await tx.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "MapQuotaCounter" (
          "id",
          "scopeKey",
          "dayKey",
          "count",
          "updatedAt"
        )
        VALUES (
          ${crypto.randomUUID()},
          ${`member:${actorKey}`},
          ${currentDay},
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
      if (memberRows.length === 0) {
        throw new MapAccessError(
          429,
          "MAP_DAILY_QUOTA_EXHAUSTED",
          "今日地图查询额度已用完，请明天再试",
        );
      }

      const providerRows = await tx.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "MapQuotaCounter" (
          "id",
          "scopeKey",
          "dayKey",
          "count",
          "updatedAt"
        )
        VALUES (
          ${crypto.randomUUID()},
          ${"provider:baidu"},
          ${currentDay},
          1,
          CURRENT_TIMESTAMP
        )
        ON CONFLICT("scopeKey", "dayKey")
        DO UPDATE SET
          "count" = "MapQuotaCounter"."count" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "MapQuotaCounter"."count" < ${providerDailyLimit}
        RETURNING "count"
      `;
      if (providerRows.length === 0) {
        throw new MapAccessError(
          429,
          "MAP_DAILY_QUOTA_EXHAUSTED",
          "今日地图服务总额度已达到免费额度保护上限，请明天再试",
        );
      }
    });

    state.minuteBuckets.set(minuteKey, {
      windowStart: minuteWindow,
      count: (currentMinute?.count ?? 0) + 1,
    });
    return;
  }

  const currentDayBucket = state.dailyBuckets.get(dayKey);
  if (currentDayBucket && currentDayBucket.count >= dailyLimit) {
    throw new MapAccessError(
      429,
      "MAP_DAILY_QUOTA_EXHAUSTED",
      "今日地图查询额度已用完，请明天再试",
    );
  }

  const currentProviderDay = state.dailyBuckets.get(providerDayKey);
  if (currentProviderDay && currentProviderDay.count >= providerDailyLimit) {
    throw new MapAccessError(
      429,
      "MAP_DAILY_QUOTA_EXHAUSTED",
      "今日地图服务总额度已达到免费额度保护上限，请明天再试",
    );
  }

  state.minuteBuckets.set(minuteKey, {
    windowStart: minuteWindow,
    count: (currentMinute?.count ?? 0) + 1,
  });
  state.dailyBuckets.set(dayKey, {
    windowStart: now.getTime(),
    count: (currentDayBucket?.count ?? 0) + 1,
  });
  state.dailyBuckets.set(providerDayKey, {
    windowStart: now.getTime(),
    count: (currentProviderDay?.count ?? 0) + 1,
  });

  if (state.minuteBuckets.size > 2_000) {
    for (const [key, bucket] of state.minuteBuckets) {
      if (bucket.windowStart < minuteWindow - 2) {
        state.minuteBuckets.delete(key);
      }
    }
  }
}

export async function consumePublicMapQuota(params: {
  scopeKey: string;
  now?: Date;
}): Promise<void> {
  const now = params.now ?? new Date();
  const minuteLimit = positiveInteger("MAP_RATE_LIMIT_PER_MINUTE", 20);
  const providerDailyLimit = positiveInteger("MAP_PROVIDER_DAILY_QUOTA", 300);
  const cleanScope = params.scopeKey.trim().slice(0, 80) || "editorial-guest";
  const currentDay = chinaDayKey(now);

  if (isRedisConfigured()) {
    const minRes = await consumeSlidingWindowRateLimit({
      key: `rl:map-public:${cleanScope}`,
      limit: minuteLimit,
      windowSeconds: 60,
      nowMs: now.getTime(),
    });
    if (!minRes.allowed) {
      throw new MapAccessError(
        429,
        "MAP_RATE_LIMITED",
        "地图请求过于频繁，请稍后再试",
        minRes.retryAfterSeconds,
      );
    }

    const providerRes = await consumeDailyQuotaRedis({
      key: `rl:map-provider:baidu:${currentDay}`,
      limit: providerDailyLimit,
      ttlSeconds: secondsUntilChinaMidnight(now),
      nowMs: now.getTime(),
    });
    if (!providerRes.allowed) {
      throw new MapAccessError(
        429,
        "MAP_DAILY_QUOTA_EXHAUSTED",
        "今日地图服务总额度已达到免费额度保护上限，请明天再试",
      );
    }
    return;
  }

  const state = getState();
  const minuteWindow = Math.floor(now.getTime() / 60_000);
  const minuteKey = `public:${cleanScope}:${minuteWindow}`;
  const providerDayKey = `baidu-provider:${currentDay}`;

  const currentMinute = state.minuteBuckets.get(minuteKey);
  if (currentMinute && currentMinute.count >= minuteLimit) {
    const retryAfterSeconds = 60 - Math.floor((now.getTime() / 1000) % 60);
    throw new MapAccessError(
      429,
      "MAP_RATE_LIMITED",
      "地图请求过于频繁，请稍后再试",
      retryAfterSeconds,
    );
  }

  if (isDatabaseMode()) {
    await prisma.$transaction(async (tx) => {
      const providerRows = await tx.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "MapQuotaCounter" (
          "id",
          "scopeKey",
          "dayKey",
          "count",
          "updatedAt"
        )
        VALUES (
          ${crypto.randomUUID()},
          ${"provider:baidu"},
          ${currentDay},
          1,
          CURRENT_TIMESTAMP
        )
        ON CONFLICT("scopeKey", "dayKey")
        DO UPDATE SET
          "count" = "MapQuotaCounter"."count" + 1,
          "updatedAt" = CURRENT_TIMESTAMP
        WHERE "MapQuotaCounter"."count" < ${providerDailyLimit}
        RETURNING "count"
      `;
      if (providerRows.length === 0) {
        throw new MapAccessError(
          429,
          "MAP_DAILY_QUOTA_EXHAUSTED",
          "今日地图服务总额度已达到免费额度保护上限，请明天再试",
        );
      }
    });

    state.minuteBuckets.set(minuteKey, {
      windowStart: minuteWindow,
      count: (currentMinute?.count ?? 0) + 1,
    });
    return;
  }

  const currentProviderDay = state.dailyBuckets.get(providerDayKey);
  if (currentProviderDay && currentProviderDay.count >= providerDailyLimit) {
    throw new MapAccessError(
      429,
      "MAP_DAILY_QUOTA_EXHAUSTED",
      "今日地图服务总额度已达到免费额度保护上限，请明天再试",
    );
  }

  state.minuteBuckets.set(minuteKey, {
    windowStart: minuteWindow,
    count: (currentMinute?.count ?? 0) + 1,
  });
  state.dailyBuckets.set(providerDayKey, {
    windowStart: now.getTime(),
    count: (currentProviderDay?.count ?? 0) + 1,
  });
}

export function routeCacheKey(params: {
  tripId?: string;
  mode: string;
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  city?: string;
  originCity?: string;
  destinationCity?: string;
}): string {
  return JSON.stringify([
    "route-v3",
    params.mode,
    Number(params.origin.latitude.toFixed(4)),
    Number(params.origin.longitude.toFixed(4)),
    Number(params.destination.latitude.toFixed(4)),
    Number(params.destination.longitude.toFixed(4)),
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

export async function getCachedMapRoutePersistent(
  key: string,
  options: { allowStale?: boolean } = {},
): Promise<MapRouteSearchResult | null> {
  if (isRedisConfigured()) {
    const fresh = await redisCacheGetJson<MapRouteSearchResult>(
      `cache:map:${key}`,
      "map-route",
    );
    if (fresh) return fresh;
    if (options.allowStale) {
      const stale = await redisCacheGetJson<MapRouteSearchResult>(
        `cache:map-stale:${key}`,
        "map-route-stale",
      );
      if (stale) return { ...stale, stale: true };
    }
    return null;
  }

  const state = getState();
  const now = Date.now();
  const memory = state.routeCache.get(key);
  if (memory) {
    if (memory.expiresAt > now) return structuredClone(memory.value);
    if (!options.allowStale) state.routeCache.delete(key);
  }
  if (!isDatabaseMode()) {
    return memory && options.allowStale ? structuredClone(memory.value) : null;
  }

  const cached = await prisma.mapCacheEntry.findUnique({
    where: { key },
  });
  if (
    !cached ||
    (!options.allowStale && cached.expiresAt.getTime() <= now) ||
    (options.allowStale && cached.staleUntil.getTime() <= now)
  ) {
    return null;
  }

  let parsed: MapRouteSearchResult;
  try {
    parsed = JSON.parse(cached.valueJson) as MapRouteSearchResult;
  } catch {
    await prisma.mapCacheEntry.delete({ where: { key } });
    return null;
  }
  const value = {
    ...parsed,
    ...(cached.expiresAt.getTime() <= now ? { stale: true } : {}),
  };
  state.routeCache.set(key, {
    expiresAt: cached.expiresAt.getTime(),
    value: structuredClone(value),
  });
  return value;
}

export async function cacheMapRoute(
  key: string,
  value: MapRouteSearchResult,
): Promise<void> {
  const ttlSeconds = positiveInteger("MAP_ROUTE_CACHE_TTL_SECONDS", 900);
  const staleTtlSeconds = positiveInteger("MAP_STALE_CACHE_TTL_SECONDS", 86_400);

  if (isRedisConfigured()) {
    await Promise.all([
      redisCacheSetJson(`cache:map:${key}`, value, ttlSeconds, "map-route"),
      redisCacheSetJson(
        `cache:map-stale:${key}`,
        value,
        ttlSeconds + staleTtlSeconds,
        "map-route-stale",
      ),
    ]);
    return;
  }

  const fetchedAt = new Date();
  const expiresAt = new Date(fetchedAt.getTime() + ttlSeconds * 1000);
  const staleUntil = new Date(expiresAt.getTime() + staleTtlSeconds * 1000);
  const state = getState();
  state.routeCache.set(key, {
    expiresAt: expiresAt.getTime(),
    value: structuredClone(value),
  });
  if (isDatabaseMode()) {
    await prisma.mapCacheEntry.upsert({
      where: { key },
      create: {
        key,
        kind: "route",
        valueJson: JSON.stringify(value),
        fetchedAt,
        expiresAt,
        staleUntil,
      },
      update: {
        kind: "route",
        valueJson: JSON.stringify(value),
        fetchedAt,
        expiresAt,
        staleUntil,
      },
    });
  }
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
