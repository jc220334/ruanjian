import { describe, expect, it } from "vitest";

import {
  ALLOWED_TRANSPORT_SELECTION_TRANSITIONS,
  assertZeroToolVisionRequest,
  BAIDU_QUOTA_DEFAULTS,
  BaiduAttractionDetailSchema,
  buildCoreJsonSchemas,
  buildHardConstraintVisibilityView,
  buildReferenceCostItemsFromSelectedTransport,
  buildTransportScreenshotExtractMessages,
  cancelTransportEvidence,
  canPublishTask3DraftPlan,
  canTransitionTransportSelectionStatus,
  confirmMinimalHardConstraintCheck,
  confirmTransportEvidence,
  dataConfidences,
  DataProvenanceSchema,
  evaluateBaiduQuotaDegradation,
  evaluateMinimalHardConstraints,
  formatBaiduAttractionReferencePrice,
  formatDataProvenanceDisplay,
  getWhitelistedExternalQueryLinks,
  hardConstraintStatuses,
  LEGACY_TRANSPORT_SEARCH_POLICY,
  MINIMAL_HARD_CONSTRAINT_PLACEHOLDER,
  normalizeTransportScreenshotExtraction,
  organizerSelectTransportDraft,
  PUBLISH_STATUS_COPY,
  publishTask3DraftAtomically,
  sanitizeTransportEvidenceForViewer,
  SCREENSHOT_PRIVACY_NOTICE,
  SCREENSHOT_UPLOAD_POLICY,
  selectMemberTransportEvidence,
  TASK3_12306_RAW_EXTRACT,
  TASK3_AIRLINE_RAW_EXTRACT,
  TASK3_BAIDU_NO_PRICE_ATTRACTION,
  TASK3_BAIDU_PAID_ATTRACTION_EXPIRED_FALLBACK,
  TASK3_BASE_DRAFT_PLAN,
  TASK3_BASE_TRIP_PLAN,
  TASK3_BLURRY_CROSSDAY_RAW_EXTRACT,
  TASK3_CANDIDATE_EARLY_RETURN_RAW,
  TASK3_CANDIDATE_LATE_RETURN_RAW,
  TASK3_CONFIRMED_OUTBOUND_SHARED,
  TASK3_CONFIRMED_RETURN_EARLY_B,
  TASK3_CONFIRMED_RETURN_LATE_GROUP,
  TASK3_MEMBERS,
  TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
  TASK3_PROMPT_INJECTION_RAW_EXTRACT,
  TASK3_TRIP_INFO,
  updateTransportBookingStatus,
  UserTransportEvidenceSchema,
  validateExternalQueryLink,
} from "../../ai";
import {
  dataConfidences as tripTypesDataConfidences,
  hardConstraintStatuses as tripTypesHardConstraintStatuses,
} from "../../types/trip";

