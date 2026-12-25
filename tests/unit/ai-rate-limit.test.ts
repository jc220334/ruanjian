import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/db";
import {
  consumeAiQuota,
  consumeAiQuotaPersistent,
  consumeRecoveryAttemptQuotaPersistent,
  resetAiRateLimitForTests,
  resetRecoveryRateLimitForTests,
} from "@/lib/security/rate-limit";

beforeEach(() => {
  resetAiRateLimitForTests();
  resetRecoveryRateLimitForTests();
  vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "2");
  vi.stubEnv("AI_DAILY_QUOTA", "3");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetAiRateLimitForTests();
  resetRecoveryRateLimitForTests();
  await prisma.mapQuotaCounter.deleteMany({
    where: {
      OR: [
        { scopeKey: { contains: "trip-ai-db-limit" } },
        { scopeKey: { contains: "trip-recovery-db-limit" } },
      ],
    },
  });
});

describe("AI rate limiting", () => {
  it("enforces minute and daily quotas per trip member", () => {
    const base = {
      tripId: "trip-ai-limit",
      memberId: "member-ai-limit",
      now: new Date("2026-12-10T10:00:00+08:00"),
    };
    consumeAiQuota(base);
    consumeAiQuota(base);
    expect(() => consumeAiQuota(base)).toThrowError(
      expect.objectContaining({ code: "AI_RATE_LIMITED", status: 429 }),
    );

    resetAiRateLimitForTests();
    vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "10");
    consumeAiQuota(base);
    consumeAiQuota({
      ...base,
      now: new Date("2026-12-10T10:01:00+08:00"),
    });
    consumeAiQuota({
      ...base,
      now: new Date("2026-12-10T10:02:00+08:00"),
    });
    expect(() =>
      consumeAiQuota({
        ...base,
        now: new Date("2026-12-10T10:03:00+08:00"),
      }),
    ).toThrowError(
      expect.objectContaining({
        code: "AI_DAILY_QUOTA_EXHAUSTED",
        status: 429,
      }),
    );
  });

  it("persists AI and recovery quotas in MapQuotaCounter across memory resets in DB mode", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "2");
    vi.stubEnv("AI_DAILY_QUOTA", "3");

    const base = {
      tripId: "trip-ai-db-limit",
      memberId: "member-ai-db-limit",
      now: new Date("2026-12-10T10:00:00+08:00"),
    };
    await consumeAiQuotaPersistent(base);
    resetAiRateLimitForTests();
    await consumeAiQuotaPersistent(base);
    resetAiRateLimitForTests();
    await expect(consumeAiQuotaPersistent(base)).rejects.toMatchObject({
      code: "AI_RATE_LIMITED",
      status: 429,
    });

    vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "10");
    await consumeAiQuotaPersistent({
      ...base,
      now: new Date("2026-12-10T10:01:00+08:00"),
    });
    resetAiRateLimitForTests();
    await expect(
      consumeAiQuotaPersistent({
        ...base,
        now: new Date("2026-12-10T10:02:00+08:00"),
      }),
    ).rejects.toMatchObject({
      code: "AI_DAILY_QUOTA_EXHAUSTED",
      status: 429,
    });

    const recoveryNow = new Date("2026-12-10T10:00:00+08:00");
    for (let i = 0; i < 10; i += 1) {
      await consumeRecoveryAttemptQuotaPersistent(
        "trip-recovery-db-limit",
        recoveryNow,
      );
      resetRecoveryRateLimitForTests();
    }
    await expect(
      consumeRecoveryAttemptQuotaPersistent(
        "trip-recovery-db-limit",
        recoveryNow,
      ),
    ).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
    });
  });
});
