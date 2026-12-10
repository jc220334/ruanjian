import { describe, expect, it } from "vitest";

import {
  analyzeChangeImpact,
  applyConfirmedMaterialsToWorkspace,
  applyTask2LiveChangeWithPreservation,
  buildExpirableShareLink,
  buildFinalizePlanMessages,
  buildMaterialExtractionFailureRecovery,
  canFinalizeCandidatePlan,
  canLeaveTrip,
  canPublishFinalizedPlan,
  canRemoveTripMember,
  classifySignalConfirmationRequirement,
  DataProvenanceSchema,
  deleteMaterialSourceFromWorkspace,
  DEMO_FIVE_MEMBERS,
  DEMO_THREE_PLANS,
  detectScreenshotLiveInventoryViolation,
  determineChangeConfirmationScope,
  enforceQuoteConfidenceGuard,
  extractSignalsFromTextMaterial,
  finalizeCandidatePlan,
  formatDataProvenanceDisplay,
  revokeShareLink,
  TASK2_BOOKING_CANCELED_SCENARIO,
  TASK2_DELAY_CHANGE_SCENARIO,
  TASK2_EVAL_TRIP_INFO,
  TASK2_RAIN_CHANGE_SCENARIO,
  TASK2_SCENARIO_BASE_PLAN,
  validateDataProvenance,
  validateFinalPlanMinimumFields,
  validateInviteLinkActive,
} from "../../ai";

