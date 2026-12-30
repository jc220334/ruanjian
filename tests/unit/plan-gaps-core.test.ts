import { describe, expect, it } from "vitest";

import {
  buildAnonymousBudgetVisibilityView,
  buildTeamAnonymousBudgetWarning,
  classifyOptimisticConsensusTier,
  computeCostSettlement,
  redactSensitivePii,
  validateRideCapacityAllocation,
  validateSymbolicRealityGuards,
} from "@/ai";
import {
  hashPersonalPin,
  validatePersonalPin,
  verifyPersonalPin,
} from "@/lib/auth/token";
import {
  computeOptOutWindowMs,
  MICRO_COST_CUMULATIVE_FUSE_CENTS,
  resolveFourTierDecisionDomain,
} from "@/lib/decision-policy";
import {
  computeBinaryEntropy,
  prioritizeQuestionsByInfoGain,
  rankPlansWithMaximinFairness,
} from "@/lib/fair-ranking";
import { stripImageMetadata } from "@/lib/security/image-privacy-guard";
import { parseSharePassphraseText } from "@/lib/share-text-parser";
import { parseDesensitizedTicketSms } from "@/lib/transport-sms-parser";
import {
  generateLowSensitivityVoiceBriefing,
  generateTripIcs,
} from "@/lib/trip-export";
import type { FinalTripPlan, PlanSummary } from "@/types/trip";

function makePlan(id: string, type: PlanSummary["type"], title: string): PlanSummary {
  return {
    id,
    type,
    title,
    destination: "青岛",
    summary: "测试方案",
    estimatedTotalCostCents: 150000,
    estimatedPerPersonRangeCents: { min: 45000, max: 55000 },
    memberCosts: [],
    durationText: "2天1晚",
    hardConstraintStatus: "passed",
    blockingConflictIds: [],
    dataConfidence: "estimated",
    highlights: [],
    tradeoffs: [],
    risks: [],
    unknowns: [],
  };
}

