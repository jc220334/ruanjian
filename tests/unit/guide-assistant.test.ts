import { describe, expect, it } from "vitest";
import {
  buildGuideSnapshot,
  parseAssistantRoute,
} from "@/lib/assistant/guide-engine";
import type {
  AppNotification,
  MemberSession,
  PlanList,
  SharedState,
  TripWorkspace,
} from "@/types/trip";

function makeWorkspace(overrides?: {
  status?: TripWorkspace["trip"]["status"];
  expectedMemberCount?: number;
  memberCount?: number;
  withLodging?: boolean;
  withBlockingConflict?: boolean;
  withPendingSignalFor?: string;
  withSharedState?: boolean;
  currentVersion?: number;
}): TripWorkspace & { sharedState?: SharedState } {
  const memberCount = overrides?.memberCount ?? 3;
  const members = Array.from({ length: memberCount }, (_, idx) => ({
    id: `m-${idx + 1}`,
    name: idx === 0 ? "小张" : `同伴${idx + 1}`,
    role: idx === 0 ? ("organizer" as const) : ("member" as const),
    budgetStatus: idx === 0 ? ("within" as const) : ("not_shared" as const),
  }));

  const conflicts = overrides?.withBlockingConflict
    ? [
        {
          id: "c-1",
          title: "返程时间冲突",
          description: "有人需要提前回程",
          severity: "blocking" as const,
          memberIds: ["m-1", "m-2"],
          confirmedByMemberIds: [],
          declinedByMemberIds: [],
          resolutionStatus: "unresolved" as const,
        },
      ]
    : [];

  const signals = overrides?.withPendingSignalFor
    ? [
        {
          id: "s-1",
          tripId: "trip-1",
          memberId: overrides.withPendingSignalFor,
          kind: "availability" as const,
          content: "周日晚 8 点前必须回来",
          hardness: "hard" as const,
          status: "pending" as const,
          confidence: 0.9,
          source: { type: "chat" as const, label: "群聊记录" },
          evidence: [],
          createdAt: "2026-12-20T09:00:00+08:00",
          updatedAt: "2026-12-20T09:00:00+08:00",
        },
      ]
    : [];

  const base: TripWorkspace & { sharedState?: SharedState } = {
    trip: {
      id: "trip-1",
      title: "青岛周末海风行",
      origin: "北京",
      destinationPreference: "青岛",
      expectedMemberCount: overrides?.expectedMemberCount ?? 3,
      startAt: "2026-12-26T09:00:00+08:00",
      endAt: "2026-12-27T20:00:00+08:00",
      status: overrides?.status ?? "collecting",
      isDemo: false,
    },
    members,
    signals,
    consensus: {
      agreed: [],
      conflicts,
      unknowns: [],
    },
    lodging: overrides?.withLodging
      ? {
          name: "五四广场亚朵酒店",
          address: "青岛市市南区",
          latitude: 36.06,
          longitude: 120.38,
          updatedByMemberId: "m-1",
          updatedAt: "2026-12-20T10:00:00+08:00",
        }
      : null,
    nextPage: "/trips/trip-1/collaborate",
  };

  if (overrides?.withSharedState !== false) {
    base.sharedState = {
      currentPlanId: (overrides?.currentVersion ?? 0) > 0 ? "p-1" : null,
      currentVersion: overrides?.currentVersion ?? 0,
      publishedByMemberId: (overrides?.currentVersion ?? 0) > 0 ? "m-1" : null,
      publishedAt:
        (overrides?.currentVersion ?? 0) > 0
          ? "2026-12-21T10:00:00+08:00"
          : null,
      lastUpdatedAt: "2026-12-21T10:00:00+08:00",
      pendingConflictMemberIds: overrides?.withBlockingConflict
        ? ["m-1", "m-2"]
        : [],
      unresolvedBlockingConflictIds: overrides?.withBlockingConflict
        ? ["c-1"]
        : [],
    };
  }

  return base;
}

