import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH as patchTripRoute } from "@/app/api/trips/[tripId]/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  body: unknown,
): Request {
  return new Request(url, {
    method: "PATCH",
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function createFixture() {
  const created = await createTripInDatabase({
    title: "日期修改测试",
    origin: "成都",
    destinationPreference: "成都",
    expectedMemberCount: 2,
    startAt: "2027-01-02T09:00:00+08:00",
    endAt: "2027-01-03T20:00:00+08:00",
    organizer: { name: "发起人", maxBudgetCents: 100000, age: 30 },
    sharedPreferences: [],
    initialConstraints: [],
    mustTravelTogether: false,
  });
  createdTripIds.push(created.tripId);
  return created;
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("trip date editing", () => {
  it("lets only the organizer change dates before publishing", async () => {
    const created = await createFixture();
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "普通成员",
      age: 28,
    });
    const context = {
      params: Promise.resolve({ tripId: created.tripId }),
    };
    const url = `http://localhost/api/trips/${created.tripId}`;
    const nextDates = {
      startAt: "2027-01-10T08:30:00+08:00",
      endAt: "2027-01-12T19:30:00+08:00",
    };

    const forbidden = await patchTripRoute(
      requestWithToken(url, joined.token, nextDates),
      context,
    );
    expect(forbidden.status).toBe(403);

    const invalid = await patchTripRoute(
      requestWithToken(url, created.sessionToken, {
        startAt: "2027-01-12T19:30:00+08:00",
        endAt: "2027-01-10T08:30:00+08:00",
      }),
      context,
    );
    expect(invalid.status).toBe(400);

    const updated = await patchTripRoute(
      requestWithToken(url, created.sessionToken, nextDates),
      context,
    );
    expect(updated.status).toBe(200);
    const stored = await prisma.trip.findUniqueOrThrow({
      where: { id: created.tripId },
      select: { startAt: true, endAt: true },
    });
    expect(stored.startAt.toISOString()).toBe("2027-01-10T00:30:00.000Z");
    expect(stored.endAt.toISOString()).toBe("2027-01-12T11:30:00.000Z");

    await prisma.trip.update({
      where: { id: created.tripId },
      data: { currentVersion: 1 },
    });
    const published = await patchTripRoute(
      requestWithToken(url, created.sessionToken, nextDates),
      context,
    );
    expect(published.status).toBe(409);
  });
});