describe("plan-gaps core unit suite", () => {
  it("produces team anonymous budget warning and hides peer traffic lights", () => {
    const breakdowns = [
      {
        memberId: "m1",
        maxBudgetCents: 50000,
        sharedCents: 40000,
        branchCents: 0,
        personalCents: 0,
        totalCents: 40000,
        withinBudget: true,
        budgetRiskStatus: "within" as const,
      },
      {
        memberId: "m2",
        maxBudgetCents: 30000,
        sharedCents: 40000,
        branchCents: 0,
        personalCents: 0,
        totalCents: 40000,
        withinBudget: false,
        budgetRiskStatus: "over" as const,
      },
    ];

    const warning = buildTeamAnonymousBudgetWarning(breakdowns);
    expect(warning.severity).toBe("over");
    expect(warning.hasOverBudget).toBe(true);
    expect(warning.message).not.toContain("m2");

    const view = buildAnonymousBudgetVisibilityView(breakdowns, {
      id: "m1",
      role: "organizer",
    });
    expect(view[0]?.totalCents).toBe(40000);
    expect(view[1]).toMatchObject({
      memberId: "m2",
      maxBudgetCents: null,
      totalCents: null,
      withinBudget: true,
      budgetRiskStatus: "not_shared",
      isRedactedForViewer: true,
    });
  });

  it("ranks plans with Maximin fairness without exposing raw score numbers", () => {
    const plans = [
      makePlan("p-safe", "safe", "稳妥海风"),
      makePlan("p-exp", "experience", "深度体验"),
      makePlan("p-bud", "budget", "省钱轻装"),
    ];
    const ranking = rankPlansWithMaximinFairness({
      plans,
      memberCount: 3,
      votesByPlanId: {
        "p-safe": {
          planId: "p-safe",
          counts: { love: 2, acceptable: 1, reluctant: 0, reject: 0 },
          votes: [
            { memberId: "m1", stance: "love", comment: null, updatedAt: "" },
            { memberId: "m2", stance: "love", comment: null, updatedAt: "" },
            { memberId: "m3", stance: "acceptable", comment: null, updatedAt: "" },
          ],
          myVote: null,
        },
        "p-exp": {
          planId: "p-exp",
          counts: { love: 2, acceptable: 0, reluctant: 0, reject: 1 },
          votes: [
            { memberId: "m1", stance: "love", comment: null, updatedAt: "" },
            { memberId: "m2", stance: "love", comment: null, updatedAt: "" },
            {
              memberId: "m3",
              stance: "reject",
              comment: "[硬底线:超出预算底线]",
              updatedAt: "",
            },
          ],
          myVote: null,
        },
        "p-bud": {
          planId: "p-bud",
          counts: { love: 0, acceptable: 3, reluctant: 0, reject: 0 },
          votes: [
            { memberId: "m1", stance: "acceptable", comment: null, updatedAt: "" },
            { memberId: "m2", stance: "acceptable", comment: null, updatedAt: "" },
            { memberId: "m3", stance: "acceptable", comment: null, updatedAt: "" },
          ],
          myVote: null,
        },
      },
    });

    expect(ranking.orderedPlanIds[0]).toBe("p-safe");
    expect(ranking.orderedPlanIds[2]).toBe("p-exp");
    expect(ranking.viewMode).toBe("group_anonymous");
    expect(ranking.anonymizedIssueSummary).toContain("超出预算底线");
    expect(ranking.needsCompromiseRegeneration).toBe(false);
    expect("uAvg" in ranking).toBe(false);
    expect("uMin" in ranking).toBe(false);

    const duo = rankPlansWithMaximinFairness({ plans, memberCount: 2 });
    expect(duo.viewMode).toBe("duo_direct");

    const allRejected = rankPlansWithMaximinFairness({
      plans: [plans[0]!],
      memberCount: 3,
      votesByPlanId: {
        "p-safe": {
          planId: "p-safe",
          counts: { love: 0, acceptable: 0, reluctant: 0, reject: 1 },
          votes: [{ memberId: "m1", stance: "reject", comment: "[体验:行程太赶]", updatedAt: "" }],
          myVote: null,
        },
      },
    });
    expect(allRejected.needsCompromiseRegeneration).toBe(true);
  });

  it("prioritizes missing questions using binary entropy information gain", () => {
    expect(computeBinaryEntropy(0)).toBe(0);
    expect(computeBinaryEntropy(1)).toBe(0);
    expect(computeBinaryEntropy(0.5)).toBeCloseTo(1, 5);

    const questions = prioritizeQuestionsByInfoGain({
      totalMembers: 4,
      missingBudgetCount: 3,
      missingReturnCutoffCount: 1,
      candidatePlans: [
        { estimatedPerPersonMaxCents: 45000, hasLateReturn: false },
        { estimatedPerPersonMaxCents: 75000, hasLateReturn: true },
      ],
      budgetThresholdCents: 60000,
    });
    expect(questions[0]?.id).toBe("budget_ceiling");
    expect(questions[0]?.score).toBeGreaterThan(questions[1]!.score);
  });

  it("evaluates 4-tier micro-cost opt-out with 100-yuan fuse and anonymous escalation", () => {
    expect(computeOptOutWindowMs("pre_trip")).toBe(4 * 60 * 60 * 1000);
    expect(computeOptOutWindowMs("L1")).toBe(60 * 60 * 1000);
    expect(computeOptOutWindowMs("L2")).toBe(15 * 60 * 1000);
    expect(computeOptOutWindowMs("L3")).toBe(0);

    const okMicro = resolveFourTierDecisionDomain({
      category: "dining",
      estimatedDeltaCents: 3000,
      urgencyStage: "L1",
      memberBudgetHeadroomCents: [{ memberId: "m1", remainingCents: 8000 }],
      cumulativeAutoApprovedCentsByMember: { m1: 2000 },
    });
    expect(okMicro.domain).toBe("low_sensitive");
    expect(okMicro.anonymouslyEscalated).toBe(false);
    expect(okMicro.optOutWindowMs).toBe(60 * 60 * 1000);

    const budgetEscalated = resolveFourTierDecisionDomain({
      category: "dining",
      estimatedDeltaCents: 3000,
      urgencyStage: "pre_trip",
      memberBudgetHeadroomCents: [{ memberId: "m-secret", remainingCents: 1000 }],
    });
    expect(budgetEscalated.domain).toBe("sensitive");
    expect(budgetEscalated.anonymouslyEscalated).toBe(true);
    expect(budgetEscalated.escalationNotice).not.toContain("m-secret");

    const fuseEscalated = resolveFourTierDecisionDomain({
      category: "dining",
      estimatedDeltaCents: 3000,
      urgencyStage: "pre_trip",
      cumulativeAutoApprovedCentsByMember: {
        m1: MICRO_COST_CUMULATIVE_FUSE_CENTS - 1000,
      },
    });
    expect(fuseEscalated.domain).toBe("sensitive");
    expect(fuseEscalated.anonymouslyEscalated).toBe(true);
  });

  it("redacts order numbers and passenger names and strips image EXIF/tEXt metadata", () => {
    const sms =
      "【铁路12306】张三，您已购得订单号E123456789，12月19日G1061次03车05A号北京南站08:05开，青岛北站11:30到，二等座，检票口12B。";
    const red = redactSensitivePii(sms);
    expect(red.sanitizedText).not.toContain("张三");
    expect(red.sanitizedText).not.toContain("E123456789");
    expect(red.redactionTypes).toEqual(
      expect.arrayContaining(["passenger_name", "order_number"]),
    );

    const parsedSms = parseDesensitizedTicketSms(sms, "2026-12-01T00:00:00+08:00");
    expect(parsedSms.ok).toBe(true);
    if (parsedSms.ok) {
      expect(parsedSms.fields.serviceNumber).toBe("G1061");
      expect(parsedSms.fields.originName).toBe("北京南站");
      expect(parsedSms.fields.destinationName).toBe("青岛北站");
      expect(parsedSms.fields.transferInfo).toContain("12B");
      expect(parsedSms.missingPriceNeedsBackfill).toBe(true);
      expect(parsedSms.sanitizedSms).not.toContain("张三");
    }

    // Minimal JPEG with APP1 EXIF segment
    const jpegWithExif = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, // APP1 "Exif"
      0xff, 0xda, 0x00, 0x02, // SOS
      0xff, 0xd9, // EOI
    ]);
    const stripped = stripImageMetadata(
      `data:image/jpeg;base64,${jpegWithExif.toString("base64")}`,
    );
    expect(stripped.exifStripped).toBe(true);
    expect(stripped.format).toBe("jpeg");
    expect(stripped.byteSize).toBeLessThan(jpegWithExif.length);
  });

  it("parses clipboard share passphrases and classifies optimistic consensus tiers", () => {
    const share = parseSharePassphraseText(
      "89 【青岛啤酒博物馆攻略】绝美打卡点 https://xhslink.com/AbCdEf 复制本条信息打开小红书",
    );
    expect(share.matched).toBe(true);
    expect(share.platform).toBe("xiaohongshu");
    expect(share.cityHint).toBe("青岛");
    expect(share.placeHints).toContain("青岛啤酒博物馆");

    expect(
      classifyOptimisticConsensusTier({
        type: "preference",
        hardness: "soft",
        memberId: "m1",
        confidence: 0.9,
      }).tier,
    ).toBe("auto_accepted");
    expect(
      classifyOptimisticConsensusTier({
        type: "hard_constraint",
        hardness: "hard",
        memberId: "m1",
        confidence: 0.98,
      }).tier,
    ).toBe("pending_highlight");
    expect(
      classifyOptimisticConsensusTier({
        type: "preference",
        hardness: "soft",
        memberId: "m1",
        confidence: 0.6,
      }).tier,
    ).toBe("pending_highlight");
  });

  it("validates hardened 4-digit PINs and dual-salted hashes", () => {
    expect(validatePersonalPin("1234").valid).toBe(false);
    expect(validatePersonalPin("0000").valid).toBe(false);
    expect(validatePersonalPin("8888").valid).toBe(false);
    expect(validatePersonalPin("12ab").valid).toBe(false);
    expect(validatePersonalPin("3947").valid).toBe(true);

    const hashA = hashPersonalPin("trip-1", "m1", "3947");
    const hashB = hashPersonalPin("trip-1", "m2", "3947");
    expect(hashA).not.toBe(hashB);
    expect(verifyPersonalPin("trip-1", "m1", "3947", hashA)).toBe(true);
    expect(verifyPersonalPin("trip-1", "m1", "3948", hashA)).toBe(false);
  });

  it("enforces symbolic reality guards (5-seat <=4, 7-seat <=6, Monday closed, rail buffer, L4 safety)", () => {
    expect(
      validateRideCapacityAllocation({
        passengerIds: ["m1", "m2", "m3", "m4", "m5", "m6", "m7"],
        optionType: "seven_seat",
        cars: [
          {
            vehicleType: "七座商务车",
            maxPassengers: 7,
            passengerIds: ["m1", "m2", "m3", "m4", "m5", "m6", "m7"],
          },
        ],
      }).valid,
    ).toBe(false);

    const result = validateSymbolicRealityGuards({
      segments: [
        {
          id: "s1",
          title: "栈桥漫步",
          location: "市南区",
          startAt: "2026-12-21T09:00:00+08:00", // Monday
          endAt: "2026-12-21T10:00:00+08:00",
          participantIds: ["m1"],
        },
        {
          id: "s2",
          title: "青岛博物馆",
          location: "崂山区",
          startAt: "2026-12-21T10:15:00+08:00",
          endAt: "2026-12-21T12:00:00+08:00",
          participantIds: ["m1"],
        },
        {
          id: "s3",
          title: "高铁返程",
          location: "青岛北站",
          startAt: "2026-12-21T12:20:00+08:00", // Only 20m buffer < 40m
          endAt: "2026-12-21T16:00:00+08:00",
          participantIds: ["m1"],
          transitKind: "rail",
        },
      ],
      weather: {
        precipitationProbability: 70,
        hasSevereAlert: true,
        alertTitle: "暴雨橙色预警",
      },
    });

    expect(result.passed).toBe(false);
    expect(result.safetyPreempted).toBe(true);
    expect(result.violations.some((v) => v.guard === "venue_operating")).toBe(true);
    expect(result.violations.some((v) => v.guard === "spatiotemporal_buffer")).toBe(true);
    expect(result.violations.some((v) => v.guard === "weather_safety")).toBe(true);
  });

  it("uses exact zero-sum pair cancellation to minimize AA transfers", () => {
    // Net balances: A:+200, B:+100, C:-200, D:-100 -> optimal 2 transfers (C->A, D->B)
    const settlement = computeCostSettlement({
      members: [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }],
      costItems: [
        {
          id: "c1",
          title: "大餐",
          amountCents: 40000,
          scope: "shared",
          participantIds: ["A", "B", "C", "D"],
          payerId: "A",
          status: "paid",
          source: "mock",
        },
        {
          id: "c2",
          title: "打车",
          amountCents: 20000,
          scope: "shared",
          participantIds: ["B", "D"],
          payerId: "B",
          status: "paid",
          source: "mock",
        },
      ],
    });
    expect(settlement.transfers.length).toBeLessThanOrEqual(2);
    const sum = settlement.memberBalances.reduce((acc, b) => acc + b.netCents, 0);
    expect(sum).toBe(0);
  });

  it("generates incremental .ics with stable UID & bumped SEQUENCE and privacy-safe voice briefing", () => {
    const baseFinal: FinalTripPlan = {
      tripId: "trip-ics",
      planId: "plan-1",
      title: "青岛周末行",
      status: "confirmed",
      version: 1,
      isDemo: false,
      sharedSegments: [
        {
          id: "seg-1",
          startAt: "2026-12-19T09:00:00+08:00",
          endAt: "2026-12-19T11:00:00+08:00",
          title: "栈桥看海",
          location: "市南区栈桥",
          participantIds: ["m1"],
          status: "planned",
        },
      ],
      branches: [],
      costItems: [],
      totals: { teamTotalCents: 120000, memberTotals: [{ memberId: "m1", costCents: 120000 }] },
      risks: [],
      tasks: [],
    };
    const icsV1 = generateTripIcs({
      final: baseFinal,
      workspace: null,
      personalOnly: false,
      viewerMemberId: "m1",
    });
    const icsV2 = generateTripIcs({
      final: { ...baseFinal, version: 2 },
      workspace: null,
      personalOnly: false,
      viewerMemberId: "m1",
    });
    expect(icsV1).toContain("UID:trip-ics-seg-seg-1@weekend-trip");
    expect(icsV1).toContain("SEQUENCE:0");
    expect(icsV2).toContain("UID:trip-ics-seg-seg-1@weekend-trip");
    expect(icsV2).toContain("SEQUENCE:1");

    const briefing = generateLowSensitivityVoiceBriefing({
      final: baseFinal,
      workspace: null,
      weatherSummary: "晴 9℃",
    });
    expect(briefing).toContain("栈桥看海");
    expect(briefing).not.toContain("1200");
    expect(briefing).not.toContain("预算");
  });
});
