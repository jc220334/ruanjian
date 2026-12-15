import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DELETE as revokeInviteRoute,
  GET as getInviteRoute,
  POST as rotateInviteRoute,
} from "@/app/api/trips/[tripId]/invitation/route";
import { POST as joinTripRoute } from "@/app/api/trips/[tripId]/members/route";
import { GET as getInvitePreviewRoute } from "@/app/api/trips/[tripId]/invitations/[shareToken]/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import {
  createTripInDatabase,
  getDatabaseWorkspace,
  getInvitePreview,
} from "@/lib/db-services/trip-service";
import type { OrganizerInviteLink } from "@/types/trip";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  method = "GET",
): Request {
  return new Request(url, {
    method,
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
}

async function createFixture() {
  const created = await createTripInDatabase({
    title: "B2-08邀请治理测试",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: { name: "发起人", maxBudgetCents: 60000 },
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

describe("B2-08 invitation lifecycle", () => {
  it("stores exact ages privately and only exposes age bands to the workspace", async () => {
    const created = await createTripInDatabase({
      title: "年龄隐私与骑行资格测试",
      origin: "北京",
      destinationPreference: "青岛",
      expectedMemberCount: 2,
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-20T20:00:00+08:00",
      organizer: { name: "发起人", maxBudgetCents: 60000, age: 14 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: false,
    });
    createdTripIds.push(created.tripId);
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "未成年成员",
      age: 9,
    });
    const stored = await prisma.member.findMany({
      where: { tripId: created.tripId },
      orderBy: { createdAt: "asc" },
    });
    expect(stored.map((member) => member.age)).toEqual([14, 9]);

    const workspace = await getDatabaseWorkspace(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/workspace`,
        created.sessionToken,
      ),
      created.tripId,
    );
    expect(
      workspace.members.find((member) => member.id === created.memberId)
        ?.ageBand,
    ).toBe("age_12_15");
    expect(
      workspace.members.find((member) => member.id === joined.member.memberId)
        ?.ageBand,
    ).toBe("under_12");
    expect(
      workspace.members.every((member) => !("age" in member)),
    ).toBe(true);
  });

  it("returns a seven-day reusable invite and only organizer can manage it", async () => {
    const created = await createFixture();
    const response = await getInviteRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/invitation`,
        created.sessionToken,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const payload = (await response.json()) as {
      data: OrganizerInviteLink;
    };
    expect(response.status).toBe(200);
    expect(payload.data.status).toBe("active");
    expect(payload.data.invitePath).toContain(created.shareToken);
    expect(payload.data.expiresAt).toBeTruthy();
    const ttl =
      new Date(payload.data.expiresAt!).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);

    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "普通成员",
    });
    const forbidden = await rotateInviteRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/invitation`,
        joined.token,
        "POST",
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    expect(forbidden.status).toBe(403);
  });

  it("accepts age when joining through the member API", async () => {
    const created = await createTripInDatabase({
      title: "邀请加入年龄测试",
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
    const response = await joinTripRoute(
      new Request(
        `http://localhost/api/trips/${created.tripId}/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            shareToken: created.shareToken,
            name: "骑行成员",
            age: 16,
          }),
        },
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const payload = (await response.json()) as {
      data: { member: { memberId: string } };
    };

    expect(response.status).toBe(201);
    const member = await prisma.member.findUniqueOrThrow({
      where: { id: payload.data.member.memberId },
    });
    expect(member.age).toBe(16);
  });

  it("revokes and rotates tokens, rejecting the old invitation", async () => {
    const created = await createFixture();
    const revoked = await revokeInviteRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/invitation`,
        created.sessionToken,
        "DELETE",
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const revokedPayload = (await revoked.json()) as {
      data: OrganizerInviteLink;
    };
    expect(revokedPayload.data.status).toBe("revoked");
    expect(revokedPayload.data.invitePath).toBeNull();

    const preview = await getInvitePreviewRoute(
      new Request("http://localhost"),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          shareToken: created.shareToken,
        }),
      },
    );
    const previewPayload = (await preview.json()) as {
      error: { code: string };
    };
    expect(preview.status).toBe(410);
    expect(previewPayload.error.code).toBe("INVITE_REVOKED");

    const rotated = await rotateInviteRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/invitation`,
        created.sessionToken,
        "POST",
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );
    const rotatedPayload = (await rotated.json()) as {
      data: OrganizerInviteLink;
    };
    expect(rotatedPayload.data.shareToken).not.toBe(created.shareToken);
    expect(rotatedPayload.data.status).toBe("active");

    await expect(
      createMemberSession({
        tripId: created.tripId,
        shareToken: created.shareToken,
        name: "旧链接成员",
      }),
    ).rejects.toMatchObject({ code: "TRIP_NOT_FOUND" });

    const activePreview = await getInvitePreview(
      created.tripId,
      rotatedPayload.data.shareToken,
    );
    expect(activePreview.tripId).toBe(created.tripId);
  });

  it("rejects an expired invitation", async () => {
    const created = await createFixture();
    await prisma.trip.update({
      where: { id: created.tripId },
      data: {
        shareTokenExpiresAt: new Date("2026-12-01T00:00:00+08:00"),
      },
    });
    const response = await getInvitePreviewRoute(
      new Request("http://localhost"),
      {
        params: Promise.resolve({
          tripId: created.tripId,
          shareToken: created.shareToken,
        }),
      },
    );
    const payload = (await response.json()) as {
      error: { code: string };
    };
    expect(response.status).toBe(410);
    expect(payload.error.code).toBe("INVITE_EXPIRED");
  });
});
