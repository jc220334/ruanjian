import Redis, { type RedisOptions } from "ioredis";

import { logger } from "@/lib/infra/logger";
import { recordCacheMetric } from "@/lib/infra/telemetry";

const MAX_FALLBACK_CACHE_SIZE = 2_000;

type FallbackEntry = {
  value: string;
  expiresAtMs: number;
};

type FallbackCounter = {
  count: number;
  expiresAtMs: number;
};

type RedisHub = {
  client: Redis | null;
  pub: Redis | null;
  sub: Redis | null;
  fallbackCache: Map<string, FallbackEntry>;
  fallbackCounters: Map<string, FallbackCounter>;
  localSubs: Map<string, Set<(message: string, channel: string) => void>>;
  subAttached: boolean;
  shutdownHooked: boolean;
};

const globalRedis = globalThis as typeof globalThis & {
  __weekendRedisHub?: RedisHub;
};

function getHub(): RedisHub {
  if (!globalRedis.__weekendRedisHub) {
    globalRedis.__weekendRedisHub = {
      client: null,
      pub: null,
      sub: null,
      fallbackCache: new Map(),
      fallbackCounters: new Map(),
      localSubs: new Map(),
      subAttached: false,
      shutdownHooked: false,
    };
  }
  return globalRedis.__weekendRedisHub;
}

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL?.trim());
}

function buildRedisOptions(): RedisOptions {
  return {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: false,
    connectTimeout: 5_000,
    retryStrategy(times) {
      if (times > 10) return null;
      return Math.min(times * 200, 3_000);
    },
  };
}

function createRedisConnection(role: string): Redis | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;
  const conn = new Redis(url, buildRedisOptions());
  conn.on("error", (err) => {
    logger.warn({ err: err.message, role }, "Redis connection error");
  });
  if (process.env.VITEST === "true") {
    conn.on("ready", () => {
      conn.stream?.unref?.();
    });
  }
  registerShutdownHook();
  return conn;
}

function registerShutdownHook(): void {
  const hub = getHub();
  if (hub.shutdownHooked || typeof process === "undefined" || typeof process.once !== "function") {
    return;
  }
  hub.shutdownHooked = true;
  const closeAll = () => {
    for (const c of [hub.client, hub.pub, hub.sub]) {
      if (c) {
        c.disconnect();
      }
    }
  };
  process.once("SIGTERM", closeAll);
  process.once("SIGINT", closeAll);
}

export function getRedisClient(): Redis | null {
  const hub = getHub();
  if (!isRedisConfigured()) return null;
  if (!hub.client) {
    hub.client = createRedisConnection("main");
  }
  return hub.client;
}

export function getRedisPubClient(): Redis | null {
  const hub = getHub();
  if (!isRedisConfigured()) return null;
  if (!hub.pub) {
    hub.pub = createRedisConnection("pub");
  }
  return hub.pub;
}

export function getRedisSubClient(): Redis | null {
  const hub = getHub();
  if (!isRedisConfigured()) return null;
  if (!hub.sub) {
    hub.sub = createRedisConnection("sub");
  }
  return hub.sub;
}

export async function checkRedisHealth(): Promise<"ok" | "unavailable" | "not_configured"> {
  if (!isRedisConfigured()) return "not_configured";
  const client = getRedisClient();
  if (!client) return "unavailable";
  try {
    const pong = await client.ping();
    return pong === "PONG" ? "ok" : "unavailable";
  } catch {
    return "unavailable";
  }
}

function setBoundedFallbackCache(key: string, value: string, ttlSeconds: number): void {
  const cache = getHub().fallbackCache;
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, {
    value,
    expiresAtMs: Date.now() + Math.max(1, ttlSeconds) * 1000,
  });
  while (cache.size > MAX_FALLBACK_CACHE_SIZE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

function getBoundedFallbackCache(key: string): string | null {
  const cache = getHub().fallbackCache;
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAtMs <= Date.now()) {
    cache.delete(key);
    return null;
  }
  // Refresh LRU order
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

export async function redisCacheGetJson<T>(
  key: string,
  scope = "default",
): Promise<T | null> {
  const client = getRedisClient();
  if (client) {
    try {
      const raw = await client.get(key);
      if (raw === null) {
        recordCacheMetric(scope, "miss");
        return null;
      }
      recordCacheMetric(scope, "hit");
      return JSON.parse(raw) as T;
    } catch (err) {
      recordCacheMetric(scope, "error");
      logger.warn({ err, key, scope }, "Redis cache get failed, falling back");
    }
  }

  const raw = getBoundedFallbackCache(key);
  if (raw === null) {
    recordCacheMetric(scope, "miss");
    return null;
  }
  recordCacheMetric(scope, "hit");
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function redisCacheSetJson(
  key: string,
  value: unknown,
  ttlSeconds: number,
  scope = "default",
): Promise<void> {
  const serialized = JSON.stringify(value);
  const ttl = Math.max(1, Math.floor(ttlSeconds));
  const client = getRedisClient();
  if (client) {
    try {
      await client.set(key, serialized, "EX", ttl);
      return;
    } catch (err) {
      recordCacheMetric(scope, "error");
      logger.warn({ err, key, scope }, "Redis cache set failed, using fallback");
    }
  }
  setBoundedFallbackCache(key, serialized, ttl);
}

export async function redisCacheDelete(key: string): Promise<void> {
  getHub().fallbackCache.delete(key);
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.del(key);
  } catch (err) {
    logger.warn({ err, key }, "Redis cache delete failed");
  }
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window_ms)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry_ms = window_ms
  if #oldest >= 2 then
    retry_ms = math.max(1000, window_ms - (now - tonumber(oldest[2])))
  end
  return {0, count, math.ceil(retry_ms / 1000)}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window_ms + 1000)
