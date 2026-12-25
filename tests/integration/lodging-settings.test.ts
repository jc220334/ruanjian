import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUT as putLodgingRoute } from "@/app/api/trips/[tripId]/lodging/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  getDatabaseWorkspace,
} from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  body: unknown,
): Request {
  return new Request(url, {
    method: "PUT",
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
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

describe("shared lodging settings", () => {
  it("saves a geocoded common lodging and only permits the organizer to change it", async () => {
    const created = await createTripInDatabase({
      title: "住宿锚点测试",
      origin: "北京",
      destinationPreference: "成都",
      expectedMemberCount: 2,
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-20T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 60000, age: 30 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: false,
    });
    createdTripIds.push(created.tripId);
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "普通成员",
      age: 28,
    });
    const body = {
      name: "春熙路酒店",
      address: "成都市锦江区春熙路",
      latitude: 30.655,
      longitude: 104.08,
    };
    const context = {
      params: Promise.resolve({ tripId: created.tripId }),
    };

    const forbidden = await putLodgingRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/lodging`,
        joined.token,
        body,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(forbidden.status).toBe(403);

    const saved = await putLodgingRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/lodging`,
        created.sessionToken,
        body,
      ),
      context,
    );
    expect(saved.status).toBe(200);
    const workspace = await getDatabaseWorkspace(
      new Request(`http://localhost/api/trips/${created.tripId}/workspace`, {
        headers: {
          cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(created.sessionToken)}`,
        },
      }),
      created.tripId,
    );
    expect(workspace.lodging).toMatchObject(body);
  });
});
