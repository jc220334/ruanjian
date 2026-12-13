import { describe, expect, it } from "vitest";

import {
  applyConfirmedMaterialsToWorkspace,
  computeCostSettlement,
  DEMO_FIVE_MEMBERS,
  partitionMemberSignals,
  type WorkspaceSignal,
} from "../../ai";

describe("P0 unit rules: stage_pending & computeCostSettlement", () => {
  const organizer = DEMO_FIVE_MEMBERS[0];
  const memberB = DEMO_FIVE_MEMBERS[1];
  const memberC = DEMO_FIVE_MEMBERS[2];

  describe("material-apply stage_pending", () => {
    it("allows organizer to stage another member's hard constraint as pending without altering budget", () => {
      const outcome = applyConfirmedMaterialsToWorkspace({
        tripId: "trip-p0-unit",
        actorMember: organizer,
        members: [...DEMO_FIVE_MEMBERS],
        existingSignals: [],
        input: {
          idempotencyKey: "stage-001",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "cand-b-hard",
              action: "stage_pending",
              targetMemberId: memberB.id,
              kind: "hard_constraint",
              polarity: "negative",
              hardness: "hard",
              content: "周日20:00前必须到家",
              source: {
                type: "chat",
                label: "群聊原文",
                quote: "小王：周日20点前必须到家",
                sourceId: "src-chat-p0",
              },
              evidence: [
                {
                  sourceId: "src-chat-p0",
                  quote: "小王：周日20点前必须到家",
                },
              ],
              securityFlags: [],
            },
          ],
        },
        nowIso: "2026-12-13T10:00:00+08:00",
      });

      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;

      expect(outcome.result.appliedSignalIds).toEqual(["signal-cand-b-hard"]);
      const staged = outcome.result.updatedSignals[0];
      expect(staged).toMatchObject({
        memberId: memberB.id,
        status: "pending",
        hardness: "hard",
        content: "周日20:00前必须到家",
      });
      expect(staged?.source.label).toContain("待本人确认");

      // Staged signals must remain pending and not count as confirmed hard constraints yet
      const partitioned = partitionMemberSignals(outcome.result.updatedSignals);
      expect(partitioned.pendingSignals).toHaveLength(1);
      expect(partitioned.confirmedHardConstraints).toHaveLength(0);
    });

    it("rejects stage_pending with budgetMaxCents, from non-organizer, or overwriting member-confirmed signals", () => {
      const budgetAttempt = applyConfirmedMaterialsToWorkspace({
        tripId: "trip-p0-unit",
        actorMember: organizer,
        members: [...DEMO_FIVE_MEMBERS],
        existingSignals: [],
        input: {
          idempotencyKey: "stage-budget-fail",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "cand-b-budget",
              action: "stage_pending",
              targetMemberId: memberB.id,
              kind: "budget",
              polarity: "neutral",
              hardness: "soft",
              content: "预算500以内",
              budgetMaxCents: 50000,
              source: {
                type: "chat",
                label: "群聊",
                quote: "预算500以内",
                sourceId: "src-1",
              },
              evidence: [{ sourceId: "src-1", quote: "预算500以内" }],
              securityFlags: [],
            },
          ],
        },
      });
      expect(budgetAttempt.ok).toBe(false);
      if (!budgetAttempt.ok) {
        expect(budgetAttempt.code).toBe("FORBIDDEN");
      }

      const memberAttempt = applyConfirmedMaterialsToWorkspace({
        tripId: "trip-p0-unit",
        actorMember: memberB,
        members: [...DEMO_FIVE_MEMBERS],
        existingSignals: [],
        input: {
          idempotencyKey: "stage-member-fail",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "cand-c-pref",
              action: "stage_pending",
              targetMemberId: memberC.id,
              kind: "preference",
              polarity: "positive",
              hardness: "soft",
              content: "想去古镇",
              source: {
                type: "chat",
                label: "群聊",
                quote: "想去古镇",
                sourceId: "src-1",
              },
              evidence: [{ sourceId: "src-1", quote: "想去古镇" }],
              securityFlags: [],
            },
          ],
        },
      });
      expect(memberAttempt.ok).toBe(false);
      if (!memberAttempt.ok) {
        expect(memberAttempt.code).toBe("FORBIDDEN");
      }

      const confirmedSignal: WorkspaceSignal = {
        id: "signal-confirmed-b",
        memberId: memberB.id,
        kind: "hard_constraint",
        polarity: "negative",
        hardness: "hard",
        status: "confirmed",
        content: "周日20:00前必须到家",
        source: {
          type: "member_input",
          label: "本人确认",
          quote: "周日20:00前必须到家",
        },
      };
      const overwriteAttempt = applyConfirmedMaterialsToWorkspace({
        tripId: "trip-p0-unit",
        actorMember: organizer,
        members: [...DEMO_FIVE_MEMBERS],
        existingSignals: [confirmedSignal],
        input: {
          idempotencyKey: "stage-overwrite-fail",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "signal-confirmed-b",
              action: "stage_pending",
              targetMemberId: memberB.id,
              kind: "hard_constraint",
              polarity: "negative",
              hardness: "hard",
              content: "周日20:00前必须到家",
              source: {
                type: "chat",
                label: "群聊",
                quote: "20:00前到家",
                sourceId: "src-2",
              },
              evidence: [{ sourceId: "src-2", quote: "20:00前到家" }],
              securityFlags: [],
            },
          ],
        },
      });
      expect(overwriteAttempt.ok).toBe(false);
      if (!overwriteAttempt.ok) {
        expect(overwriteAttempt.code).toBe("UNRESOLVED_HARD_CONSTRAINT");
      }

      // Direct confirm by organizer for another member's hard constraint remains blocked
      const directConfirmBlocked = applyConfirmedMaterialsToWorkspace({
        tripId: "trip-p0-unit",
        actorMember: organizer,
        members: [...DEMO_FIVE_MEMBERS],
        existingSignals: [],
        input: {
          idempotencyKey: "confirm-other-hard-fail",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "cand-b-direct",
              action: "confirm",
              targetMemberId: memberB.id,
              kind: "hard_constraint",
              polarity: "negative",
              hardness: "hard",
              content: "周日20:00前必须到家",
              source: {
                type: "chat",
                label: "群聊",
                quote: "20:00前到家",
                sourceId: "src-3",
              },
              evidence: [{ sourceId: "src-3", quote: "20:00前到家" }],
              securityFlags: [],
            },
          ],
        },
      });
      expect(directConfirmBlocked.ok).toBe(false);
      if (!directConfirmBlocked.ok) {
        expect(directConfirmBlocked.code).toBe("UNRESOLVED_HARD_CONSTRAINT");
      }
    });
  });

  describe("computeCostSettlement", () => {
    it("computes zero-sum AA balances and minimal transfers across multiple payers", () => {
      const members = [
        { id: "m1" },
        { id: "m2" },
        { id: "m3" },
      ];
      const settlement = computeCostSettlement({
        members,
        costItems: [
          // m1 paid 101 cents shared across m1, m2, m3 -> shares: 34, 34, 33
          {
            id: "c1",
            title: "车费101分",
            amountCents: 101,
            scope: "shared",
            participantIds: ["m1", "m2", "m3"],
            payerId: "m1",
            source: "live",
            status: "paid",
          },
          // m2 paid 600 cents branch across m2, m3 -> shares: 300, 300
          {
            id: "c2",
            title: "拼船",
            amountCents: 600,
            scope: "branch",
            participantIds: ["m2", "m3"],
            payerId: "m2",
            source: "live",
            status: "paid",
          },
          // personal item excluded
          {
            id: "c3",
            title: "个人奶茶",
            amountCents: 2500,
            scope: "personal",
            participantIds: ["m3"],
            payerId: "m3",
            source: "live",
            status: "paid",
          },
          // single-member self-paid branch excluded
          {
            id: "c4",
            title: "独行打车",
            amountCents: 1800,
            scope: "branch",
            participantIds: ["m2"],
            payerId: "m2",
            source: "live",
            status: "paid",
          },
          // estimated or missing payer counted as unsettled
          {
            id: "c5",
            title: "待支付晚餐",
            amountCents: 3000,
            scope: "shared",
            participantIds: ["m1", "m2", "m3"],
            payerId: "m1",
            source: "estimated",
            status: "estimated",
          },
          {
            id: "c6",
            title: "未填付款人门票",
            amountCents: 2000,
            scope: "shared",
            participantIds: ["m1", "m2"],
            source: "live",
            status: "paid",
          },
        ],
      });

      expect(settlement.settledTotalCents).toBe(701);
      expect(settlement.settledItemCount).toBe(2);
      expect(settlement.unsettledItemCount).toBe(2);

      // Net balances:
      // m1: paid 101, owed 34 -> +67
      // m2: paid 600, owed 34 + 300 = 334 -> +266
      // m3: paid 0, owed 33 + 300 = 333 -> -333
      expect(settlement.memberBalances).toEqual([
        { memberId: "m1", paidCents: 101, owedCents: 34, netCents: 67 },
        { memberId: "m2", paidCents: 600, owedCents: 334, netCents: 266 },
        { memberId: "m3", paidCents: 0, owedCents: 333, netCents: -333 },
      ]);
      const netSum = settlement.memberBalances.reduce(
        (sum, b) => sum + b.netCents,
        0,
      );
      expect(netSum).toBe(0);
      expect(settlement.transfers.length).toBeLessThanOrEqual(members.length - 1);
      expect(settlement.transfers).toEqual([
        { fromMemberId: "m3", toMemberId: "m2", amountCents: 266 },
        { fromMemberId: "m3", toMemberId: "m1", amountCents: 67 },
      ]);
    });
  });
});
