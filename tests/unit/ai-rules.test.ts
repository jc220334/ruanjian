import { describe, expect, it } from "vitest";

import {
  allocateCostItemCents,
  applyApprovedLiveChangeOption,
  applyApprovedLiveChangeOptionWithReport,
  buildBudgetVisibilityView,
  canSelectAndPublishPlan,
  canTransitionRideOrderStatus,
  computeCostLedger,
  DEMO_FINAL_PLAN_CONTRACT,
  DEMO_FIVE_MEMBERS,
  DEMO_RAIN_CHANGE_EVENT,
  DEMO_RAIN_CHANGE_PROPOSAL,
  DEMO_THREE_PLANS,
  DEMO_WORKSPACE_DATA,
  deriveHardConstraintStatus,
  enforceQuoteConfidenceGuard,
  intersectAvailabilityWindows,
  isConflictResolved,
  partitionMemberSignals,
  validateLocalizedLiveChangePatch,
  validateRideConfirmationReprice,
  validateThreePlanLineup,
  type ConflictItem,
} from "../../ai";

describe("Role A Deterministic Rules: Consensus, Ledger, Plans & Live Change", () => {
  it("partitions signals excluding rejected items and retains union of hard constraints", () => {
    const partitioned = partitionMemberSignals([
      ...DEMO_WORKSPACE_DATA.signals,
      {
        id: "signal-rejected-test",
        memberId: "member-d",
        kind: "hard_constraint",
        hardness: "hard",
        status: "rejected",
        content: "周六凌晨四点出发",
        source: {
          type: "user_correction",
          label: "成员否定",
          quote: "没说过这个要求",
        },
      },
    ]);

    expect(partitioned.confirmedHardConstraints).toHaveLength(2);
    expect(partitioned.pendingSignals).toHaveLength(1);
    expect(partitioned.rejectedSignals).toHaveLength(1);
  });

  it("detects empty intersection in conflicting availability windows", () => {
    const overlapping = intersectAvailabilityWindows([
      {
        memberId: "member-a",
        startAt: "2026-12-05T14:00:00+08:00",
        endAt: "2026-12-06T22:00:00+08:00",
      },
      {
        memberId: "member-b",
        startAt: "2026-12-05T14:30:00+08:00",
        endAt: "2026-12-06T20:00:00+08:00",
      },
    ]);
    expect(overlapping.hasConflict).toBe(false);
    expect(overlapping.sharedWindow).toEqual({
      startAt: "2026-12-05T14:30:00+08:00",
      endAt: "2026-12-06T20:00:00+08:00",
    });

    const disjoint = intersectAvailabilityWindows([
      {
        memberId: "member-b",
        startAt: "2026-12-06T18:00:00+08:00",
        endAt: "2026-12-06T19:30:00+08:00",
      },
      {
        memberId: "member-c",
        startAt: "2026-12-06T21:00:00+08:00",
        endAt: "2026-12-06T23:00:00+08:00",
      },
    ]);
    expect(disjoint.hasConflict).toBe(true);
    expect(disjoint.sharedWindow).toBeNull();
  });

  it("enforces organizer-only publish and affected-member branch confirmation", () => {
    const organizer = DEMO_FIVE_MEMBERS[0];
    const regularMember = DEMO_FIVE_MEMBERS[1];
    const experiencePlan = DEMO_THREE_PLANS[1];
    const blockingConflict = DEMO_WORKSPACE_DATA.consensus.conflicts[0];

    expect(isConflictResolved(blockingConflict)).toBe(false);

    const blockedByUnresolved = canSelectAndPublishPlan({
      actorMember: organizer,
      plan: experiencePlan,
      conflicts: [blockingConflict],
      userConfirmed: true,
    });
    expect(blockedByUnresolved.allowed).toBe(false);
    if (!blockedByUnresolved.allowed) {
      expect(blockedByUnresolved.code).toBe("UNRESOLVED_HARD_CONSTRAINT");
    }

    // Only affected members (member-b, member-c) confirm branch, not member-d/e
    const partialResolved: ConflictItem = {
      ...blockingConflict,
      resolutionStatus: "partially_resolved",
      confirmedByMemberIds: ["member-b"],
    };
    expect(isConflictResolved(partialResolved)).toBe(false);

    const declinedConflict: ConflictItem = {
      ...blockingConflict,
      resolutionStatus: "declined",
      declinedByMemberIds: ["member-c"],
    };
    expect(isConflictResolved(declinedConflict)).toBe(false);

    const affectedConfirmed: ConflictItem = {
      ...blockingConflict,
      resolutionStatus: "resolved",
      confirmedByMemberIds: ["member-b", "member-c"],
    };
    expect(isConflictResolved(affectedConfirmed)).toBe(true);
    expect(deriveHardConstraintStatus([affectedConfirmed], false)).toBe(
      "passed",
    );

    const nonOrganizerAttempt = canSelectAndPublishPlan({
      actorMember: regularMember,
      plan: experiencePlan,
      conflicts: [affectedConfirmed],
      userConfirmed: true,
    });
    expect(nonOrganizerAttempt.allowed).toBe(false);

    const organizerSuccess = canSelectAndPublishPlan({
      actorMember: organizer,
      plan: { ...experiencePlan, hardConstraintStatus: "passed" },
      conflicts: [affectedConfirmed],
      userConfirmed: true,
    });
    expect(organizerSuccess.allowed).toBe(true);
  });

  it("computes exact integer-cent ledger, remainder distribution, budget checks, and peer privacy", () => {
    const shares = allocateCostItemCents({
      id: "cost-odd",
      title: "零头均摊",
      amountCents: 100,
      scope: "shared",
      participantIds: ["member-a", "member-b", "member-c"],
      source: "mock",
    });
    expect(shares.map((s) => s.amountCents)).toEqual([34, 33, 33]);
    expect(shares.reduce((sum, s) => sum + s.amountCents, 0)).toBe(100);

    const ledger = computeCostLedger({
      members: [...DEMO_FIVE_MEMBERS],
      costItems: DEMO_FINAL_PLAN_CONTRACT.costItems,
    });
    expect(ledger.totals).toEqual(DEMO_FINAL_PLAN_CONTRACT.totals);
    expect(ledger.overBudgetMemberIds).toEqual([]);

    const withOverrun = computeCostLedger({
      members: [...DEMO_FIVE_MEMBERS],
      costItems: [
        ...DEMO_FINAL_PLAN_CONTRACT.costItems,
        {
          id: "cost-extra-a",
          title: "小张个人超支测试项",
          amountCents: 10000,
          scope: "personal",
          participantIds: ["member-a"],
          source: "mock",
        },
      ],
    });
    expect(withOverrun.overBudgetMemberIds).toEqual(["member-a"]);

    const peerView = buildBudgetVisibilityView(
      ledger.memberBreakdowns,
      DEMO_FIVE_MEMBERS[1],
    );
    const selfRow = peerView.find((r) => r.memberId === "member-b");
    const peerRow = peerView.find((r) => r.memberId === "member-a");
    expect(selfRow?.isRedactedForViewer).toBe(false);
    expect(selfRow?.maxBudgetCents).toBe(60000);
    expect(selfRow?.budgetRiskStatus).toBe("within");
    expect(peerRow?.isRedactedForViewer).toBe(true);
    expect(peerRow?.maxBudgetCents).toBeNull();
    expect(peerRow?.totalCents).toBeNull();
    expect(peerRow?.withinBudget).toBe(true);
    expect(peerRow?.budgetRiskStatus).toBe("within");

    const organizerView = buildBudgetVisibilityView(
      ledger.memberBreakdowns,
      DEMO_FIVE_MEMBERS[0],
    );
    const peerForOrganizer = organizerView.find(
      (r) => r.memberId === "member-b",
    );
    expect(peerForOrganizer?.isRedactedForViewer).toBe(true);
    expect(peerForOrganizer?.maxBudgetCents).toBeNull();
    expect(peerForOrganizer?.totalCents).toBeNull();
    expect(peerForOrganizer?.budgetRiskStatus).toBe("within");
  });

  it("validates 3-plan lineup and forbids non-live sources from claiming live confidence", () => {
    const lineupCheck = validateThreePlanLineup(DEMO_THREE_PLANS);
    expect(lineupCheck.valid).toBe(true);

    expect(enforceQuoteConfidenceGuard("mock_adapter", "live").allowed).toBe(
      false,
    );
    expect(
      enforceQuoteConfidenceGuard("untrusted_text", "live").allowed,
    ).toBe(false);
    expect(enforceQuoteConfidenceGuard("mock_adapter", "mock").allowed).toBe(
      true,
    );
  });

  it("applies localized rainy-day live change without mutating unaffected segments or exceeding budgets", () => {
    const option = DEMO_RAIN_CHANGE_PROPOSAL.options[0];
    const patchCheck = validateLocalizedLiveChangePatch({
      basePlan: DEMO_FINAL_PLAN_CONTRACT,
      event: DEMO_RAIN_CHANGE_EVENT,
      option,
    });
    expect(patchCheck.valid).toBe(true);

    const updatedPlan = applyApprovedLiveChangeOption({
      basePlan: DEMO_FINAL_PLAN_CONTRACT,
      members: [...DEMO_FIVE_MEMBERS],
      event: DEMO_RAIN_CHANGE_EVENT,
      option,
      userConfirmed: true,
      nextStatus: "traveling",
    });

    expect(updatedPlan.version).toBe(2);
    expect(updatedPlan.status).toBe("traveling");
    expect(updatedPlan.sharedSegments[0]).toEqual(
      DEMO_FINAL_PLAN_CONTRACT.sharedSegments[0],
    );
    expect(updatedPlan.sharedSegments[1].status).toBe("replaced");
    expect(updatedPlan.branches).toEqual(DEMO_FINAL_PLAN_CONTRACT.branches);
    expect(updatedPlan.totals.teamTotalCents).toBe(204000);

    const invalidGlobalRewrite = validateLocalizedLiveChangePatch({
      basePlan: DEMO_FINAL_PLAN_CONTRACT,
      event: DEMO_RAIN_CHANGE_EVENT,
      option: {
        ...option,
        updatedSegments: [
          ...option.updatedSegments,
          {
            ...DEMO_FINAL_PLAN_CONTRACT.sharedSegments[0],
            title: "未经许可修改周六去程",
          },
        ],
      },
    });
    expect(invalidGlobalRewrite.valid).toBe(false);
  });

  it("enforces ride order state transitions, mandatory repricing, and live-change budget/conflict gates", () => {
    expect(canTransitionRideOrderStatus("draft", "waiting_for_user_confirmation")).toBe(true);
    expect(canTransitionRideOrderStatus("waiting_for_user_confirmation", "confirmed")).toBe(true);
    expect(canTransitionRideOrderStatus("confirmed", "dispatching")).toBe(true);
    expect(canTransitionRideOrderStatus("completed", "matching")).toBe(false);

    const validReprice = validateRideConfirmationReprice({
      quote: {
        estimatedPriceCents: 7200,
        quotedAt: "2026-12-06T12:00:00+08:00",
        quoteExpiresAt: "2026-12-06T12:05:00+08:00",
      },
      draftEstimatedPriceCents: 7200,
      userConfirmedPriceCents: 7200,
      nowIso: "2026-12-06T12:02:00+08:00",
    });
    expect(validReprice.ok).toBe(true);

    const expiredReprice = validateRideConfirmationReprice({
      quote: {
        estimatedPriceCents: 7200,
        quotedAt: "2026-12-06T12:00:00+08:00",
        quoteExpiresAt: "2026-12-06T12:05:00+08:00",
      },
      draftEstimatedPriceCents: 7200,
      userConfirmedPriceCents: 7200,
      nowIso: "2026-12-06T12:06:00+08:00",
    });
    expect(expiredReprice.ok).toBe(false);
    if (!expiredReprice.ok) {
      expect(expiredReprice.code).toBe("RIDE_QUOTE_EXPIRED");
    }

    const changedReprice = validateRideConfirmationReprice({
      quote: {
        estimatedPriceCents: 8000,
        quotedAt: "2026-12-06T12:00:00+08:00",
        quoteExpiresAt: "2026-12-06T12:05:00+08:00",
      },
      draftEstimatedPriceCents: 7200,
      userConfirmedPriceCents: 7200,
      nowIso: "2026-12-06T12:01:00+08:00",
    });
    expect(changedReprice.ok).toBe(false);
    if (!changedReprice.ok) {
      expect(changedReprice.code).toBe("RIDE_PRICE_CHANGED");
    }

    // Impacted-only budget gate allows unrelated baseline overrun while still reporting it
    const tightMembers = DEMO_FIVE_MEMBERS.map((m) =>
      m.id === "member-e" ? { ...m, maxBudgetCents: 1000 } : m,
    );
    const subsetEvent = {
      ...DEMO_RAIN_CHANGE_EVENT,
      impactedMemberIds: ["member-a", "member-b"],
    };
    const subsetOption = {
      ...DEMO_RAIN_CHANGE_PROPOSAL.options[0],
      updatedSegments: [
        {
          ...DEMO_RAIN_CHANGE_PROPOSAL.options[0].updatedSegments[0],
          participantIds: ["member-a", "member-b"],
        },
      ],
      incrementalCostItems: [
        {
          ...DEMO_RAIN_CHANGE_PROPOSAL.options[0].incrementalCostItems[0],
          participantIds: ["member-a", "member-b"],
        },
      ],
      rideComparisons: [],
      notifyMemberIds: ["member-a", "member-b"],
    };

    const impactedOnlyReport = applyApprovedLiveChangeOptionWithReport({
      basePlan: DEMO_FINAL_PLAN_CONTRACT,
      members: tightMembers,
      event: subsetEvent,
      option: subsetOption,
      userConfirmed: true,
      failOnBudgetOverrun: true,
      budgetGateScope: "impacted_only",
    });
    expect(impactedOnlyReport.overBudgetMemberIds).toContain("member-e");
    expect(impactedOnlyReport.impactedOverBudgetMemberIds).toEqual([]);

    expect(() =>
      applyApprovedLiveChangeOptionWithReport({
        basePlan: DEMO_FINAL_PLAN_CONTRACT,
        members: tightMembers,
        event: subsetEvent,
        option: subsetOption,
        userConfirmed: true,
        failOnBudgetOverrun: true,
        budgetGateScope: "whole_plan",
      }),
    ).toThrow(/INVALID_BUDGET/);

    expect(() =>
      applyApprovedLiveChangeOptionWithReport({
        basePlan: DEMO_FINAL_PLAN_CONTRACT,
        members: [...DEMO_FIVE_MEMBERS],
        event: subsetEvent,
        option: subsetOption,
        userConfirmed: true,
        activeConflicts: DEMO_WORKSPACE_DATA.consensus.conflicts,
      }),
    ).toThrow(/UNRESOLVED_BLOCKING_CONFLICT/);
  });
});
