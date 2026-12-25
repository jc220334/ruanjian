import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as generate } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import { POST as finalize } from "@/app/api/trips/[tripId]/plans/[planId]/finalize/route";
import { POST as publish } from "@/app/api/trips/[tripId]/plans/[planId]/select/route";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import { createMemberSession } from "@/lib/db-services/member-service";
import {
  createChange,
  confirmChange,
  publishChange,
  listNotifications,
} from "@/lib/services/change-service";
import { savePrivateProfile } from "@/lib/db-services/negotiation-service";
import { profileSchema } from "@/lib/negotiation";

const trips: string[] = [];
const req = (token: string, body: unknown = {}) =>
  new Request("http://localhost/api/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify(body),
  });
async function fixture() {
  vi.stubEnv("TRIP_DATA_MODE", "db");
  vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
  const trip = await createTripInDatabase({
    title: "C2最终行程验收",
    origin: "北京",
    destinationPreference: "青岛",
    expectedMemberCount: 2,
    startAt: "2026-12-19T09:00:00+08:00",
    endAt: "2026-12-20T20:00:00+08:00",
    organizer: { name: "发起人", maxBudgetCents: 200000 },
    sharedPreferences: ["海边"],
    initialConstraints: [],
    mustTravelTogether: false,
  });
  trips.push(trip.tripId);
  const member = await createMemberSession({
    tripId: trip.tripId,
    shareToken: trip.shareToken,
    name: "成员",
  });
  expect(
    (
      await generate(req(trip.sessionToken), {
        params: Promise.resolve({ tripId: trip.tripId }),
      })
    ).status,
  ).toBe(200);
  const plan = await prisma.plan.findFirstOrThrow({
    where: { tripId: trip.tripId, type: "budget" },
  });
  const context = {
    params: Promise.resolve({ tripId: trip.tripId, planId: plan.id }),
  };
  const preview = (body: object = {}, token = trip.sessionToken) =>
    finalize(req(token, { baseVersion: 0, ...body }), context);
  const select = (id: string, body: object = {}) =>
    publish(
      req(trip.sessionToken, {
        selectedByMemberId: trip.memberId,
        userConfirmed: true,
        baseVersion: 0,
        finalizationId: id,
        ...body,
      }),
      context,
    );
  return { trip, member, plan, preview, select, context };
}
afterEach(async () => {
  vi.unstubAllEnvs();
  await prisma.trip.deleteMany({ where: { id: { in: trips.splice(0) } } });
});
describe("C2 finalization and explicit publication", () => {
  it("rechecks group consent before reusing a prepared itinerary", async () => {
    const f = await fixture();
    const profile = profileSchema.parse({
      activities: ["museum"],
      shareGroups: true,
    });
    for (const token of [f.trip.sessionToken, f.member.token])
      await savePrivateProfile(req(token), f.trip.tripId, profile);
    const participantIds = [f.trip.memberId, f.member.member.memberId];
    const draft = {
      branches: [
        {
          id: "group-museum",
          kind: "activity",
          title: "博物馆参观",
          detail: "分组活动",
          participantIds,
          startAt: "2026-12-19T09:00:00+08:00",
          endAt: "2026-12-19T10:30:00+08:00",
          status: "planned",
        },
      ],
      sharedSegments: [
        {
          id: "group-meeting",
          title: "各组集合",
          location: "博物馆门口",
          participantIds,
          startAt: "2026-12-19T10:30:00+08:00",
          endAt: "2026-12-19T11:00:00+08:00",
          status: "planned",
        },
      ],
    };
    const preview = await f.preview(draft);
    expect(preview.status).toBe(200);
    expect((await preview.json()).data.finalPlan.branches[0].id).toBe(
      "group-museum",
    );
    await savePrivateProfile(req(f.member.token), f.trip.tripId, {
      ...profile,
      shareGroups: false,
    });
    const rejected = await f.preview(draft);
    expect(rejected.status).toBe(409);
    expect((await rejected.json()).error.code).toBe("VERSION_CONFLICT");
  });

  it("supports a consented early departure without rewriting other members' segments", async () => {
    const f = await fixture();
    const shared = {
      id: "early",
      title: "共同活动",
      location: "青岛",
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-19T12:00:00+08:00",
      participantIds: [f.trip.memberId, f.member.member.memberId],
      status: "planned",
    };
    const later = {
      ...shared,
      id: "later",
      startAt: "2026-12-19T14:00:00+08:00",
      endAt: "2026-12-19T16:00:00+08:00",
    };
    const { data } = await (
      await f.preview({ sharedSegments: [shared, later] })
    ).json();
    expect((await f.select(data.finalizationId)).status).toBe(200);
    await savePrivateProfile(
      req(f.member.token),
      f.trip.tripId,
      profileSchema.parse({ availableUntil: shared.endAt }),
    );
    const input = {
      type: "member_delay" as const,
      urgency: "hours_away" as const,
      title: "提前结束参与",
      description: "调整后续片段",
      occurredAt: shared.startAt,
      departingMemberId: f.member.member.memberId,
      impactedSegmentIds: [later.id],
    };
    await expect(
      createChange(req(f.trip.sessionToken), f.trip.tripId, input),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createChange(req(f.member.token), f.trip.tripId, {
        ...input,
        impactedSegmentIds: [shared.id],
      }),
    ).rejects.toMatchObject({ status: 400 });
    const change = await createChange(
      req(f.member.token),
      f.trip.tripId,
      input,
    );
    const option = change.proposal.options[0];
    await confirmChange(req(f.member.token), f.trip.tripId, change.id, {
      optionId: option.id,
      decision: "accept",
    });
    await confirmChange(req(f.trip.sessionToken), f.trip.tripId, change.id, {
      optionId: option.id,
      decision: "accept",
    });
    const result = await publishChange({
      request: req(f.trip.sessionToken),
      tripId: f.trip.tripId,
      changeId: change.id,
      input: { optionId: option.id, baseVersion: 1, userConfirmed: true },
    });
    expect(result.plan.sharedSegments[0]).toEqual(shared);
    expect(result.plan.sharedSegments[1].participantIds).toEqual([
      f.trip.memberId,
    ]);
  });
  it("does not replace settled plan costs when publishing another candidate estimate", async () => {
    const f = await fixture();
    const { data: first } = await (await f.preview()).json();
    expect((await f.select(first.finalizationId)).status).toBe(200);
    await prisma.costItem.updateMany({
      where: { tripId: f.trip.tripId },
      data: { status: "paid" },
    });
    const candidate = JSON.parse(f.plan.payloadJson);
    candidate.memberCosts = candidate.memberCosts.map(
      (c: { estimatedCostCents: number }) => ({
        ...c,
        estimatedCostCents: c.estimatedCostCents + 100,
      }),
    );
    await prisma.plan.update({
      where: { id: f.plan.id },
      data: { payloadJson: JSON.stringify(candidate) },
    });
    const { data: second } = await (await f.preview({ baseVersion: 1 })).json();
    const response = await f.select(second.finalizationId, { baseVersion: 1 });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("PLAN_NOT_SELECTABLE");
    expect(
      await prisma.planVersion.count({ where: { tripId: f.trip.tripId } }),
    ).toBe(1);
    expect(
      (
        await prisma.costItem.findFirstOrThrow({
          where: { tripId: f.trip.tripId },
        })
      ).status,
    ).toBe("paid");
  });
  it("changes only the selected personal branch and notifies only its participant", async () => {
    const f = await fixture();
    const shared = {
      id: "shared",
      title: "共同参观",
      location: "青岛",
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-19T12:00:00+08:00",
      participantIds: [f.trip.memberId, f.member.member.memberId],
      status: "planned",
    };
    const branch = {
      id: "return",
      title: "成员独立返程",
      detail: "待核对车次",
      kind: "return_transport",
      startAt: shared.endAt,
      endAt: "2026-12-19T18:00:00+08:00",
      participantIds: [f.member.member.memberId],
      status: "planned",
    };
    const { data } = await (
      await f.preview({ sharedSegments: [shared], branches: [branch] })
    ).json();
    expect((await f.select(data.finalizationId)).status).toBe(200);
    const change = await createChange(req(f.trip.sessionToken), f.trip.tripId, {
      type: "transport_delay",
      urgency: "hours_away",
      title: "个人返程延误",
      description: "只影响成员返程",
      occurredAt: "2026-12-19T12:00:00+08:00",
      impactedSegmentIds: [],
      impactedBranchIds: [branch.id],
      impactedMemberIds: [f.member.member.memberId],
    });
    expect(change.event.impactedSegmentIds).toEqual([]);
    expect(change.event.impactedMemberIds).toEqual([f.member.member.memberId]);
    const option = change.proposal.options[1];
    await confirmChange(req(f.member.token), f.trip.tripId, change.id, {
      optionId: option.id,
      decision: "accept",
    });
    const result = await publishChange({
      request: req(f.trip.sessionToken),
      tripId: f.trip.tripId,
      changeId: change.id,
      input: { optionId: option.id, baseVersion: 1, userConfirmed: true },
    });
    expect(result.newVersion).toBe(2);
    expect(result.plan.sharedSegments).toEqual([shared]);
    expect(result.plan.branches[0].title).toContain("待重新核对");
    expect(
      await listNotifications(req(f.trip.sessionToken), f.trip.tripId),
    ).toHaveLength(0);
    expect(
      await listNotifications(req(f.member.token), f.trip.tripId),
    ).toHaveLength(2);
  });
  it("finalizes generated candidates without publishing, then publishes exact-cent snapshots", async () => {
    const f = await fixture();
    const response = await f.preview();
    const { data } = await response.json();
    expect(response.status).toBe(200);
    const candidate = JSON.parse(f.plan.payloadJson);
    expect(candidate.estimatedTotalCostCents).toBe(
      candidate.memberCosts.reduce(
        (sum: number, cost: { estimatedCostCents: number }) =>
          sum + cost.estimatedCostCents,
        0,
      ),
    );
    expect(data.autoPublished).toBe(false);
    expect(data.publishable).toBe(true);
    expect(data.finalPlan.sharedSegments.length).toBeGreaterThan(0);
    expect(data.finalPlan.tasks.length).toBeGreaterThan(0);
    expect(
      data.finalPlan.totals.memberTotals.reduce(
        (sum: number, m: { costCents: number }) => sum + m.costCents,
        0,
      ),
    ).toBe(data.finalPlan.totals.teamTotalCents);
    expect(JSON.stringify(data)).not.toContain("maxBudget");
    expect(
      await prisma.planVersion.count({ where: { tripId: f.trip.tripId } }),
    ).toBe(0);
    expect((await f.select(data.finalizationId)).status).toBe(200);
    const saved = await prisma.planVersion.findFirstOrThrow({
      where: { tripId: f.trip.tripId },
    });
    expect(saved.version).toBe(1);
    expect(JSON.parse(saved.snapshotJson).status).toBe("confirmed");
    expect(saved.snapshotJson).not.toContain("finalizedCandidatePayload");
    const costs = await prisma.costItem.findMany({
      where: { tripId: f.trip.tripId },
    });
    expect(costs.reduce((sum, c) => sum + c.amountCents, 0)).toBe(
      data.finalPlan.totals.teamTotalCents,
    );
    expect((await f.select(data.finalizationId)).status).toBe(409);
  });
  it("requires Cookie organizer identity and the exact preview reviewed by the organizer", async () => {
    const f = await fixture();
    expect((await f.preview({}, "")).status).toBe(401);
    expect((await f.preview({}, f.member.token)).status).toBe(403);
    expect((await f.preview({ baseVersion: 8 })).status).toBe(409);
    const { data: first } = await (await f.preview()).json();
    const { data: second } = await (await f.preview()).json();
    expect((await f.select(first.finalizationId)).status).toBe(409);
    expect(
      (await f.select(second.finalizationId, { userConfirmed: false })).status,
    ).toBe(400);
    expect((await f.select(second.finalizationId)).status).toBe(200);
  });
  it("saves personal return branches and rejects overlaps and foreign members", async () => {
    const f = await fixture();
    const shared = {
      id: "shared",
      title: "共同参观",
      location: "青岛",
      startAt: "2026-12-19T09:00:00+08:00",
      endAt: "2026-12-19T12:00:00+08:00",
      participantIds: [f.trip.memberId, f.member.member.memberId],
      status: "planned",
    };
    const branch = {
      id: "return",
      title: "成员独立返程",
      detail: "待核对车次",
      kind: "return_transport",
      startAt: shared.endAt,
      endAt: "2026-12-19T18:00:00+08:00",
      participantIds: [f.member.member.memberId],
      status: "planned",
    };
    const valid = await f.preview({
      sharedSegments: [shared],
      branches: [branch],
    });
    expect(valid.status).toBe(200);
    expect((await valid.json()).data.finalPlan.branches).toHaveLength(1);
    expect(
      (
        await f.preview({
          sharedSegments: [shared],
          branches: [{ ...branch, startAt: shared.startAt }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await f.preview({
          sharedSegments: [shared],
          branches: [{ ...branch, participantIds: ["foreign"] }],
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await f.preview({
          sharedSegments: [{ ...shared, startAt: "2026-12-18T09:00:00+08:00" }],
        })
      ).status,
    ).toBe(400);
  });
  it("blocks a preview after the workspace changed, even when the version stays zero", async () => {
    const f = await fixture();
    const { data } = await (await f.preview()).json();
    await prisma.trip.update({
      where: { id: f.trip.tripId },
      data: { updatedAt: new Date(Date.now() + 1000) },
    });
    const response = await f.select(data.finalizationId);
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("VERSION_CONFLICT");
    expect(
      await prisma.planVersion.count({ where: { tripId: f.trip.tripId } }),
    ).toBe(0);
  });
  it("keeps unverified AI estimates labeled estimated and enforces server-owned budgets", async () => {
    const f = await fixture();
    await prisma.plan.update({
      where: { id: f.plan.id },
      data: {
        payloadJson: JSON.stringify({
          ...JSON.parse(f.plan.payloadJson),
          dataConfidence: "live",
        }),
      },
    });
    await prisma.member.update({
      where: { id: f.trip.memberId },
      data: { maxBudget: 1 },
    });
    const { data } = await (
      await f.preview({ maxBudgetCents: 99999999 })
    ).json();
    expect(data.finalPlan.dataConfidence).toBe("estimated");
    expect(
      data.finalPlan.costItems.every(
        (i: { source: string }) => i.source === "estimated",
      ),
    ).toBe(true);
    expect(data.publishable).toBe(false);
    expect((await f.select(data.finalizationId)).status).toBe(409);
  });
});
