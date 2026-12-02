import { afterEach, describe, expect, it } from "vitest";

import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  createMemberSession,
  getActiveMemberContext,
  getCurrentMember,
} from "@/lib/db-services/member-service";
import {
  getDatabaseFinalPlan,
  getDatabasePlans,
  publishDatabasePlan,
} from "@/lib/db-services/plan-service";
import {
  createTripInDatabase,
  getDatabaseWorkspace,
  getInvitePreview,
} from "@/lib/db-services/trip-service";
import type {
  FinalTripPlan,
  PlanSummary,
} from "@/types/trip";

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
    title: "B-003集成测试旅行",
    origin: "北京",
    destinationPreference: "海边",
    expectedMemberCount: 2,
    startAt: "2026-12-12T09:00:00+08:00",
    endAt: "2026-12-13T20:00:00+08:00",
    organizer: {
      name: "组织者",
      maxBudgetCents: 80000,
    },
    sharedPreferences: ["轻松"],
    initialConstraints: [],
    mustTravelTogether: false,
  });

  createdTripIds.push(created.tripId);
  return created;
}

function buildPlanFixture(params: {
  tripId: string;
  organizerId: string;
  planId: string;
}): {
  planId: string;
  summary: PlanSummary;
  finalPlan: FinalTripPlan;
} {
  return {
    planId: params.planId,
    summary: {
      id: params.planId,
      type: "safe",
      title: "测试稳妥方案",
      destination: "测试目的地",
      summary: "用于B-003版本发布测试",
      estimatedTotalCostCents: 60000,
      estimatedPerPersonRangeCents: {
        min: 30000,
        max: 30000,
      },
      memberCosts: [
        {
          memberId: params.organizerId,
          estimatedCostCents: 30000,
          budgetStatus: "within",
        },
      ],
      durationText: "高铁往返约2小时",
      hardConstraintStatus: "passed",
      blockingConflictIds: [],
      dataConfidence: "mock",
      highlights: ["测试"],
      tradeoffs: [],
      risks: [],
      unknowns: [],
    },
    finalPlan: {
      tripId: params.tripId,
      planId: params.planId,
      title: "测试最终行程",
      status: "confirmed",
      version: 1,
      isDemo: false,
      sharedSegments: [
        {
          id: "segment-test",
          startAt: "2026-12-12T09:00:00+08:00",
          endAt: "2026-12-12T10:00:00+08:00",
          title: "测试共同行程",
          location: "测试地点",
          participantIds: [params.organizerId],
          status: "planned",
        },
      ],
      branches: [],
      costItems: [
        {
          id: "cost-test",
          title: "测试费用",
          amountCents: 30000,
          scope: "personal",
          participantIds: [params.organizerId],
          source: "mock",
        },
      ],
      totals: {
        teamTotalCents: 30000,
        memberTotals: [
          {
            memberId: params.organizerId,
            costCents: 30000,
          },
        ],
      },
      risks: [],
      tasks: [],
    },
  };
}

afterEach(async () => {
  if (createdTripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: {
        id: { in: createdTripIds.splice(0) },
      },
    });
  }
});

describe("B-003 database workflow", () => {
  it("creates an organizer session and returns a safe invite preview", async () => {
    const created = await createTripFixture();
    const preview = await getInvitePreview(
      created.tripId,
      created.shareToken,
    );

    expect(preview).toMatchObject({
      tripId: created.tripId,
      title: "B-003集成测试旅行",
      organizerName: "组织者",
      isDemo: false,
    });
    expect(preview).not.toHaveProperty("members");
    expect(preview).not.toHaveProperty("budget");
  });

  it("joins a trip once and restores the member from the session cookie", async () => {
    const created = await createTripFixture();
    const joined = await createMemberSession({
      tripId: created.tripId,
      shareToken: created.shareToken,
      name: "成员甲",
    });
    const request = requestWithToken(
      `http://localhost/api/session?tripId=${created.tripId}`,
      joined.token,
    );

    const member = await getCurrentMember(request, created.tripId);
    expect(member.name).toBe("成员甲");
    expect(member.role).toBe("member");

    const count = await prisma.member.count({
      where: {
        tripId: created.tripId,
        name: "成员甲",
      },
    });
    expect(count).toBe(1);
  });

  it("rejects an invalid or cross-trip session", async () => {
    const first = await createTripFixture();
    const second = await createTripFixture();
    const request = requestWithToken(
      `http://localhost/api/trips/${second.tripId}/workspace`,
      first.sessionToken,
    );

    await expect(
      getActiveMemberContext(request, second.tripId),
    ).rejects.toMatchObject({
      code: "SESSION_INVALID",
      status: 401,
    });
  });

  it("publishes immutable plan versions and detects stale base versions", async () => {
    const created = await createTripFixture();
    const fixture = buildPlanFixture({
      tripId: created.tripId,
      organizerId: created.memberId,
      planId: "plan-b003-test",
    });

    await prisma.plan.create({
      data: {
        id: fixture.summary.id,
        tripId: created.tripId,
        type: fixture.summary.type,
        title: fixture.summary.title,
        payloadJson: JSON.stringify(fixture.summary),
        finalPayloadJson: JSON.stringify(fixture.finalPlan),
      },
    });

    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}`,
      created.sessionToken,
    );
    const plans = await getDatabasePlans({
      request,
      tripId: created.tripId,
    });
    expect(plans.plans).toHaveLength(1);

    const published = await publishDatabasePlan({
      request,
      tripId: created.tripId,
      planId: fixture.planId,
      selectedByMemberId: created.memberId,
      baseVersion: 0,
    });
    expect(published.newVersion).toBe(1);

    const finalPlan = await getDatabaseFinalPlan({
      request,
      tripId: created.tripId,
    });
    expect(finalPlan.planId).toBe(fixture.planId);
    expect(finalPlan.version).toBe(1);

    await expect(
      publishDatabasePlan({
        request,
        tripId: created.tripId,
        planId: fixture.planId,
        selectedByMemberId: created.memberId,
        baseVersion: 0,
      }),
    ).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
      status: 409,
    });

    const versions = await prisma.planVersion.findMany({
      where: { tripId: created.tripId },
    });
    expect(versions).toHaveLength(1);
    expect(versions[0].status).toBe("published");
  });

  it("exposes shared state without member budget amounts", async () => {
    const created = await createTripFixture();
    const request = requestWithToken(
      `http://localhost/api/trips/${created.tripId}/workspace`,
      created.sessionToken,
    );
    const workspace = await getDatabaseWorkspace(request, created.tripId);

    expect(workspace.sharedState).toMatchObject({
      currentPlanId: null,
      currentVersion: 0,
      pendingConflictMemberIds: [],
      unresolvedBlockingConflictIds: [],
    });
    expect(
      workspace.members.every(
        (member) => !Object.hasOwn(member, "maxBudgetCents"),
      ),
    ).toBe(true);
  });
});
