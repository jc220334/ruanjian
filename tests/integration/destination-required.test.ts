import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as generatePlansRoute } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createTripInDatabase } from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  body?: unknown,
): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
  vi.stubEnv("WEATHER_PROVIDER_MODE", "mock");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("destination required before generating plans", () => {
  it("rejects theme-only preferences and accepts a concrete map destination", async () => {
    const created = await createTripInDatabase({
      title: "尚未确定目的地的旅行",
      origin: "北京",
      destinationPreference: "海边",
      expectedMemberCount: 2,
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-20T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 60000, age: 30 },
      sharedPreferences: ["看海"],
      initialConstraints: [],
      mustTravelTogether: false,
    });
    createdTripIds.push(created.tripId);
    const url = `http://localhost/api/trips/${created.tripId}/ai/plans/generate`;
    const context = { params: Promise.resolve({ tripId: created.tripId }) };

    const missing = await generatePlansRoute(
      requestWithToken(url, created.sessionToken),
      context,
    );
    const missingBody = (await missing.json()) as {
      error: { code: string; field: string };
    };
    expect(missing.status).toBe(409);
    expect(missingBody.error).toMatchObject({
      code: "DESTINATION_NOT_SET",
      field: "destination",
    });

    const selected = await generatePlansRoute(
      requestWithToken(url, created.sessionToken, {
        selectedRegion: "成都",
        selectedPlaces: [],
      }),
      context,
    );
    const selectedBody = (await selected.json()) as {
      data: { plans: Array<{ destination: string }> };
    };
    expect(selected.status).toBe(200);
    expect(
      selectedBody.data.plans.every((plan) => plan.destination === "成都"),
    ).toBe(true);
  });
});
