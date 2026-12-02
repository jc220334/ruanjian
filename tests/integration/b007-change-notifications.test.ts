import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createMemberSession } from "@/lib/db-services/member-service";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import {
  confirmChange,
  createChange,
  listNotifications,
  markNotificationRead,
  publishChange,
} from "@/lib/services/change-service";
import type { FinalTripPlan } from "@/types/trip";

const tripIds: string[] = [];

function requestWithToken(path: string, token: string, body?: unknown) {
  return new Request(`http://localhost${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createPublishedTrip(totalMembers = 2) {
  const created = await createTripInDatabase({
    title: "B007变更测试",
    origin: "北京",
    destinationPreference: "古镇",
    expectedMemberCount: totalMembers,
    startAt: "2026-12-12T09:00:00+08:00",
    endAt: "2026-12-13T20:00:00+08:00",
    organizer: {
      name: "发起人",
      maxBudgetCents: 50000,
    },
    sharedPreferences: [],
    initialConstraints: [],
    mustTravelTogether: true,
  });
  tripIds.push(created.tripId);
  const joined = await createMemberSession({
    tripId: created.tripId,
    shareToken: created.shareToken,
    name: "成员甲",
  });
  const members = [created.memberId, joined.member.memberId];
  const third =
    totalMembers >= 3
      ? await createMemberSession({
          tripId: created.tripId,
          shareToken: created.shareToken,
          name: "未受影响成员",
        })
      : null;

  const finalPlan: FinalTripPlan = {
    tripId: created.tripId,
    planId: "plan-b007",
    title: "测试周末行程",
    status: "confirmed",
    version: 1,
    isDemo: false,
    sharedSegments: [
      {
        id: "segment-sunday",
        startAt: "2026-12-13T09:00:00+08:00",
        endAt: "2026-12-13T12:00:00+08:00",
        title: "户外活动",
        location: "河边",
        participantIds: members,
        status: "confirmed",
      },
    ],
    branches: [],
    costItems: [
      {
        id: "cost-shared",
        title: "共同费用",
        amountCents: 30000,
        scope: "shared",
        participantIds: members,
        source: "mock",
      },
    ],
    totals: {
      teamTotalCents: 30000,
      memberTotals: members.map((memberId) => ({
        memberId,
        costCents: 15000,
      })),
    },
    risks: [],
    tasks: [],
  };

  await prisma.plan.create({
    data: {
      id: finalPlan.planId,
      tripId: created.tripId,
      type: "safe",
      title: finalPlan.title,
      payloadJson: JSON.stringify({
        id: finalPlan.planId,
        type: "safe",
        title: finalPlan.title,
        destination: "古镇",
        summary: "测试",
        estimatedTotalCostCents: 30000,
        estimatedPerPersonRangeCents: { min: 15000, max: 15000 },
        memberCosts: [],
        durationText: "2小时",
        hardConstraintStatus: "passed",
        blockingConflictIds: [],
        dataConfidence: "mock",
        highlights: [],
        tradeoffs: [],
        risks: [],
        unknowns: [],
      }),
      finalPayloadJson: JSON.stringify(finalPlan),
    },
  });
  await prisma.planVersion.create({
    data: {
      tripId: created.tripId,
      planId: finalPlan.planId,
      version: 1,
      status: "published",
      snapshotJson: JSON.stringify(finalPlan),
      publishedByMemberId: created.memberId,
      publishedAt: new Date(),
    },
  });
  await prisma.trip.update({
    where: { id: created.tripId },
    data: {
      status: "confirmed",
      currentPlanId: finalPlan.planId,
      currentVersion: 1,
      publishedByMemberId: created.memberId,
      publishedAt: new Date(),
    },
  });

  return {
    ...created,
    joined,
    third,
    members,
    allMembers: [
      ...members,
      ...(third ? [third.member.memberId] : []),
    ],
    finalPlan,
  };
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "db");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  if (tripIds.length > 0) {
    await prisma.trip.deleteMany({
      where: { id: { in: tripIds.splice(0) } },
    });
  }
});

describe("B-007 travel change and notifications", () => {
  it("requires affected confirmations and publishes a new version with targeted notices", async () => {
    const trip = await createPublishedTrip();
    const organizerRequest = requestWithToken(
      `/api/trips/${trip.tripId}/changes`,
      trip.sessionToken,
    );
    const change = await createChange(organizerRequest, trip.tripId, {
      type: "weather_rain",
      urgency: "within_2h",
      title: "户外活动遇到降雨",
      description: "原户外活动需要调整",
      occurredAt: "2026-12-13T08:30:00+08:00",
      impactedSegmentIds: ["segment-sunday"],
      impactedMemberIds: trip.members,
    });

    expect(change.status).toBe("pending");
    expect(change.proposal.options).toHaveLength(2);

    await expect(
      publishChange({
        request: organizerRequest,
        tripId: trip.tripId,
        changeId: change.id,
        input: {
          optionId: change.proposal.options[0].id,
          baseVersion: 1,
          userConfirmed: true,
        },
      }),
    ).rejects.toMatchObject({ code: "CHANGE_NOT_CONFIRMED", status: 409 });

    await confirmChange(
      organizerRequest,
      trip.tripId,
      change.id,
      { decision: "accept" },
    );
    const memberRequest = requestWithToken(
      `/api/trips/${trip.tripId}/changes/${change.id}/confirm`,
      trip.joined.token,
    );
    const confirmed = await confirmChange(
      memberRequest,
      trip.tripId,
      change.id,
      { decision: "accept", comment: "同意室内备选" },
    );
    expect(confirmed.status).toBe("confirmed");
    await prisma.trip.update({
      where: { id: trip.tripId },
      data: { status: "traveling" },
    });

    const published = await publishChange({
      request: organizerRequest,
      tripId: trip.tripId,
      changeId: change.id,
      input: {
        optionId: change.proposal.options[0].id,
        baseVersion: 1,
        userConfirmed: true,
      },
    });
    expect(published.newVersion).toBe(2);
    expect(published.change.status).toBe("published");
    expect(published.plan.version).toBe(2);
    expect(published.plan.status).toBe("traveling");

    const organizerNotifications = await listNotifications(
      organizerRequest,
      trip.tripId,
    );
    const memberNotifications = await listNotifications(
      memberRequest,
      trip.tripId,
    );
    expect(organizerNotifications).toHaveLength(2);
    expect(memberNotifications).toHaveLength(2);
    expect(
      organizerNotifications.every(
        (notice) => notice.memberId === trip.memberId,
      ),
    ).toBe(true);

    const read = await markNotificationRead(
      organizerRequest,
      trip.tripId,
      organizerNotifications[0].id,
    );
    expect(read.readAt).not.toBeNull();

    await expect(
      publishChange({
        request: organizerRequest,
        tripId: trip.tripId,
        changeId: change.id,
        input: {
          optionId: change.proposal.options[0].id,
          baseVersion: 2,
          userConfirmed: true,
        },
      }),
    ).rejects.toMatchObject({
      code: "CHANGE_ALREADY_PUBLISHED",
      status: 409,
    });

    await expect(
      confirmChange(organizerRequest, trip.tripId, change.id, {
        decision: "decline",
      }),
    ).rejects.toMatchObject({
      code: "CHANGE_ALREADY_PUBLISHED",
      status: 409,
    });
  });

  it("keeps unaffected third members out of confirmation and notifications", async () => {
    const trip = await createPublishedTrip(3);
    expect(trip.third).not.toBeNull();
    const organizerRequest = requestWithToken(
      `/api/trips/${trip.tripId}/changes`,
      trip.sessionToken,
    );

    await expect(
      createChange(organizerRequest, trip.tripId, {
        type: "weather_rain",
        urgency: "within_2h",
        title: "影响范围错误",
        description: "遗漏受影响成员",
        occurredAt: "2026-12-13T08:30:00+08:00",
        impactedSegmentIds: ["segment-sunday"],
        impactedMemberIds: [trip.memberId],
      }),
    ).rejects.toMatchObject({
      code: "INVALID_IMPACT_SCOPE",
      status: 400,
    });

    await expect(
      createChange(organizerRequest, trip.tripId, {
        type: "weather_rain",
        urgency: "within_2h",
        title: "未知成员",
        description: "不属于当前旅行",
        occurredAt: "2026-12-13T08:30:00+08:00",
        impactedSegmentIds: ["segment-sunday"],
        impactedMemberIds: [...trip.members, "unknown-member"],
      }),
    ).rejects.toMatchObject({
      code: "INVALID_IMPACT_SCOPE",
      status: 400,
    });

    await expect(
      createChange(organizerRequest, trip.tripId, {
        type: "weather_rain",
        urgency: "within_2h",
        title: "未知行程段",
        description: "行程段不存在",
        occurredAt: "2026-12-13T08:30:00+08:00",
        impactedSegmentIds: ["missing-segment"],
        impactedMemberIds: trip.members,
      }),
    ).rejects.toMatchObject({
      code: "INVALID_IMPACT_SCOPE",
      status: 400,
    });

    const change = await createChange(organizerRequest, trip.tripId, {
      type: "weather_rain",
      urgency: "within_2h",
      title: "仅两名成员受影响",
      description: "第三名成员不参与该行程段",
      occurredAt: "2026-12-13T08:30:00+08:00",
      impactedSegmentIds: ["segment-sunday", "segment-sunday"],
      impactedMemberIds: [
        trip.memberId,
        trip.joined.member.memberId,
        trip.memberId,
      ],
    });
    expect(change.event.impactedMemberIds).toEqual(trip.members);
    expect(change.event.impactedSegmentIds).toEqual(["segment-sunday"]);

    const thirdRequest = requestWithToken(
      `/api/trips/${trip.tripId}/changes/${change.id}/confirm`,
      trip.third!.token,
    );
    await expect(
      confirmChange(thirdRequest, trip.tripId, change.id, {
        decision: "accept",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    const thirdNotifications = await listNotifications(
      thirdRequest,
      trip.tripId,
    );
    expect(thirdNotifications).toHaveLength(0);
  });

  it("rejects an ordinary member as change publisher", async () => {
    const trip = await createPublishedTrip();
    const organizerRequest = requestWithToken(
      `/api/trips/${trip.tripId}/changes`,
      trip.sessionToken,
    );
    const change = await createChange(organizerRequest, trip.tripId, {
      type: "attraction_closed",
      urgency: "within_2h",
      title: "景点临时关闭",
      description: "需要改到备选地点",
      occurredAt: "2026-12-13T08:30:00+08:00",
      impactedSegmentIds: ["segment-sunday"],
      impactedMemberIds: trip.members,
    });
    await confirmChange(organizerRequest, trip.tripId, change.id, {
      decision: "accept",
    });
    await confirmChange(
      requestWithToken(
        `/api/trips/${trip.tripId}/changes/${change.id}/confirm`,
        trip.joined.token,
      ),
      trip.tripId,
      change.id,
      { decision: "accept" },
    );

    await expect(
      publishChange({
        request: requestWithToken(
          `/api/trips/${trip.tripId}/changes/${change.id}/publish`,
          trip.joined.token,
        ),
        tripId: trip.tripId,
        changeId: change.id,
        input: {
          optionId: change.proposal.options[0].id,
          baseVersion: 1,
          userConfirmed: true,
        },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
});