describe("Role A Task 3 Rules (A3-01 & A3-02)", () => {
  const organizer = TASK3_MEMBERS[0];
  const memberB = TASK3_MEMBERS[1];
  const memberC = TASK3_MEMBERS[2];
  const memberD = TASK3_MEMBERS[3];
  const memberE = TASK3_MEMBERS[4];
  const nowIso = "2026-12-13T14:00:00+08:00";

  it("keeps DataConfidence and HardConstraintStatus aligned with types/trip.ts and exports Task 3 JSON Schemas", () => {
    expect([...dataConfidences]).toEqual([...tripTypesDataConfidences]);
    expect([...dataConfidences]).toContain("user_confirmed_screenshot");
    expect([...dataConfidences]).toContain("baidu_reference");
    expect([...hardConstraintStatuses]).toEqual([
      ...tripTypesHardConstraintStatuses,
    ]);

    const schemas = buildCoreJsonSchemas();
    expect(Object.keys(schemas)).toEqual(
      expect.arrayContaining([
        "UserTransportEvidence",
        "TransportScreenshotRawExtract",
        "ExternalQueryLink",
        "BaiduAttractionDetail",
        "MinimalHardConstraint",
        "HardConstraintConfirmationRecord",
        "HardConstraintCheckResult",
        "HardConstraintEvaluationReport",
      ]),
    );

    const provDisplay = formatDataProvenanceDisplay(
      DataProvenanceSchema.parse({
        sourceKind: "user_confirmed_screenshot",
        provider: "user-screenshot-12306",
        confidence: "user_confirmed_screenshot",
        observedAt: nowIso,
        requiresUserRecheck: true,
        isRealTimeInventory: false,
      }),
    );
    expect(provDisplay.badge).toBe("使用者上传并确认");

    expect(LEGACY_TRANSPORT_SEARCH_POLICY.allowedForOfficialPricing).toBe(
      false,
    );
    expect(LEGACY_TRANSPORT_SEARCH_POLICY.allowedForLiveInventory).toBe(false);
    expect(SCREENSHOT_UPLOAD_POLICY.defaultDeleteOriginalAfterExtract).toBe(
      true,
    );
    expect(SCREENSHOT_UPLOAD_POLICY.serverPersistOriginalImage).toBe(false);
    expect(SCREENSHOT_PRIVACY_NOTICE.items.length).toBe(6);
    expect(MINIMAL_HARD_CONSTRAINT_PLACEHOLDER).toBe(
      "例如：往返时间安排、住宿环境要求、交通方式选择、景点类型选择",
    );
  });

  it("enforces external link whitelist, blocks hotel links and open redirects", () => {
    const links = getWhitelistedExternalQueryLinks();
    expect(links.length).toBeGreaterThanOrEqual(5);
    expect(
      links.every(
        (l) => l.target === "_blank" && l.rel === "noopener noreferrer",
      ),
    ).toBe(true);

    expect(
      validateExternalQueryLink(
        "https://kyfw.12306.cn/otn/leftTicket/init",
        "rail",
      ).valid,
    ).toBe(true);
    expect(
      validateExternalQueryLink("https://www.airchina.com.cn/", "flight").valid,
    ).toBe(true);

    const hotelRes = validateExternalQueryLink(
      "https://hotels.ctrip.com/",
      "hotel",
    );
    expect(hotelRes.valid).toBe(false);
    if (!hotelRes.valid) {
      expect(hotelRes.code).toBe("EXTERNAL_LINK_NOT_WHITELISTED");
    }

    expect(
      validateExternalQueryLink(
        "http://kyfw.12306.cn/otn/leftTicket/init",
        "rail",
      ).valid,
    ).toBe(false);
    expect(
      validateExternalQueryLink(
        "https://kyfw.12306.cn/otn/leftTicket/init?next=https://phishing.example",
        "rail",
      ).valid,
    ).toBe(false);
  });

  it("enforces zero-tool vision extraction, XSS/Prompt-Injection isolation, blurry/cross-day flags, and failure recovery", () => {
    const prompt = buildTransportScreenshotExtractMessages({
      tripId: TASK3_TRIP_INFO.tripId,
      direction: "outbound",
      scope: "shared",
      applicableMemberIds: TASK3_MEMBERS.map((m) => m.id),
      tripStartAt: TASK3_TRIP_INFO.startAt,
      tripEndAt: TASK3_TRIP_INFO.endAt,
      imageUri: "data:image/png;base64,AAAA",
    });
    expect(prompt.tools).toBeUndefined();
    expect(
      assertZeroToolVisionRequest({
        model: "qwen3-vl-plus",
        messages: [{ role: "system", content: prompt.system }],
      }).valid,
    ).toBe(true);
    expect(
      assertZeroToolVisionRequest({
        model: "qwen3-vl-plus",
        tools: [{ type: "function", function: { name: "pay_now" } }],
      }).valid,
    ).toBe(false);

    // Prompt injection & XSS screenshot stays in pending_confirmation + unconfirmed_screenshot
    const inj = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-inj",
      sourceId: "src-inj",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: memberB.id,
      direction: "outbound",
      scope: "personal",
      applicableMemberIds: [memberB.id],
      rawExtract: TASK3_PROMPT_INJECTION_RAW_EXTRACT,
      uploadedAt: nowIso,
    });
    expect(inj.ok).toBe(true);
    if (inj.ok) {
      expect(inj.securityFlags.length).toBeGreaterThan(0);
      expect(inj.piiRedactionCount).toBe(1);
      expect(inj.evidence.selectionStatus).toBe("pending_confirmation");
      expect(inj.evidence.dataConfidence).toBe("unconfirmed_screenshot");
      expect(inj.evidence.serviceNumber).toBe("G205alert(1)");
      expect(inj.evidence.serviceNumber).not.toContain("<script");
    }

    // Blurry / missing year / cross-day (+1)
    const blurry = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-blurry",
      sourceId: "src-blurry",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: memberB.id,
      direction: "outbound",
      scope: "personal",
      applicableMemberIds: [memberB.id],
      rawExtract: TASK3_BLURRY_CROSSDAY_RAW_EXTRACT,
      uploadedAt: nowIso,
    });
    expect(blurry.ok).toBe(true);
    if (blurry.ok) {
      expect(blurry.evidence.dateInferred).toBe(true);
      expect(blurry.evidence.uncertainFields).toEqual(
        expect.arrayContaining(["departAt", "arriveAt", "priceCents"]),
      );
      const unreviewed = confirmTransportEvidence({
        actorMember: memberB,
        evidence: blurry.evidence,
        nowIso,
      });
      expect(unreviewed.ok).toBe(false);
      if (!unreviewed.ok) {
        expect(unreviewed.code).toBe("USER_CONFIRMATION_REQUIRED");
      }

      const reviewed = confirmTransportEvidence({
        actorMember: memberB,
        evidence: blurry.evidence,
        patch: {
          departAt: "2026-12-18T22:45:00+08:00",
          arriveAt: "2026-12-19T06:15:00+08:00",
          priceCents: 28500,
          confirmUncertainFieldsReviewed: true,
        },
        nowIso,
      });
      expect(reviewed.ok).toBe(true);
      if (reviewed.ok) {
        expect(reviewed.evidence.dateInferred).toBe(false);
        expect(reviewed.evidence.uncertainFields).toBeUndefined();
        expect(reviewed.evidence.dataConfidence).toBe(
          "user_confirmed_screenshot",
        );
      }
    }

    // Failure recovery preserves frontend preview and never persists server-side
    const failed = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-bad",
      sourceId: "src-bad",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: memberB.id,
      direction: "outbound",
      scope: "personal",
      applicableMemberIds: [memberB.id],
      rawExtract: { serviceNumber: "" },
      uploadedAt: nowIso,
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.recovery.preserveFrontendOriginalForRetry).toBe(true);
      expect(failed.recovery.persistedOnServer).toBe(false);
      expect(failed.recovery.allowedNextActions).toEqual([
        "retry_upload",
        "cancel",
      ]);
    }
  });

  it("enforces dual-dimension selectionStatus vs bookingStatus state machine and ownership boundaries", () => {
    expect(
      canTransitionTransportSelectionStatus(
        "pending_confirmation",
        "confirmed",
      ),
    ).toBe(true);
    expect(
      canTransitionTransportSelectionStatus(
        "pending_confirmation",
        "organizer_selected",
      ),
    ).toBe(false);
    expect(ALLOWED_TRANSPORT_SELECTION_TRANSITIONS.cancelled).toEqual([]);

    // Cannot mark confirmed without userConfirmedAt or with unconfirmed_screenshot
    expect(
      UserTransportEvidenceSchema.safeParse({
        ...TASK3_CONFIRMED_OUTBOUND_SHARED,
        dataConfidence: "unconfirmed_screenshot",
      }).success,
    ).toBe(false);

    // Multi-candidate upload & selection by memberB
    const c1 = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-m1",
      sourceId: "src-m1",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: memberB.id,
      direction: "return",
      scope: "personal",
      applicableMemberIds: [memberB.id],
      rawExtract: TASK3_CANDIDATE_EARLY_RETURN_RAW,
      uploadedAt: nowIso,
    });
    const c2 = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-m2",
      sourceId: "src-m2",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: memberB.id,
      direction: "return",
      scope: "personal",
      applicableMemberIds: [memberB.id],
      rawExtract: TASK3_CANDIDATE_LATE_RETURN_RAW,
      uploadedAt: nowIso,
    });
    expect(c1.ok && c2.ok).toBe(true);
    if (!c1.ok || !c2.ok) return;

    // Organizer cannot confirm on memberB's behalf
    const proxyConfirm = confirmTransportEvidence({
      actorMember: organizer,
      evidence: c1.evidence,
      nowIso,
    });
    expect(proxyConfirm.ok).toBe(false);
    if (!proxyConfirm.ok) expect(proxyConfirm.code).toBe("FORBIDDEN");

    const conf1 = confirmTransportEvidence({
      actorMember: memberB,
      evidence: c1.evidence,
      nowIso,
    });
    const conf2 = confirmTransportEvidence({
      actorMember: memberB,
      evidence: c2.evidence,
      nowIso,
    });
    expect(conf1.ok && conf2.ok).toBe(true);
    if (!conf1.ok || !conf2.ok) return;

    const sel1 = selectMemberTransportEvidence({
      actorMember: memberB,
      evidenceId: conf1.evidence.id,
      allEvidences: [conf1.evidence, conf2.evidence],
    });
    expect(sel1.ok).toBe(true);
    if (!sel1.ok) return;

    // Switching recommendation demotes previous member_selected -> confirmed
    const sel2 = selectMemberTransportEvidence({
      actorMember: memberB,
      evidenceId: conf2.evidence.id,
      allEvidences: sel1.updatedEvidences,
    });
    expect(sel2.ok).toBe(true);
    if (!sel2.ok) return;
    expect(
      sel2.updatedEvidences.find((e) => e.id === "ev-m1")?.selectionStatus,
    ).toBe("confirmed");
    expect(
      sel2.updatedEvidences.find((e) => e.id === "ev-m2")?.selectionStatus,
    ).toBe("member_selected");

    // Orthogonal bookingStatus toggle: member only, decoupled from selectionStatus
    const booked = updateTransportBookingStatus({
      actorMember: memberB,
      evidence: sel2.selected,
      bookingStatus: "self_booked",
    });
    expect(booked.ok).toBe(true);
    if (booked.ok) {
      expect(booked.evidence.bookingStatus).toBe("self_booked");
      expect(booked.evidence.selectionStatus).toBe("member_selected");
    }

    const orgToggleBooking = updateTransportBookingStatus({
      actorMember: organizer,
      evidence: sel2.selected,
      bookingStatus: "self_booked",
    });
    expect(orgToggleBooking.ok).toBe(false);
    if (!orgToggleBooking.ok) expect(orgToggleBooking.code).toBe("FORBIDDEN");

    const cancelBlockedPublished = cancelTransportEvidence({
      actorMember: memberB,
      evidence: sel2.selected,
      isPublished: true,
    });
    expect(cancelBlockedPublished.ok).toBe(false);
  });

  it("mounts multi-segment & split-return transport draft, enforces 4 minimal hard constraints, privacy, and atomic PlanVersion publish", () => {
    const competingReturnB = {
      ...TASK3_CONFIRMED_RETURN_EARLY_B,
      id: "ev-return-g208-alt",
      serviceNumber: "G208",
      selectionStatus: "confirmed" as const,
    };
    // Unconfirmed evidence cannot be mounted by organizer
    const unconfirmedRaw = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-unconf",
      sourceId: "src-unconf",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: organizer.id,
      direction: "outbound",
      scope: "shared",
      applicableMemberIds: TASK3_MEMBERS.map((m) => m.id),
      rawExtract: TASK3_12306_RAW_EXTRACT,
      uploadedAt: nowIso,
    });
    expect(unconfirmedRaw.ok).toBe(true);
    if (!unconfirmedRaw.ok) return;

    const mountUnconfirmed = organizerSelectTransportDraft({
      actorMember: organizer,
      planId: TASK3_TRIP_INFO.planId,
      selectedEvidenceIds: [unconfirmedRaw.evidence.id],
      allEvidences: [unconfirmedRaw.evidence],
      members: TASK3_MEMBERS,
    });
    expect(mountUnconfirmed.ok).toBe(false);
    if (!mountUnconfirmed.ok) {
      expect(mountUnconfirmed.code).toBe("TRANSPORT_EVIDENCE_NOT_CONFIRMED");
    }

    // Regular member cannot mount draft
    const memberMount = organizerSelectTransportDraft({
      actorMember: memberB,
      planId: TASK3_TRIP_INFO.planId,
      selectedEvidenceIds: [TASK3_CONFIRMED_OUTBOUND_SHARED.id],
      allEvidences: [TASK3_CONFIRMED_OUTBOUND_SHARED],
      members: TASK3_MEMBERS,
    });
    expect(memberMount.ok).toBe(false);
    if (!memberMount.ok) expect(memberMount.code).toBe("FORBIDDEN");

    // Organizer mounts shared outbound + split returns (B early, rest late)
    const mounted = organizerSelectTransportDraft({
      actorMember: organizer,
      planId: TASK3_TRIP_INFO.planId,
      selectedEvidenceIds: [
        TASK3_CONFIRMED_OUTBOUND_SHARED.id,
        TASK3_CONFIRMED_RETURN_EARLY_B.id,
        TASK3_CONFIRMED_RETURN_LATE_GROUP.id,
      ],
      allEvidences: [
        TASK3_CONFIRMED_OUTBOUND_SHARED,
        TASK3_CONFIRMED_RETURN_EARLY_B,
        competingReturnB,
        TASK3_CONFIRMED_RETURN_LATE_GROUP,
      ],
      members: TASK3_MEMBERS,
    });
    expect(mounted.ok).toBe(true);
    if (!mounted.ok) return;

    expect(
      mounted.updatedEvidences.find((e) => e.id === "ev-return-g208-alt")
        ?.selectionStatus,
    ).toBe("not_selected");

    // Evaluate 4 minimal hard constraints with split branches
    const report = evaluateMinimalHardConstraints({
      tripId: TASK3_TRIP_INFO.tripId,
      planId: TASK3_TRIP_INFO.planId,
      baseVersion: 1,
      constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
      selectedTransportEvidences: mounted.selectedEvidences,
      memberBudgets: [{ memberId: memberB.id, budgetStatus: "over" }],
    });

    // B's return schedule passed (checked only against B's early G206), C's mode passed (rail)
    expect(
      report.checks.find((c) => c.ownerMemberId === memberB.id)?.status,
    ).toBe("passed");
    expect(
      report.checks.find((c) => c.ownerMemberId === memberC.id)?.status,
    ).toBe("passed");
    // D's stay & E's attraction are needs_confirmation -> blocks publish
    expect(report.overallStatus).toBe("needs_confirmation");
    expect(report.publishable).toBe(false);
    expect(report.publishLabel).toBe(PUBLISH_STATUS_COPY.blocked);

    // Privacy view verification
    const orgHcView = buildHardConstraintVisibilityView({
      constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
      report,
      viewerMember: organizer,
    });
    const orgViewOfC = orgHcView.find((c) => c.ownerMemberId === memberC.id)!;
    const orgViewOfB = orgHcView.find((c) => c.ownerMemberId === memberB.id)!;
    const selfViewOfC = buildHardConstraintVisibilityView({
      constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
      report,
      viewerMember: memberC,
    }).find((c) => c.ownerMemberId === memberC.id)!;

    expect(orgViewOfC.isRequirementRedacted).toBe(true);
    expect(orgViewOfC.requirementDisplay).toBe("成员已设置仅告知冲突状态");
    expect(orgViewOfC.privateReason).toBeNull();
    expect(orgViewOfB.isRequirementRedacted).toBe(false);
    expect(orgViewOfB.isPrivateReasonRedacted).toBe(true);
    expect(orgViewOfB.privateReason).toBeNull();
    expect(selfViewOfC.isRequirementRedacted).toBe(false);
    expect(selfViewOfC.privateReason).toBe("近期中耳炎医生建议避免乘机");

    // Price privacy: private_personal redacted even for organizer
    const orgPriceView = sanitizeTransportEvidenceForViewer(
      TASK3_CONFIRMED_RETURN_EARLY_B,
      organizer,
    );
    expect(orgPriceView.priceRedactedForViewer).toBe(true);
    expect(orgPriceView.priceCents).toBeUndefined();

    // Unlock D & E by themselves -> publishable!
    const stayConf = confirmMinimalHardConstraintCheck({
      tripId: TASK3_TRIP_INFO.tripId,
      confirmationId: "c-stay",
      actorType: "member",
      actorMember: memberD,
      check: report.checks.find(
        (c) => c.category === "accommodation_environment",
      )!,
      decision: "accept",
      nowIso,
    });
    const attrConf = confirmMinimalHardConstraintCheck({
      tripId: TASK3_TRIP_INFO.tripId,
      confirmationId: "c-attr",
      actorType: "member",
      actorMember: memberE,
      check: report.checks.find((c) => c.category === "attraction_type")!,
      decision: "accept",
      nowIso,
    });
    expect(stayConf.ok && attrConf.ok).toBe(true);
    if (!stayConf.ok || !attrConf.ok) return;

    const unlocked = evaluateMinimalHardConstraints({
      tripId: TASK3_TRIP_INFO.tripId,
      planId: TASK3_TRIP_INFO.planId,
      baseVersion: 1,
      constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
      selectedTransportEvidences: mounted.selectedEvidences,
      confirmations: [stayConf.confirmation, attrConf.confirmation],
      memberBudgets: [{ memberId: memberB.id, budgetStatus: "over" }],
    });
    expect(unlocked.publishable).toBe(true);
    expect(unlocked.publishLabel).toBe(PUBLISH_STATUS_COPY.publishable);
    expect(unlocked.budgetWarnings).toHaveLength(1);

    // Atomic publish produces version 1 and reference CostItems tagged user_confirmed_screenshot
    const published = publishTask3DraftAtomically({
      tripId: TASK3_TRIP_INFO.tripId,
      tripStatus: "planning",
      actorMember: organizer,
      members: TASK3_MEMBERS,
      draftPlan: TASK3_BASE_DRAFT_PLAN,
      basePlan: TASK3_BASE_TRIP_PLAN,
      selectedEvidences: mounted.selectedEvidences,
      evaluationReport: unlocked,
      conflicts: [],
      userConfirmed: true,
      baseVersion: 1,
      expectedBaseVersion: 1,
      publishedAt: nowIso,
      changeSummary: "分批返程选定并原子发布",
    });
    expect(published.ok).toBe(true);
    if (published.ok) {
      expect(published.store.currentVersion).toBe(1);
      expect(published.syncedReferenceCostItems.length).toBe(3);
      expect(
        published.syncedReferenceCostItems.every(
          (i) => i.source === "user_confirmed_screenshot",
        ),
      ).toBe(true);
      expect(published.budgetWarnings).toHaveLength(1);
    }

    // Reference cost item helper verification
    const refCosts = buildReferenceCostItemsFromSelectedTransport({
      selectedEvidences: mounted.selectedEvidences,
      members: TASK3_MEMBERS,
      nowIso,
    });
    expect(refCosts.every((c) => c.provenance?.isRealTimeInventory === false)).toBe(
      true,
    );

    // Deterministic failed conflict requires explicit waiverAccepted=true to unlock
    const flightEvidence = normalizeTransportScreenshotExtraction({
      evidenceId: "ev-flight-conflict",
      sourceId: "src-fc",
      tripId: TASK3_TRIP_INFO.tripId,
      uploadedByMemberId: memberC.id,
      direction: "return",
      scope: "personal",
      applicableMemberIds: [memberC.id],
      rawExtract: TASK3_AIRLINE_RAW_EXTRACT,
      uploadedAt: nowIso,
    });
    if (flightEvidence.ok) {
      const confFlight = confirmTransportEvidence({
        actorMember: memberC,
        evidence: flightEvidence.evidence,
        nowIso,
      });
      if (confFlight.ok) {
        const failedReport = evaluateMinimalHardConstraints({
          tripId: TASK3_TRIP_INFO.tripId,
          planId: TASK3_TRIP_INFO.planId,
          baseVersion: 1,
          constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
          selectedTransportEvidences: [
            { ...confFlight.evidence, selectionStatus: "organizer_selected" },
          ],
        });
        const modeCheck = failedReport.checks.find(
          (c) => c.category === "transport_mode",
        )!;
        expect(modeCheck.status).toBe("failed");

        const noWaiver = confirmMinimalHardConstraintCheck({
          tripId: TASK3_TRIP_INFO.tripId,
          confirmationId: "c-no-waiver",
          actorType: "member",
          actorMember: memberC,
          check: modeCheck,
          decision: "accept",
          nowIso,
        });
        expect(noWaiver.ok).toBe(false);

        const withWaiver = confirmMinimalHardConstraintCheck({
          tripId: TASK3_TRIP_INFO.tripId,
          confirmationId: "c-waiver",
          actorType: "member",
          actorMember: memberC,
          check: modeCheck,
          decision: "accept",
          waiverAccepted: true,
          comment: "改乘航班已自行确认妥协",
          nowIso,
        });
        expect(withWaiver.ok).toBe(true);
      }
    }

    // Version conflict check
    const stalePublish = canPublishTask3DraftPlan({
      actorMember: organizer,
      userConfirmed: true,
      tripStatus: "planning",
      evaluationReport: unlocked,
      baseVersion: 2,
      expectedBaseVersion: 1,
    });
    expect(stalePublish.allowed).toBe(false);
    if (!stalePublish.allowed) {
      expect(stalePublish.code).toBe("VERSION_CONFLICT");
    }
  });

  it("enforces Baidu attraction reference pricing (zero != free) and 80/day SQLite quota degradation", () => {
    expect(BAIDU_QUOTA_DEFAULTS.dailyQuota).toBe(80);
    expect(BAIDU_QUOTA_DEFAULTS.routeCacheTtlSeconds).toBe(900);
    expect(BAIDU_QUOTA_DEFAULTS.persistenceBackend).toBe("sqlite");

    expect(
      BaiduAttractionDetailSchema.safeParse(TASK3_BAIDU_NO_PRICE_ATTRACTION)
        .success,
    ).toBe(true);

    const zeroRes = formatBaiduAttractionReferencePrice({
      priceYuan: 0,
      fetchedAt: "2026-12-13T10:15:00+08:00",
    });
    expect(zeroRes.hasReferencePrice).toBe(false);
    expect(zeroRes.priceText).toBe("暂无参考票价，请以官方购票渠道为准");
    expect(zeroRes.priceText).not.toContain("免费");
    expect(zeroRes.priceText).not.toContain("¥0");

    const nullRes = formatBaiduAttractionReferencePrice({
      priceYuan: null,
      fetchedAt: "2026-12-13T10:15:00+08:00",
    });
    expect(nullRes.priceText).toBe("暂无参考票价，请以官方购票渠道为准");

    const paidRes = formatBaiduAttractionReferencePrice({
      priceYuan: TASK3_BAIDU_PAID_ATTRACTION_EXPIRED_FALLBACK.referencePriceYuan,
      fetchedAt: TASK3_BAIDU_PAID_ATTRACTION_EXPIRED_FALLBACK.fetchedAt,
      isExpiredCacheFallback: true,
    });
    expect(paidRes.priceText).toBe("参考票价：¥120");
    expect(paidRes.sourceText).toBe("来源：百度地点信息");
    expect(paidRes.disclaimer).toBe("说明：不是实时门票价格，门票由使用者自行购买");
    expect(paidRes.cacheStatusNotice).toBe("缓存已过期，仅供参考");

    const noCacheExhausted = evaluateBaiduQuotaDegradation({
      dailyUsedCount: 80,
      hasFreshCache: false,
      hasExpiredCache: false,
    });
    expect(noCacheExhausted.allowRemoteRequest).toBe(false);
    expect(noCacheExhausted.quotaExhausted).toBe(true);
    expect(noCacheExhausted.blocksCoreTripFlow).toBe(false);
    expect(noCacheExhausted.errorCode).toBe("MAP_DAILY_QUOTA_EXHAUSTED");
  });
});
