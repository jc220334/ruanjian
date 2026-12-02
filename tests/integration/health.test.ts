import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as getHealth } from "@/app/api/health/route";

afterEach(() => vi.unstubAllEnvs());

describe("runtime health", () => {
  it("marks database as not required in mock mode", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "mock");
    const response = await getHealth();
    const payload = (await response.json()) as {
      status: string;
      database: string;
    };

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      status: "ok",
      database: "not_required",
    });
  });

  it("checks database connectivity in db mode", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const response = await getHealth();
    const payload = (await response.json()) as {
      status: string;
      database: string;
    };

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      status: "ok",
      database: "ok",
    });
  });
});