function makePlans(myVotedPlanId?: string): PlanList {
  return {
    tripId: "trip-1",
    isDemo: false,
    nextPageAfterSelection: "/trips/trip-1/plan",
    plans: [
      {
        id: "p-1",
        type: "safe",
        title: "轻松看海平衡线",
        destination: "青岛",
        summary: "节奏适中",
        estimatedTotalCostCents: 180000,
        estimatedPerPersonRangeCents: { min: 55000, max: 65000 },
        memberCosts: [],
        durationText: "2天1晚",
        hardConstraintStatus: "passed",
        blockingConflictIds: [],
        dataConfidence: "estimated",
        highlights: [],
        tradeoffs: [],
        risks: [],
        unknowns: [],
      },
    ],
    votesByPlanId: {
      "p-1": {
        planId: "p-1",
        counts: {
          love: 0,
          acceptable: myVotedPlanId === "p-1" ? 1 : 0,
          reluctant: 0,
          reject: 0,
        },
        votes: myVotedPlanId
          ? [
              {
                memberId: "m-2",
                stance: "acceptable",
                comment: null,
                updatedAt: "2026-12-21T09:00:00+08:00",
              },
            ]
          : [],
        myVote: myVotedPlanId
          ? {
              memberId: "m-2",
              stance: "acceptable",
              comment: null,
              updatedAt: "2026-12-21T09:00:00+08:00",
            }
          : null,
      },
    },
  };
}

const organizerSession: MemberSession = {
  memberId: "m-1",
  name: "小张",
  role: "organizer",
  budgetStatus: "within",
};

const memberSession: MemberSession = {
  memberId: "m-2",
  name: "同伴2",
  role: "member",
  budgetStatus: "not_shared",
};

const unreadNotice: AppNotification = {
  id: "n-1",
  tripId: "trip-1",
  memberId: "m-2",
  changeId: "chg-1",
  kind: "change_proposed",
  title: "下雨改室内",
  message: "请确认是否接受替代行程",
  readAt: null,
  createdAt: "2026-12-22T09:00:00+08:00",
};

describe("parseAssistantRoute", () => {
  it("parses all key routes including encoded IDs", () => {
    expect(parseAssistantRoute("/")).toEqual({ pageType: "home", tripId: null });
    expect(parseAssistantRoute("/trips/new")).toEqual({
      pageType: "new",
      tripId: null,
    });
    expect(parseAssistantRoute("/trips/demo-five-person/collaborate")).toEqual({
      pageType: "collaborate",
      tripId: "demo-five-person",
    });
    expect(parseAssistantRoute("/trips/trip%201/negotiation")).toEqual({
      pageType: "negotiation",
      tripId: "trip 1",
    });
    expect(parseAssistantRoute("/trips/t1/join?invite=abc")).toEqual({
      pageType: "join",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trips/t1/materials")).toEqual({
      pageType: "materials",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trips/t1/map")).toEqual({
      pageType: "map",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trips/t1/plans")).toEqual({
      pageType: "plans",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trips/t1/plan")).toEqual({
      pageType: "plan",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trips/t1/live")).toEqual({
      pageType: "live",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trips/t1/transport")).toEqual({
      pageType: "transport",
      tripId: "t1",
    });
    expect(parseAssistantRoute("/trip/qingdao-01")).toEqual({
      pageType: "canvas",
      tripId: "qingdao-01",
    });
    expect(parseAssistantRoute("/share/qingdao-01")).toEqual({
      pageType: "share",
      tripId: "qingdao-01",
    });
    expect(parseAssistantRoute("/unknown/path")).toEqual({
      pageType: "other",
      tripId: null,
    });
  });
});

