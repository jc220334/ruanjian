import { describe, expect, it } from "vitest";

import { getHealthStatus } from "../../lib/health";

describe("getHealthStatus", () => {
  it("returns a stable service payload", () => {
    const now = new Date("2026-11-30T10:00:00.000Z");
    const result = getHealthStatus(now);

    expect(result).toMatchObject({
      status: "ok",
      service: "weekend-trip-assistant",
      timestamp: "2026-11-30T10:00:00.000Z",
    });
  });

  it("uses a non-empty application version", () => {
    expect(getHealthStatus().version.length).toBeGreaterThan(0);
  });
});
