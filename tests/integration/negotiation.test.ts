import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { createTripInDatabase } from "@/lib/db-services/trip-service";
import {
  createMemberSession,
  removeOrLeaveDatabaseMember,
} from "@/lib/db-services/member-service";
import {
  getNegotiation,
  savePrivateProfile,
} from "@/lib/db-services/negotiation-service";
import { MEMBER_SESSION_COOKIE } from "@/lib/auth/session";
import {
  fairnessScores,
  profileSchema,
  proposeGroups,
  rankPlans,
  suggestNeeds,
} from "@/lib/negotiation";
const trips: string[] = [];
const req = (token: string) =>
  new Request("http://localhost", {
    headers: {
      cookie: `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    },
  });
afterEach(async () => {
  vi.unstubAllEnvs();
  await prisma.trip.deleteMany({ where: { id: { in: trips.splice(0) } } });
});
describe("private negotiation", () => {
  it("keeps raw needs private and requires consent for group and score disclosure", async () => {
    vi.stubEnv("TRIP_DATA_MODE", "db");
    const t = await createTripInDatabase({
      title: "协商测试",
      origin: "北京",
      expectedMemberCount: 3,
      startAt: "2026-12-25T09:00:00+08:00",
      endAt: "2026-12-26T20:00:00+08:00",
      organizer: { name: "甲", maxBudgetCents: 50000 },
      sharedPreferences: [],
      initialConstraints: [],
      mustTravelTogether: false,
    });
    trips.push(t.tripId);
    const b = await createMemberSession({
      tripId: t.tripId,
      shareToken: t.shareToken,
      name: "乙",
    });
    const c = await createMemberSession({
      tripId: t.tripId,
      shareToken: t.shareToken,
      name: "丙",
    });
    const profile = profileSchema.parse({
      text: "工资还没发，酒店有点贵",
      budgetCents: 20000,
      activities: ["museum"],
      shareGroups: false,
    });
    await savePrivateProfile(req(b.token), t.tripId, profile);
    const other = await getNegotiation(req(t.sessionToken), t.tripId);
    expect(JSON.stringify(other)).not.toContain("工资还没发");
    expect(other.groups).toEqual([]);
    expect(other.aggregateReady).toBe(false);
    expect((await getNegotiation(req(b.token), t.tripId)).own.budgetCents).toBe(
      20000,
    );
    await prisma.member.update({
      where: { id: b.member.memberId },
      data: { maxBudget: 18000 },
    });
    expect((await getNegotiation(req(b.token), t.tripId)).own.budgetCents).toBe(
      18000,
    );
    await expect(
      getNegotiation(req("invalid"), t.tripId),
    ).rejects.toMatchObject({ status: 401 });
    for (const token of [t.sessionToken, b.token, c.token])
      await savePrivateProfile(
        req(token),
        t.tripId,
        profileSchema.parse({
          activities: ["museum"],
          shareGroups: true,
          allowSolo: true,
          shareAggregate: true,
        }),
      );
    expect(
      (await getNegotiation(req(t.sessionToken), t.tripId)).groups[0]
        .memberNames,
    ).toHaveLength(3);
    await removeOrLeaveDatabaseMember({
      request: req(c.token),
      tripId: t.tripId,
      targetMemberId: c.member.memberId,
    });
    const remaining = await getNegotiation(req(t.sessionToken), t.tripId);
    expect(remaining.groups[0].memberIds).toHaveLength(2);
    expect(remaining.groups[0].memberIds).not.toContain(c.member.memberId);
    expect(remaining.aggregateReady).toBe(false);
  });
  it("ranks the supplied example differently by objective and preserves solo consent", () => {
    const values = [
      [100, 85, 90],
      [100, 85, 90],
      [100, 85, 85],
      [100, 85, 90],
      [30, 85, 80],
    ];
    const scores = fairnessScores(
      values.map((v) => ({
        weight: 1,
        ratings: { a: v[0], b: v[1], c: v[2] },
      })),
      ["a", "b", "c"],
    );
    expect(scores.map((s) => s.average)).toEqual([86, 85, 87]);
    expect(rankPlans(scores, "overall")[0].id).toBe("c");
    expect(rankPlans(scores, "fair")[0].id).toBe("b");
    expect(suggestNeeds("酒店有点贵。都行")).toHaveLength(2);
    expect(
      proposeGroups([
        {
          memberId: "x",
          profile: profileSchema.parse({ activities: ["photo"] }),
        },
      ]).requiresConfirmation,
    ).toBe(true);
  });
});