describe("Role A Task 2 Rules (A2-01 ~ A2-04 + A-1 Governance)", () => {
  const organizer = DEMO_FIVE_MEMBERS[0];
  const memberB = DEMO_FIVE_MEMBERS[1];
  const memberC = DEMO_FIVE_MEMBERS[2];

  describe("A2-01 Data Provenance & Confidence Rules", () => {
    it("enforces sourceKind <-> confidence mapping, recheck flag, and safe deep links", () => {
      const validOfficialDeepLink = DataProvenanceSchema.safeParse({
        sourceKind: "official_deeplink",
        provider: "12306",
        confidence: "estimated",
        observedAt: "2026-12-04T10:00:00+08:00",
        requiresUserRecheck: true,
        recheckReason: "请跳转 12306 核对实时余票",
        deepLinkUrl: "https://kyfw.12306.cn/otn/leftTicket/init",
        isRealTimeInventory: false,
      });
      expect(validOfficialDeepLink.success).toBe(true);

      const screenshotClaimingLive = DataProvenanceSchema.safeParse({
        sourceKind: "screenshot_ocr",
        provider: "vision-ocr",
        confidence: "live",
        observedAt: "2026-12-04T10:00:00+08:00",
        requiresUserRecheck: true,
        isRealTimeInventory: false,
      });
      expect(screenshotClaimingLive.success).toBe(false);

      const screenshotRealInventory = DataProvenanceSchema.safeParse({
        sourceKind: "screenshot_ocr",
        provider: "vision-ocr",
        confidence: "estimated",
        observedAt: "2026-12-04T10:00:00+08:00",
        requiresUserRecheck: true,
        isRealTimeInventory: true,
      });
      expect(screenshotRealInventory.success).toBe(false);

      const fakeDeepLink = DataProvenanceSchema.safeParse({
        sourceKind: "official_deeplink",
        provider: "dididi",
        confidence: "estimated",
        observedAt: "2026-12-04T10:00:00+08:00",
        requiresUserRecheck: true,
        deepLinkUrl: "https://example.invalid/ride",
        isRealTimeInventory: false,
      });
      expect(fakeDeepLink.success).toBe(false);

      expect(enforceQuoteConfidenceGuard("mock_adapter", "cached").allowed).toBe(
        false,
      );
      expect(
        DataProvenanceSchema.safeParse({
          sourceKind: "mock_adapter",
          provider: "mock-ride",
          confidence: "estimated",
          observedAt: "2026-12-04T10:00:00+08:00",
          requiresUserRecheck: true,
          isRealTimeInventory: false,
        }).success,
      ).toBe(false);
      expect(
        enforceQuoteConfidenceGuard("weather_forecast", "live").allowed,
      ).toBe(false);
    });

    it("detects screenshot live inventory phrasing violations and formats UI copy", () => {
      const violation = detectScreenshotLiveInventoryViolation({
        sourceKind: "screenshot_ocr",
        text: "截图识别显示官方实时余票充足",
      });
      expect(violation.violated).toBe(true);

      const displayActive = formatDataProvenanceDisplay(
        {
          sourceKind: "weather_forecast",
          provider: "qweather",
          confidence: "estimated",
          observedAt: "2026-12-04T09:00:00+08:00",
          expiresAt: "2026-12-04T12:00:00+08:00",
          requiresUserRecheck: true,
          isRealTimeInventory: false,
        },
        "2026-12-04T10:00:00+08:00",
      );
      expect(displayActive.badge).toContain("气象预报");
      expect(displayActive.tone).toBe("cached");
      expect(displayActive.recheckBanner).not.toBeNull();

      const displayExpired = formatDataProvenanceDisplay(
        {
          sourceKind: "verified_live_api",
          provider: "baidu-map",
          confidence: "live",
          observedAt: "2026-12-04T09:00:00+08:00",
          expiresAt: "2026-12-04T09:30:00+08:00",
          requiresUserRecheck: false,
          isRealTimeInventory: true,
        },
        "2026-12-04T10:00:00+08:00",
      );
      expect(displayExpired.tone).toBe("expired");
      expect(
        validateDataProvenance(
          {
            sourceKind: "verified_live_api",
            provider: "baidu-map",
            confidence: "live",
            observedAt: "2026-12-04T09:00:00+08:00",
            expiresAt: "2026-12-04T09:30:00+08:00",
            requiresUserRecheck: false,
            isRealTimeInventory: true,
          },
          { nowIso: "2026-12-04T10:00:00+08:00" },
        ).expired,
      ).toBe(true);
    });
  });

  describe("A2-02 Material Confirmation Writeback & A-1 Privacy/Governance", () => {
    it("enforces confirm-before-write, merges cross-source duplicates, and blocks cross-member hard mutation", () => {
      const reviewReq = classifySignalConfirmationRequirement({
        type: "hard_constraint",
        hardness: "hard",
        memberId: null,
        confidence: 0.65,
        sourceType: "screenshot",
      });
      expect(reviewReq.mustConfirmBeforeWrite).toBe(true);
      expect(reviewReq.requiresExplicitMemberReview).toBe(true);
      expect(reviewReq.mandatoryReviewReasons.length).toBeGreaterThanOrEqual(4);

      const firstWrite = applyConfirmedMaterialsToWorkspace({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        actorMember: memberB,
        members: [...DEMO_FIVE_MEMBERS],
        existingSignals: [],
        input: {
          idempotencyKey: "apply-001",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "c-b-1",
              action: "confirm",
              targetMemberId: memberB.id,
              kind: "hard_constraint",
              polarity: "negative",
              hardness: "hard",
              content: "周日20:00前必须到家",
              source: {
                type: "chat",
                label: "群聊原文",
                quote: "我周日20点前必须到家",
                sourceId: "src-chat-1",
              },
              evidence: [
                { sourceId: "src-chat-1", quote: "我周日20点前必须到家" },
              ],
              securityFlags: [],
            },
            {
              candidateId: "c-skip-1",
              action: "skip",
              targetMemberId: null,
              kind: "question",
              polarity: "neutral",
              hardness: "unknown",
              content: "待确认问题",
              source: {
                type: "chat",
                label: "群聊",
                quote: "待定",
                sourceId: "src-chat-1",
              },
              evidence: [{ sourceId: "src-chat-1", quote: "待定" }],
              securityFlags: [],
            },
          ],
        },
        nowIso: "2026-12-04T10:00:00+08:00",
      });

      expect(firstWrite.ok).toBe(true);
      if (!firstWrite.ok) return;
      expect(firstWrite.result.appliedSignalIds).toEqual(["signal-c-b-1"]);
      expect(firstWrite.result.skippedCandidateIds).toEqual(["c-skip-1"]);
      expect(firstWrite.result.updatedSignals).toHaveLength(1);

      // Duplicate from screenshot merges evidence instead of creating duplicate row
      const mergedWrite = applyConfirmedMaterialsToWorkspace({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        actorMember: memberB,
        members: firstWrite.updatedMembers,
        existingSignals: firstWrite.result.updatedSignals,
        input: {
          idempotencyKey: "apply-002",
          retainRawMedia: false,
          decisions: [
            {
              candidateId: "c-b-2",
              action: "confirm",
              targetMemberId: memberB.id,
              kind: "hard_constraint",
              polarity: "negative",
              hardness: "hard",
              content: "周日20:00前必须到家。",
              source: {
                type: "screenshot",
                label: "截图",
                quote: "20:00前必须到家",
                sourceId: "src-shot-2",
                imageRegionScope: "full_image",
              },
              evidence: [
                {
                  sourceId: "src-shot-2",
                  quote: "20:00前必须到家",
                  imageRegionScope: "full_image",
                },
              ],
              securityFlags: [],
            },
          ],
        },
        nowIso: "2026-12-04T10:05:00+08:00",
      });

      expect(mergedWrite.ok).toBe(true);
      if (!mergedWrite.ok) return;
      expect(mergedWrite.result.mergedSignalIds).toEqual(["signal-c-b-1"]);
      expect(mergedWrite.result.updatedSignals[0]?.evidence).toHaveLength(2);

      // Organizer cannot delete memberB's hard-constraint material source
      const organizerDeleteForbidden = deleteMaterialSourceFromWorkspace({
        sourceId: "src-chat-1",
        actorMember: organizer,
        signals: mergedWrite.result.updatedSignals,
      });
      expect(organizerDeleteForbidden.ok).toBe(false);
      if (!organizerDeleteForbidden.ok) {
        expect(organizerDeleteForbidden.code).toBe("UNRESOLVED_HARD_CONSTRAINT");
      }

      // MemberB can delete one of their own source provenances while preserving the other
      const memberDeleteOneSource = deleteMaterialSourceFromWorkspace({
        sourceId: "src-chat-1",
        actorMember: memberB,
        signals: mergedWrite.result.updatedSignals,
      });
      expect(memberDeleteOneSource.ok).toBe(true);
      if (memberDeleteOneSource.ok) {
        expect(memberDeleteOneSource.updatedSignalIds).toEqual(["signal-c-b-1"]);
        expect(
          memberDeleteOneSource.updatedSignals[0]?.evidence?.map(
            (e) => e.sourceId,
          ),
        ).toEqual(["src-shot-2"]);
      }
    });

    it("records non-hardcoded PII counts on extraction and preserves drafts on failure", async () => {
      const noPii = await extractSignalsFromTextMaterial({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        origin: "北京",
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        knownMembers: DEMO_FIVE_MEMBERS.map((m) => ({
          id: m.id,
          name: m.name,
        })),
        sourceId: "src-clean",
        sourceType: "chat",
        rawText: "小张：大家周六去青岛看海拍照。",
        config: { mode: "mock", model: "mock-eval" },
      });
      expect(noPii.ok).toBe(true);
      expect(noPii.aiRun.piiRedactionCount).toBe(0);
      expect(noPii.aiRun.piiRedactionTypes).toEqual([]);
      expect(noPii.aiRun.rawMediaRetained).toBe(false);

      const withPii = await extractSignalsFromTextMaterial({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        origin: "北京",
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        knownMembers: DEMO_FIVE_MEMBERS.map((m) => ({
          id: m.id,
          name: m.name,
        })),
        sourceId: "src-pii",
        sourceType: "chat",
        rawText: "小王：电话13912345678，邮箱test@example.com，周日20:00前到家。",
        config: { mode: "mock", model: "mock-eval" },
      });
      expect(withPii.ok).toBe(true);
      expect(withPii.aiRun.piiRedactionCount).toBe(2);
      expect(withPii.aiRun.piiRedactionTypes).toEqual(["phone", "email"]);

      const recovery = buildMaterialExtractionFailureRecovery({
        errorCode: "AI_PROVIDER_ERROR",
        message: "提取超时",
        retryable: true,
        textMaterials: [
          {
            sourceId: "draft-1",
            sourceType: "chat",
            rawText: "保留原文",
          },
        ],
        images: [{ sourceId: "img-1" }],
      });
      expect(recovery.preserveDraftInput).toBe(true);
      expect(recovery.preservedImages[0]?.persistedOnServer).toBe(false);
    });

    it("supports expirable/revocable invite links and member exit/removal rules (A-1)", () => {
      const link = buildExpirableShareLink({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        shareToken: "tok_7d",
        actorMember: organizer,
        createdAtIso: "2026-12-04T00:00:00.000Z",
      });
      expect(
        validateInviteLinkActive({
          link,
          nowIso: "2026-12-06T00:00:00.000Z",
        }).allowed,
      ).toBe(true);

      const expiredCheck = validateInviteLinkActive({
        link,
        nowIso: "2026-12-12T00:00:00.000Z",
      });
      expect(expiredCheck.allowed).toBe(false);
      if (!expiredCheck.allowed) {
        expect(expiredCheck.code).toBe("INVITE_EXPIRED");
      }

      const revoked = revokeShareLink({ link, actorMember: organizer });
      const revokedCheck = validateInviteLinkActive({
        link: revoked,
        nowIso: "2026-12-05T00:00:00.000Z",
      });
      expect(revokedCheck.allowed).toBe(false);
      if (!revokedCheck.allowed) {
        expect(revokedCheck.code).toBe("INVITE_REVOKED");
      }

      expect(canLeaveTrip({ actorMember: memberB }).allowed).toBe(true);
      expect(canLeaveTrip({ actorMember: organizer }).allowed).toBe(false);
      expect(
        canRemoveTripMember({ actorMember: organizer, targetMember: memberB })
          .allowed,
      ).toBe(true);
      expect(
        canRemoveTripMember({ actorMember: organizer, targetMember: organizer })
          .allowed,
      ).toBe(false);
      expect(
        canRemoveTripMember({ actorMember: memberB, targetMember: memberC })
          .allowed,
      ).toBe(false);
    });
  });

  describe("A2-03 Candidate Plan to Final Itinerary Rules", () => {
    it("allows preview generation on unresolved conflict but blocks publish until resolved, and builds prompt", () => {
      const previewOutcome = finalizeCandidatePlan({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        candidatePlan: DEMO_THREE_PLANS[1],
        members: [...DEMO_FIVE_MEMBERS],
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        conflicts: [
          {
            id: "c-return",
            severity: "blocking",
            title: "返程分支待确认",
            description: "小王早返与小李晚返",
            memberIds: [memberB.id, memberC.id],
            resolutionStatus: "unresolved",
            confirmedByMemberIds: [memberB.id],
            declinedByMemberIds: [],
          },
        ],
        viewerMemberId: organizer.id,
        currentVersion: 0,
        tripStatus: "planning",
        nowIso: "2026-12-04T10:00:00+08:00",
        isDemo: false,
      });

      expect(previewOutcome.ok).toBe(true);
      if (!previewOutcome.ok) return;
      expect(previewOutcome.autoPublished).toBe(false);
      expect(previewOutcome.publishable).toBe(false);
      expect(previewOutcome.blockingConflictIds).toEqual(["c-return"]);
      expect(
        validateFinalPlanMinimumFields(
          previewOutcome.finalPlan,
          [...DEMO_FIVE_MEMBERS],
        ).valid,
      ).toBe(true);

      const publishBlocked = canPublishFinalizedPlan({
        actorMember: organizer,
        userConfirmed: true,
        tripStatus: "planning",
        confirmationSummary: previewOutcome.confirmationSummary,
        conflicts: [
          {
            id: "c-return",
            severity: "blocking",
            title: "返程分支待确认",
            description: "小王早返与小李晚返",
            memberIds: [memberB.id, memberC.id],
            resolutionStatus: "unresolved",
            confirmedByMemberIds: [memberB.id],
            declinedByMemberIds: [],
          },
        ],
      });
      expect(publishBlocked.allowed).toBe(false);
      if (!publishBlocked.allowed) {
        expect(publishBlocked.code).toBe("UNRESOLVED_BLOCKING_CONFLICT");
      }

      const gateFailed = canFinalizeCandidatePlan({
        candidatePlan: { ...DEMO_THREE_PLANS[0], hardConstraintStatus: "failed" },
        members: [...DEMO_FIVE_MEMBERS],
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        conflicts: [],
      });
      expect(gateFailed.allowed).toBe(false);

      const finalizePrompt = buildFinalizePlanMessages({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        origin: "北京",
        destination: "青岛",
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        selectedCandidateJson: JSON.stringify(DEMO_THREE_PLANS[0]),
        membersJson: JSON.stringify(DEMO_FIVE_MEMBERS),
        resolvedConflictsJson: "[]",
        verifiedToolQuotesJson: "[]",
      });
      expect(finalizePrompt.version).toMatch(/^a-finalize-plan-/);
      expect(finalizePrompt.schemaName).toBe("TripPlan");
    });
  });

  describe("A2-04 Live Change Impact, Scope & Preservation Rules", () => {
    it("handles rain (all_members), train delay (impacted_members_only), and booking canceled with order preservation", () => {
      const impactDelay = analyzeChangeImpact({
        basePlan: TASK2_SCENARIO_BASE_PLAN,
        members: [...DEMO_FIVE_MEMBERS],
        impactedBranchIds: ["branch-early-return"],
      });
      expect(impactDelay.impactedMemberIds).toEqual([memberB.id]);
      expect(impactDelay.unaffectedMemberIds).toHaveLength(4);

      const scopeDelay = determineChangeConfirmationScope({
        basePlan: TASK2_SCENARIO_BASE_PLAN,
        members: [...DEMO_FIVE_MEMBERS],
        event: TASK2_DELAY_CHANGE_SCENARIO.event,
        option: TASK2_DELAY_CHANGE_SCENARIO.proposal.options[0],
      });
      expect(scopeDelay.scope).toBe("impacted_members_only");
      expect(scopeDelay.notifyMemberIds).toEqual([memberB.id]);

      // Reject applying delay change if impacted memberB did not confirm
      expect(() =>
        applyTask2LiveChangeWithPreservation({
          basePlan: TASK2_SCENARIO_BASE_PLAN,
          members: [...DEMO_FIVE_MEMBERS],
          event: TASK2_DELAY_CHANGE_SCENARIO.event,
          option: TASK2_DELAY_CHANGE_SCENARIO.proposal.options[0],
          confirmedMemberIds: [organizer.id],
          existingOrders: TASK2_DELAY_CHANGE_SCENARIO.existingOrders,
        }),
      ).toThrow(/CHANGE_CONFIRMATION_SCOPE_UNMET/);

      // Apply booking canceled for memberC
      const canceledResult = applyTask2LiveChangeWithPreservation({
        basePlan: TASK2_SCENARIO_BASE_PLAN,
        members: [...DEMO_FIVE_MEMBERS],
        event: TASK2_BOOKING_CANCELED_SCENARIO.event,
        option: TASK2_BOOKING_CANCELED_SCENARIO.proposal.options[0],
        confirmedMemberIds: [memberC.id],
        existingOrders: TASK2_BOOKING_CANCELED_SCENARIO.existingOrders,
        nextStatus: "traveling",
      });
      expect(canceledResult.supersededVersion).toBe(1);
      expect(canceledResult.newVersion).toBe(2);
      expect(canceledResult.directedNotifyMemberIds).toEqual([memberC.id]);
      const preservedStayOrder = canceledResult.preservedOrders.find(
        (o) => o.orderId === "order-personal-stay-c",
      );
      expect(preservedStayOrder?.preservationStatus).toBe(
        "refund_pending_user_verification",
      );
      expect(preservedStayOrder?.autoCanceled).toBe(false);

      // Rain scenario requires all members confirmation
      const rainScope = determineChangeConfirmationScope({
        basePlan: TASK2_SCENARIO_BASE_PLAN,
        members: [...DEMO_FIVE_MEMBERS],
        event: TASK2_RAIN_CHANGE_SCENARIO.event,
        option: TASK2_RAIN_CHANGE_SCENARIO.proposal.options[0],
      });
      expect(rainScope.scope).toBe("all_members");
      expect(rainScope.requiredConfirmMemberIds).toHaveLength(5);
    });
  });
});
