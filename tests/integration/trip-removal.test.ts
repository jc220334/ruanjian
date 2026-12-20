import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as deleteTripRoute } from "@/app/api/trips/[tripId]/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function requestWithToken(url: string, token: string): Request {
  return new Request(url, {
    method: "DELETE",
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
}

async function createFixture() {
  const created = await createTripInDatabase({
    title: "计划移除测试",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: { name: "发起人", maxBudgetCents: 60000, age: 30 },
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

describe("trip removal", () => {
  it("lets only the organizer delete the entire trip", async () => {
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

    const forbidden = await deleteTripRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}`,
        joined.token,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(forbidden.status).toBe(403);
    expect(
      await prisma.trip.findUnique({ where: { id: created.tripId } }),
    ).not.toBeNull();

    const deleted = await deleteTripRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}`,
        created.sessionToken,
      ),
      context,
    );
    const payload = (await deleted.json()) as {
      data: { deletedTripId: string; removed: boolean; mode: string };
    };
    expect(deleted.status).toBe(200);
    expect(payload.data).toMatchObject({
      deletedTripId: created.tripId,
      removed: true,
      mode: "deleted",
    });
    expect(
      await prisma.trip.findUnique({ where: { id: created.tripId } }),
    ).toBeNull();
  });
});
