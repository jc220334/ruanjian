import { beforeEach, describe, expect, it } from "vitest";

import {
  consumeDailyQuotaRedis,
  consumeSlidingWindowRateLimit,
  redisCacheDelete,
  redisCacheGetJson,
  redisCacheSetJson,
  redisPublish,
  redisSubscribe,
  resetRedisFallbackForTests,
} from "@/lib/infra/redis";

describe("production Redis abstraction & bounded fallback", () => {
  beforeEach(() => {
    delete process.env.REDIS_URL;
    resetRedisFallbackForTests();
  });

  it("supports JSON cache get/set/delete", async () => {
    await redisCacheSetJson("k1", { city: "青岛", ok: true }, 60, "test");
    expect(await redisCacheGetJson("k1", "test")).toEqual({
      city: "青岛",
      ok: true,
    });
    await redisCacheDelete("k1");
    expect(await redisCacheGetJson("k1", "test")).toBeNull();
  });

  it("enforces sliding window rate limit", async () => {
    const now = Date.now();
    expect(
      (await consumeSlidingWindowRateLimit({ key: "rl:1", limit: 2, windowSeconds: 60, nowMs: now })).allowed,
    ).toBe(true);
    expect(
      (await consumeSlidingWindowRateLimit({ key: "rl:1", limit: 2, windowSeconds: 60, nowMs: now + 1000 })).allowed,
    ).toBe(true);
    const blocked = await consumeSlidingWindowRateLimit({
      key: "rl:1",
      limit: 2,
      windowSeconds: 60,
      nowMs: now + 2000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("enforces daily quota counters", async () => {
    expect((await consumeDailyQuotaRedis({ key: "dq:1", limit: 1 })).allowed).toBe(true);
    expect((await consumeDailyQuotaRedis({ key: "dq:1", limit: 1 })).allowed).toBe(false);
  });

  it("delivers pub/sub messages across local subscribers", async () => {
    const received: string[] = [];
    const unsub = await redisSubscribe("trip:live-sync:t1", (msg) => {
      received.push(msg);
    });
    await redisPublish("trip:live-sync:t1", JSON.stringify({ revision: "42" }));
    expect(received).toHaveLength(1);
    expect(received[0]).toContain("42");
    await unsub();
    await redisPublish("trip:live-sync:t1", "after-unsub");
    expect(received).toHaveLength(1);
  });
});
