import { afterEach, describe, expect, it, vi } from "vitest";

import { GET as getInvitationRoute } from "@/app/api/trips/[tripId]/invitation/route";
import { POST as generatePlansRoute } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  createMemberSession,
} from "@/lib/db-services/member-service";
import { getDatabasePlans } from "@/lib/db-services/plan-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";

const createdTripIds: string[] = [];

function requestWithToken(
  url: string,
  token: string,
  init?: RequestInit,
): Request {
  return new Request(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
}

async function createTripFixture() {
  const created = await createTripInDatabase({
    title: "V0.4桥接测试旅行",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: {
      name: "桥接测试发起人",
      maxBudgetCents: 60000,
    },
    sharedPreferences: ["海边"],
    initialConstraints: [],
    mustTravelTogether: false,
  });

  createdTripIds.push(created.tripId);
  return created;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: createdTripIds.splice(0) } },
    });
  }
});

describe("v0.4 B-side integration", () => {
  it("lets only the organizer re-fetch the reusable invite link", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const created = await createTripFixture();
    const organizerRequest = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/invitation`,
      created.sessionToken,
    );
    const organizerResponse = await getInvitationRoute(organizerRequest, {
      params: Promise.resolve({ tripId: created.tripId }),
    });
    const organizerPayload = (await organizerResponse.json()) as {
      data: {
        shareToken: string;
        invitePath: string;
      };
    };

    expect(organizerResponse.status).toBe(200);
    expect(organizerPayload.data.shareToken).toBe(created.shareToken);
    expect(organizerPayload.data.invitePath).toContain(
      `/trips/${created.tripId}/join?invite=`,
    );

    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "普通成员",
    });
    const memberResponse = await getInvitationRoute(
      requestWithToken(
        `http://localhost/api/trips/${created.tripId}/invitation`,
        joined.token,
      ),
      { params: Promise.resolve({ tripId: created.tripId }) },
    );

    expect(memberResponse.status).toBe(403);
  });

  it("saves regenerated AI plans into the candidate list without duplicates", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
    const created = await createTripFixture();
    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/ai/plans/generate`,
      created.sessionToken,
      { method: "POST" },
    );

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await generatePlansRoute(request, {
        params: Promise.resolve({ tripId: created.tripId }),
      });
      const payload = (await response.json()) as {
        data: { savedToCandidates: boolean };
      };
      expect(response.status).toBe(200);
      expect(payload.data.savedToCandidates).toBe(true);
    }

    const list = await getDatabasePlans({
      request,
      tripId: created.tripId,
    });

    expect(list.plans).toHaveLength(3);
    expect(list.plans.map((plan) => plan.type).sort()).toEqual([
      "budget",
      "experience",
      "safe",
    ]);
    expect(
      list.plans.every((plan) =>
        plan.memberCosts.every(
          (cost) =>
            cost.memberId === created.memberId &&
            cost.estimatedCostCents >= 0,
        ),
      ),
    ).toBe(true);
  });
});
