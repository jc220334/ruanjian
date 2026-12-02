import { describe, expect, it } from "vitest";

import {
  applyApprovedLiveChangeOption,
  buildBudgetVisibilityView,
  buildReusableShareLink,
  canConfirmAffectedConflictBranch,
  canEditMemberProfile,
  canManageShareLink,
  canManageTripSettings,
  canMutateMemberSignal,
  canSelectAndPublishPlan,
  classifyBudgetRiskStatus,
  computeCostLedger,
  createPublishedPlanStore,
  DEMO_FINAL_PLAN_CONTRACT,
  DEMO_FIVE_MEMBERS,
  DEMO_RAIN_CHANGE_EVENT,
  DEMO_RAIN_CHANGE_PROPOSAL,
  DEMO_THREE_PLANS,
  DEMO_WORKSPACE_DATA,
  getCurrentFinalPlan,
  getReadOnlyHistoricalVersion,
  lockCompletedTripVersions,
  publishRevisedPlanVersion,
  type ConflictItem,
} from "../../ai";

describe("Five Confirmed v1 Design Rules", () => {
  const organizer = DEMO_FIVE_MEMBERS[0]; // member-a 小张
  const memberB = DEMO_FIVE_MEMBERS[1]; // member-b 小王
  const memberC = DEMO_FIVE_MEMBERS[2]; // member-c 小李

  it("Rule 1: only organizer generates share link, link is reusable with no expiration", () => {
    expect(canManageShareLink(memberB).allowed).toBe(false);
    expect(() =>
      buildReusableShareLink({
        tripId: "demo-five-person",
        shareToken: "tok_demo_123",
        actorMember: memberB,
      }),
    ).toThrow();

    const link = buildReusableShareLink({
      tripId: "demo-five-person",
      shareToken: "tok_demo_123",
      actorMember: organizer,
    });
    expect(link.reusable).toBe(true);
    expect(link.expiresAt).toBeNull();
    expect(link.invitePath).toBe("/trips/demo-five-person?invite=tok_demo_123");
    expect(link.createdByMemberId).toBe(organizer.id);
  });

  it("Rule 2: regular members edit only themselves; organizer manages trip but cannot rewrite others' hard constraints", () => {
    expect(
      canManageTripSettings({ actorMember: organizer, tripStatus: "collecting" })
        .allowed,
    ).toBe(true);
    expect(
      canManageTripSettings({ actorMember: memberB, tripStatus: "collecting" })
        .allowed,
    ).toBe(false);

    // Regular member can edit own budget/prefs, not other members
    expect(
      canEditMemberProfile({
        actorMember: memberB,
        targetMemberId: memberB.id,
        editingHardConstraint: true,
      }).allowed,
    ).toBe(true);
    expect(
      canEditMemberProfile({
        actorMember: memberB,
        targetMemberId: memberC.id,
      }).allowed,
    ).toBe(false);

    // Organizer cannot rewrite another member's hard constraint profile or signal
    expect(
      canEditMemberProfile({
        actorMember: organizer,
        targetMemberId: memberB.id,
        editingHardConstraint: true,
      }).allowed,
    ).toBe(false);

    const wangHardSignal = DEMO_WORKSPACE_DATA.signals[0]; // member-b hard constraint
    const organizerRewriteHard = canMutateMemberSignal({
      actorMember: organizer,
      signal: wangHardSignal,
      patch: { action: "edit", content: "改成22点也可以", hardness: "soft" },
    });
    expect(organizerRewriteHard.allowed).toBe(false);

    const organizerRejectHard = canMutateMemberSignal({
      actorMember: organizer,
      signal: wangHardSignal,
      patch: { action: "reject", reason: "取消" },
    });
    expect(organizerRejectHard.allowed).toBe(false);

    // Original member can modify their own hard constraint
    const ownerEditHard = canMutateMemberSignal({
      actorMember: memberB,
      signal: wangHardSignal,
      patch: {
        action: "edit",
        content: "周日20:30前必须到家",
        hardness: "hard",
      },
    });
    expect(ownerEditHard.allowed).toBe(true);

    // Organizer cannot promote another member's soft preference into a hard constraint either
    const liSoftSignal = DEMO_WORKSPACE_DATA.signals[2];
    expect(
      canMutateMemberSignal({
        actorMember: organizer,
        signal: liSoftSignal,
        patch: { action: "edit", content: "必须住五星酒店", hardness: "hard" },
      }).allowed,
    ).toBe(false);

    // Conflict branch confirmation must come from affected member themselves
    const conflict = DEMO_WORKSPACE_DATA.consensus.conflicts[0];
    const forgedCheck = canConfirmAffectedConflictBranch({
      actorMember: organizer,
      conflict,
      targetMemberId: memberB.id,
    });
    expect(forgedCheck.allowed).toBe(false);
    if (!forgedCheck.allowed) {
      expect(forgedCheck.code).toBe("FORBIDDEN");
    }
    const unaffectedCheck = canConfirmAffectedConflictBranch({
      actorMember: organizer,
      conflict,
      targetMemberId: organizer.id,
    });
    expect(unaffectedCheck.allowed).toBe(false);
    if (!unaffectedCheck.allowed) {
      expect(unaffectedCheck.code).toBe("FORBIDDEN");
    }
    expect(
      canConfirmAffectedConflictBranch({
        actorMember: memberB,
        conflict,
        targetMemberId: memberB.id,
      }).allowed,
    ).toBe(true);
  });

  it("Rules 3 & 4: organizer publishes only after resolving blocking conflicts, new versions switch immediately, old remain read-only, completed trips lock", () => {
    const resolvedConflict: ConflictItem = {
      ...DEMO_WORKSPACE_DATA.consensus.conflicts[0],
      resolutionStatus: "resolved",
      confirmedByMemberIds: ["member-b", "member-c"],
    };
    const passableDraftPlan = {
      ...DEMO_THREE_PLANS[1],
      hardConstraintStatus: "passed" as const,
    };

    // Blocking conflict still unresolved -> blocked
    expect(() =>
      createPublishedPlanStore({
        tripId: "demo-five-person",
        actorMember: organizer,
        draftPlan: DEMO_THREE_PLANS[1],
        initialPlan: DEMO_FINAL_PLAN_CONTRACT,
        conflicts: DEMO_WORKSPACE_DATA.consensus.conflicts,
        userConfirmed: true,
        publishedAt: "2026-12-01T12:00:00+08:00",
      }),
    ).toThrow(/UNRESOLVED_HARD_CONSTRAINT/);

    // Publish v1 cleanly
    const storeV1 = createPublishedPlanStore({
      tripId: "demo-five-person",
      actorMember: organizer,
      draftPlan: passableDraftPlan,
      initialPlan: DEMO_FINAL_PLAN_CONTRACT,
      conflicts: [resolvedConflict],
      userConfirmed: true,
      publishedAt: "2026-12-01T12:00:00+08:00",
    });
    expect(storeV1.currentVersion).toBe(1);
    expect(getCurrentFinalPlan(storeV1).version).toBe(1);

    // Revise to v2 -> immediately becomes currentVersion, v1 becomes read-only
    const v2Plan = applyApprovedLiveChangeOption({
      basePlan: getCurrentFinalPlan(storeV1),
      members: [...DEMO_FIVE_MEMBERS],
      event: DEMO_RAIN_CHANGE_EVENT,
      option: DEMO_RAIN_CHANGE_PROPOSAL.options[0],
      userConfirmed: true,
      tripStatus: storeV1.tripStatus,
    });

    const storeV2 = publishRevisedPlanVersion({
      store: storeV1,
      actorMember: organizer,
      draftPlan: passableDraftPlan,
      revisedPlan: v2Plan,
      conflicts: [resolvedConflict],
      userConfirmed: true,
      publishedAt: "2026-12-06T12:45:00+08:00",
      changeSummary: "周日下午下雨调整为室内展馆 + 七座车接驳",
      nextTripStatus: "traveling",
    });

    expect(storeV2.currentVersion).toBe(2);
    expect(getCurrentFinalPlan(storeV2).version).toBe(2);
    expect(getCurrentFinalPlan(storeV2).sharedSegments[1].status).toBe(
      "replaced",
    );

    const archivedV1 = getReadOnlyHistoricalVersion(storeV2, 1);
    expect(archivedV1.isCurrent).toBe(false);
    expect(archivedV1.readOnly).toBe(true);

    // Lock upon trip completion -> all mutations & new versions rejected
    const lockedStore = lockCompletedTripVersions(storeV2);
    expect(lockedStore.isTripLocked).toBe(true);
    expect(lockedStore.versions.every((v) => v.readOnly)).toBe(true);
    expect(
      canSelectAndPublishPlan({
        actorMember: organizer,
        plan: passableDraftPlan,
        conflicts: [resolvedConflict],
        userConfirmed: true,
        tripStatus: "completed",
      }).allowed,
    ).toBe(false);
    expect(() =>
      publishRevisedPlanVersion({
        store: lockedStore,
        actorMember: organizer,
        draftPlan: passableDraftPlan,
        revisedPlan: v2Plan,
        conflicts: [resolvedConflict],
        userConfirmed: true,
        publishedAt: "2026-12-07T09:00:00+08:00",
        changeSummary: "试图修改已完成旅行",
      }),
    ).toThrow(/TRIP_COMPLETED_LOCKED/);
    expect(() =>
      applyApprovedLiveChangeOption({
        basePlan: getCurrentFinalPlan(lockedStore),
        members: [...DEMO_FIVE_MEMBERS],
        event: DEMO_RAIN_CHANGE_EVENT,
        option: DEMO_RAIN_CHANGE_PROPOSAL.options[0],
        userConfirmed: true,
        tripStatus: "completed",
      }),
    ).toThrow(/TRIP_COMPLETED_LOCKED/);
  });

  it("Rule 5: organizer and team views redact all peer budget amounts and expose only within/at_risk/over status", () => {
    expect(classifyBudgetRiskStatus(33000, 40000)).toBe("within"); // 82.5%
    expect(classifyBudgetRiskStatus(34200, 40000)).toBe("at_risk"); // 85.5%
    expect(classifyBudgetRiskStatus(40001, 40000)).toBe("over");
    expect(classifyBudgetRiskStatus(50000, null)).toBe("not_shared");

    // Scenario where member-a is at_risk (34200/40000), member-c is over (90000/80000), member-b is within (49200/60000)
    const ledger = computeCostLedger({
      members: [...DEMO_FIVE_MEMBERS],
      costItems: [
        ...DEMO_FINAL_PLAN_CONTRACT.costItems,
        ...DEMO_RAIN_CHANGE_PROPOSAL.options[0].incrementalCostItems,
        {
          id: "cost-personal-c-over",
          title: "小李单独消费测试超支",
          amountCents: 37800,
          scope: "personal",
          participantIds: ["member-c"],
          source: "mock",
        },
      ],
    });

    const organizerView = buildBudgetVisibilityView(
      ledger.memberBreakdowns,
      organizer,
    );

    // Organizer sees own concrete amounts
    const organizerSelf = organizerView.find((x) => x.memberId === organizer.id);
    expect(organizerSelf?.isRedactedForViewer).toBe(false);
    expect(organizerSelf?.maxBudgetCents).toBe(40000);
    expect(organizerSelf?.totalCents).toBe(34200);
    expect(organizerSelf?.budgetRiskStatus).toBe("at_risk");

    // Organizer MUST NOT see concrete budget or spend of any other member
    const wangForOrganizer = organizerView.find((x) => x.memberId === "member-b");
    const liForOrganizer = organizerView.find((x) => x.memberId === "member-c");

    expect(wangForOrganizer?.isRedactedForViewer).toBe(true);
    expect(wangForOrganizer?.maxBudgetCents).toBeNull();
    expect(wangForOrganizer?.sharedCents).toBeNull();
    expect(wangForOrganizer?.branchCents).toBeNull();
    expect(wangForOrganizer?.personalCents).toBeNull();
    expect(wangForOrganizer?.totalCents).toBeNull();
    expect(wangForOrganizer?.budgetRiskStatus).toBe("within");

    expect(liForOrganizer?.isRedactedForViewer).toBe(true);
    expect(liForOrganizer?.maxBudgetCents).toBeNull();
    expect(liForOrganizer?.totalCents).toBeNull();
    expect(liForOrganizer?.budgetRiskStatus).toBe("over");
  });
});