return {1, count + 1, 0}
`;

export async function consumeSlidingWindowRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}): Promise<{ allowed: boolean; count: number; retryAfterSeconds: number }> {
  const nowMs = params.nowMs ?? Date.now();
  const windowMs = Math.max(1, params.windowSeconds) * 1000;
  const client = getRedisClient();

  if (client) {
    try {
      const member = `${nowMs}-${Math.random().toString(36).slice(2, 10)}`;
      const res = (await client.eval(
        SLIDING_WINDOW_LUA,
        1,
        params.key,
        String(nowMs),
        String(windowMs),
        String(params.limit),
        member,
      )) as [number, number, number];
      return {
        allowed: Number(res[0]) === 1,
        count: Number(res[1]),
        retryAfterSeconds: Number(res[2]),
      };
    } catch (err) {
      logger.warn({ err, key: params.key }, "Redis sliding window failed, using fallback");
    }
  }

  return consumeFallbackCounter(params.key, params.limit, params.windowSeconds, nowMs);
}

const DAILY_QUOTA_LUA = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])

local current = tonumber(redis.call('GET', key) or '0')
if current >= limit then
  local rem = redis.call('TTL', key)
  if rem < 0 then rem = ttl end
  return {0, current, rem}
end
local next_val = redis.call('INCR', key)
if next_val == 1 then
  redis.call('EXPIRE', key, ttl)
end
return {1, next_val, 0}
`;

export async function consumeDailyQuotaRedis(params: {
  key: string;
  limit: number;
  ttlSeconds?: number;
  nowMs?: number;
}): Promise<{ allowed: boolean; count: number; retryAfterSeconds: number }> {
  const ttlSeconds = Math.max(60, Math.floor(params.ttlSeconds ?? 86_400));
  const nowMs = params.nowMs ?? Date.now();
  const client = getRedisClient();

  if (client) {
    try {
      const res = (await client.eval(
        DAILY_QUOTA_LUA,
        1,
        params.key,
        String(params.limit),
        String(ttlSeconds),
      )) as [number, number, number];
      return {
        allowed: Number(res[0]) === 1,
        count: Number(res[1]),
        retryAfterSeconds: Number(res[2]),
      };
    } catch (err) {
      logger.warn({ err, key: params.key }, "Redis daily quota failed, using fallback");
    }
  }

  return consumeFallbackCounter(params.key, params.limit, ttlSeconds, nowMs);
}

function consumeFallbackCounter(
  key: string,
  limit: number,
  windowSeconds: number,
  nowMs: number,
): { allowed: boolean; count: number; retryAfterSeconds: number } {
  const counters = getHub().fallbackCounters;
  const existing = counters.get(key);
  if (existing && existing.expiresAtMs > nowMs) {
    if (existing.count >= limit) {
      return {
        allowed: false,
        count: existing.count,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAtMs - nowMs) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, count: existing.count, retryAfterSeconds: 0 };
  }

  if (counters.size > MAX_FALLBACK_CACHE_SIZE) {
    for (const [k, v] of counters) {
      if (v.expiresAtMs <= nowMs) counters.delete(k);
    }
    if (counters.size > MAX_FALLBACK_CACHE_SIZE) {
      const oldest = counters.keys().next().value;
      if (oldest !== undefined) counters.delete(oldest);
    }
  }

  counters.set(key, {
    count: 1,
    expiresAtMs: nowMs + windowSeconds * 1000,
  });
  return { allowed: true, count: 1, retryAfterSeconds: 0 };
}

export async function redisPublish(channel: string, message: string): Promise<void> {
  const pub = getRedisPubClient();
  if (pub) {
    try {
      await pub.publish(channel, message);
      return;
    } catch (err) {
      logger.warn({ err, channel }, "Redis publish failed");
    }
  }

  const localListeners = getHub().localSubs.get(channel);
  if (!localListeners) return;
  for (const listener of Array.from(localListeners)) {
    try {
      listener(message, channel);
    } catch {
      // Isolate subscriber errors
    }
  }
}

export async function redisSubscribe(
  channel: string,
  handler: (message: string, channel: string) => void,
): Promise<() => Promise<void>> {
  const hub = getHub();
  let set = hub.localSubs.get(channel);
  const isFirst = !set;
  if (!set) {
    set = new Set();
    hub.localSubs.set(channel, set);
  }
  set.add(handler);

  const sub = getRedisSubClient();
  if (sub) {
    if (!hub.subAttached) {
      hub.subAttached = true;
      sub.on("message", (ch, msg) => {
        const listeners = getHub().localSubs.get(ch);
        if (!listeners) return;
        for (const fn of Array.from(listeners)) {
          try {
            fn(msg, ch);
          } catch {
            // Isolate listener errors
          }
        }
      });
    }
    if (isFirst) {
      try {
        await sub.subscribe(channel);
      } catch (err) {
        logger.warn({ err, channel }, "Redis subscribe failed");
      }
    }
  }

  return async () => {
    const activeHub = getHub();
    const listeners = activeHub.localSubs.get(channel);
    if (!listeners) return;
    listeners.delete(handler);
    if (listeners.size === 0) {
      activeHub.localSubs.delete(channel);
      if (activeHub.sub) {
        try {
          await activeHub.sub.unsubscribe(channel);
        } catch {
          // Ignore unsubscribe error
        }
      }
    }
  };
}

export function resetRedisFallbackForTests(): void {
  const hub = getHub();
  hub.fallbackCache.clear();
  hub.fallbackCounters.clear();
  hub.localSubs.clear();
}
