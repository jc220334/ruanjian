import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  consumeAiQuota,
  resetAiRateLimitForTests,
} from "@/lib/security/rate-limit";

beforeEach(() => {
  resetAiRateLimitForTests();
  vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", "2");
  vi.stubEnv("AI_DAILY_QUOTA", "3");
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetAiRateLimitForTests();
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
});