describe("buildGuideSnapshot", () => {
  it("hides completely on share pages", () => {
    const snap = buildGuideSnapshot({
      pageType: "share",
      tripId: "t-1",
      authenticated: false,
      member: null,
      workspace: null,
      plans: null,
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(snap.visible).toBe(false);
  });

  it("prompts unauthenticated visitors to join", () => {
    const snap = buildGuideSnapshot({
      pageType: "join",
      tripId: "t-1",
      authenticated: false,
      member: null,
      workspace: null,
      plans: null,
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(snap.visible).toBe(true);
    expect(snap.role).toBe("guest");
    expect(snap.mood).toBe("todo");
    expect(snap.primaryTask?.id).toBe("guest-join");
    expect(snap.bubbleText).toContain("加入");
  });

  it("guides organizer through conflict -> generate -> publish -> live -> celebrate", () => {
    const conflictSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "trip-1",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({ memberCount: 2, withBlockingConflict: true }),
      plans: null,
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(conflictSnap.primaryTask?.id).toBe("org-conflicts");
    expect(conflictSnap.mood).toBe("todo");
    expect(conflictSnap.bubbleText).toBeTruthy();

    const generateSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "trip-1",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({ memberCount: 3 }),
      plans: null,
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(generateSnap.primaryTask?.id).toBe("org-generate-plans");

    const publishSnap = buildGuideSnapshot({
      pageType: "plans",
      tripId: "trip-1",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({ memberCount: 3, withLodging: true }),
      plans: makePlans("p-1"),
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(publishSnap.primaryTask?.id).toBe("org-publish-plan");
    expect(publishSnap.primaryTask?.detail).toContain("1/3");

    const liveSnap = buildGuideSnapshot({
      pageType: "plan",
      tripId: "trip-1",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({ currentVersion: 1, status: "confirmed" }),
      plans: makePlans("p-1"),
      negotiation: null,
      notifications: [unreadNotice],
      muted: false,
    });
    expect(liveSnap.primaryTask?.id).toBe("org-live-updates");
    expect(liveSnap.mood).toBe("todo");

    const doneSnap = buildGuideSnapshot({
      pageType: "plan",
      tripId: "trip-1",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({ currentVersion: 1, status: "confirmed" }),
      plans: makePlans("p-1"),
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(doneSnap.allDoneForRole).toBe(true);
    expect(doneSnap.mood).toBe("celebrate");
    expect(doneSnap.bubbleText).toBeNull();
  });

  it("guides participant through preferences -> confirm -> vote -> celebrate", () => {
    const prefSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "trip-1",
      authenticated: true,
      member: memberSession,
      workspace: makeWorkspace({ memberCount: 3 }),
      plans: null,
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(prefSnap.primaryTask?.id).toBe("mem-preferences");
    expect(prefSnap.mood).toBe("todo");

    const confirmSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "trip-1",
      authenticated: true,
      member: { ...memberSession, budgetStatus: "within" },
      workspace: makeWorkspace({
        memberCount: 3,
        withPendingSignalFor: "m-2",
      }),
      plans: makePlans("p-1"),
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(confirmSnap.primaryTask?.id).toBe("mem-confirm");

    const voteSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "trip-1",
      authenticated: true,
      member: { ...memberSession, budgetStatus: "within" },
      workspace: makeWorkspace({ memberCount: 3 }),
      plans: makePlans(),
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(voteSnap.primaryTask?.id).toBe("mem-vote");

    const celebrateSnap = buildGuideSnapshot({
      pageType: "plans",
      tripId: "trip-1",
      authenticated: true,
      member: { ...memberSession, budgetStatus: "within" },
      workspace: makeWorkspace({ memberCount: 3 }),
      plans: makePlans("p-1"),
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(celebrateSnap.allDoneForRole).toBe(true);
    expect(celebrateSnap.mood).toBe("celebrate");
    expect(celebrateSnap.celebrationBanner).toContain("安心等出发");
    expect(celebrateSnap.bubbleText).toBeNull();
  });

  it("handles negotiation snapshots without removed scoring fields", () => {
    const snap = buildGuideSnapshot({
      pageType: "negotiation",
      tripId: "trip-1",
      authenticated: true,
      member: memberSession,
      workspace: makeWorkspace({ status: "planning" }),
      plans: makePlans(),
      negotiation: {
        own: {
          text: "想参加美食探店",
          budgetCents: 20000,
          activities: ["美食探店"],
          availableUntil: null,
        },
        affected: [],
        version: 0,
      },
      notifications: [],
      muted: false,
    });
    expect(snap.visible).toBe(true);
    expect(snap.tasks.find((task) => task.id === "mem-vote")?.detail).not.toContain(
      "打分",
    );
  });

  it("handles demo workspaces without sharedState and muted sleep state", () => {
    const demoSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "demo-five-person",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({
        withSharedState: false,
        withBlockingConflict: true,
      }),
      plans: null,
      negotiation: null,
      notifications: [],
      muted: false,
    });
    expect(demoSnap.primaryTask?.id).toBe("org-conflicts");

    const mutedSnap = buildGuideSnapshot({
      pageType: "collaborate",
      tripId: "trip-1",
      authenticated: true,
      member: organizerSession,
      workspace: makeWorkspace({ withBlockingConflict: true }),
      plans: null,
      negotiation: null,
      notifications: [],
      muted: true,
    });
    expect(mutedSnap.mood).toBe("sleep");
    expect(mutedSnap.bubbleText).toBeNull();
    expect(mutedSnap.bubbleKey).toBeNull();
  });
});
