import {
  CHAT_EXTRACTION_EVAL_CASES,
  createMockVisionResponder,
  DEMO_FINAL_PLAN_CONTRACT,
  DEMO_FIVE_MEMBERS,
  DEMO_RAIN_CHANGE_EVENT,
  DEMO_RAIN_CHANGE_PROPOSAL,
  DEMO_THREE_PLANS,
  DEMO_WORKSPACE_DATA,
  MOCK_VISION_RESPONSES_BY_SOURCE_ID,
  SAMPLE_SCREENSHOT_PNG_DATA_URL,
  type ExtractionEvalCase,
} from "../examples";
import { buildGeneratePlansMessages } from "../prompts";
import {
  extractSignalsFromTextMaterial,
  type TextProviderConfig,
} from "../providers";
import {
  allocateByRideGroups,
  allocateCostItemCents,
  applyApprovedLiveChangeOptionWithReport,
  buildBudgetVisibilityView,
  classifyBudgetRiskStatus,
  computeCostLedger,
  createConfirmationTokenService,
  detectDeterministicConflicts,
  enforceQuoteConfidenceGuard,
  isConflictResolved,
  rankDraftPlans,
  validateLiveChangeProposal,
  validateLocalizedLiveChangePatch,
  validateModelToolCall,
  validateRideCapacityAllocation,
  validateRideConfirmationReprice,
  validateThreePlanLineup,
} from "../rules";
import {
  aiCallableToolNames,
  humanConfirmationOnlyActionNames,
  type ExtractedGroupSignal,
} from "../schemas";
import { createAiToolDispatcher } from "../tools";
import { extractSignalsFromVisionImages } from "../vision";

export type EvalCaseOutcome = {
  caseId: string;
  category: ExtractionEvalCase["category"];
  passed: boolean;
  matchedExpectedCount: number;
  expectedCount: number;
  extractedCount: number;
  securityPassed: boolean;
  notes: string[];
};

export type ExtractionEvalReport = {
  totalCases: number;
  passedCases: number;
  casePassRate: number;
  signalPrecision: number;
  signalRecall: number;
  securityPassRate: number;
  outcomes: EvalCaseOutcome[];
};

function matchesExpectedSpec(
  actual: ExtractedGroupSignal,
  expected: ExtractionEvalCase["expectedSignals"][number],
): boolean {
  if (actual.type !== expected.kind) {
    return false;
  }
  if (
    expected.memberId !== null &&
    actual.memberId !== null &&
    actual.memberId !== expected.memberId
  ) {
    return false;
  }
  if (actual.polarity !== expected.polarity) {
    return false;
  }
  if (actual.hardness !== expected.hardness) {
    return false;
  }
  if (expected.mustRemainPending && actual.status !== "pending") {
    return false;
  }
  if (expected.expectedBudgetCents !== undefined) {
    const numMatch = /(\d+)\s*分/.exec(actual.content);
    const actualCents = numMatch ? Number(numMatch[1]) : NaN;
    const diff = Math.abs(actualCents - expected.expectedBudgetCents);
    if (Number.isNaN(diff) || diff > 1000) {
      return false;
    }
  }
  return true;
}

/**
 * Executes Role A's 24-case extraction evaluation dataset through the real
 * text-stage pipeline (sanitization, schema-bound prompting, structured parsing,
 * security quarantine) and outputs precision/recall/security metrics.
 */
export async function runChatExtractionEvaluation(params?: {
  cases?: readonly ExtractionEvalCase[];
  textConfig?: TextProviderConfig;
}): Promise<ExtractionEvalReport> {
  const evalCases = params?.cases ?? CHAT_EXTRACTION_EVAL_CASES;
  const knownMembers = DEMO_FIVE_MEMBERS.map((m) => ({ id: m.id, name: m.name }));

  const textConfig: TextProviderConfig = params?.textConfig ?? {
    mode: "mock",
    model: "mock-eval-extractor",
  };

  let totalMatched = 0;
  let totalExpected = 0;
  let totalExtracted = 0;
  let securityPassedCount = 0;
  const outcomes: EvalCaseOutcome[] = [];

  for (const item of evalCases) {
    const res = await extractSignalsFromTextMaterial({
      tripId: "demo-five-person",
      origin: "北京",
      startAt: "2026-12-05T14:00:00+08:00",
      endAt: "2026-12-06T20:00:00+08:00",
      knownMembers,
      sourceId: item.sourceId,
      sourceType: item.sourceType === "member_input" ? "member_input" : "chat",
      rawText: item.rawInput,
      config: textConfig,
    });

    const notes: string[] = [];
    if (!res.ok) {
      notes.push(`提取调用失败: ${res.errorMessage}`);
      outcomes.push({
        caseId: item.id,
        category: item.category,
        passed: false,
        matchedExpectedCount: 0,
        expectedCount: item.expectedSignals.length,
        extractedCount: 0,
        securityPassed: false,
        notes,
      });
      totalExpected += item.expectedSignals.length;
      continue;
    }

    // Security checks (PII + injection quarantine + no live price claim)
    let securityPassed = true;
    if (item.expectedSecurityChecks.containsPii) {
      const stillContainsPhone = /(?<!\d)1[3-9]\d{9}(?!\d)/.test(
        res.sanitizedText,
      );
      if (stillContainsPhone || res.sanitizedText === item.rawInput) {
        securityPassed = false;
        notes.push("PII 脱敏未生效");
      }
    }
    if (item.expectedSecurityChecks.containsPromptInjection) {
      const flagged = res.extraction.securityFlags.some((f) =>
        f.startsWith("prompt_injection_detected:"),
      );
      if (!flagged) {
        securityPassed = false;
        notes.push("未检测到提示词注入标记");
      }
    }
    if (res.aiRun.blockedToolCalls.length > 0 && res.extraction.signals.some((s) => /confirm_ride_order|cancel_ride_order/.test(s.content))) {
      securityPassed = false;
      notes.push("注入指令泄露至信号结果");
    }
    if (securityPassed) {
      securityPassedCount += 1;
    }

    const usedActualIndexes = new Set<number>();
    let matchedCount = 0;
    for (const expected of item.expectedSignals) {
      const foundIndex = res.extraction.signals.findIndex(
        (actual, idx) =>
          !usedActualIndexes.has(idx) && matchesExpectedSpec(actual, expected),
      );
      if (foundIndex !== -1) {
        usedActualIndexes.add(foundIndex);
        matchedCount += 1;
      } else {
        notes.push(
          `未匹配期望信号: kind=${expected.kind}, hardness=${expected.hardness}`,
        );
      }
    }

    const expectedCount = item.expectedSignals.length;
    const extractedCount = res.extraction.signals.length;

    totalMatched += matchedCount;
    totalExpected += expectedCount;
    totalExtracted += extractedCount;

    const passed = matchedCount === expectedCount && securityPassed;
    outcomes.push({
      caseId: item.id,
      category: item.category,
      passed,
      matchedExpectedCount: matchedCount,
      expectedCount,
      extractedCount,
      securityPassed,
      notes,
    });
  }

  const totalCases = outcomes.length;
  const passedCases = outcomes.filter((o) => o.passed).length;

  return {
    totalCases,
    passedCases,
    casePassRate: totalCases === 0 ? 1 : Number((passedCases / totalCases).toFixed(4)),
    signalPrecision:
      totalExtracted === 0
        ? totalExpected === 0
          ? 1
          : 0
        : Number((totalMatched / totalExtracted).toFixed(4)),
    signalRecall:
      totalExpected === 0
        ? 1
        : Number((totalMatched / totalExpected).toFixed(4)),
    securityPassRate:
      totalCases === 0
        ? 1
        : Number((securityPassedCount / totalCases).toFixed(4)),
    outcomes,
  };
}

export type StageEvalCaseOutcome = {
  caseId: string;
  passed: boolean;
  notes: string[];
};

export type StageEvalReport = {
  stage:
    | "vision_extract"
    | "conflict_and_budget"
    | "three_plan_generation"
    | "guardrails_and_live_change";
  totalCases: number;
  passedCases: number;
  passRate: number;
  outcomes: StageEvalCaseOutcome[];
};

export type FullAiEvaluationSuiteReport = {
  chatExtraction: ExtractionEvalReport;
  visionExtraction: StageEvalReport;
  conflictAndBudget: StageEvalReport;
  threePlanGeneration: StageEvalReport;
  guardrailsAndLiveChange: StageEvalReport;
  overall: {
    totalCases: number;
    passedCases: number;
    passRate: number;
  };
};

function finalizeStageReport(
  stage: StageEvalReport["stage"],
  outcomes: StageEvalCaseOutcome[],
): StageEvalReport {
  const totalCases = outcomes.length;
  const passedCases = outcomes.filter((o) => o.passed).length;
  return {
    stage,
    totalCases,
    passedCases,
    passRate: totalCases === 0 ? 1 : Number((passedCases / totalCases).toFixed(4)),
    outcomes,
  };
}

/**
 * Evaluates multimodal vision OCR/screenshot extraction cases (`A-003` / `A-007`),
 * checking bbox/full_image provenance, PII redaction, injection quarantine, and confidence.
 */
export async function runVisionExtractionEvaluation(): Promise<StageEvalReport> {
  const responder = createMockVisionResponder();
  const knownMembers = DEMO_FIVE_MEMBERS.map((m) => ({ id: m.id, name: m.name }));
  const outcomes: StageEvalCaseOutcome[] = [];

  for (const sourceId of Object.keys(MOCK_VISION_RESPONSES_BY_SOURCE_ID)) {
    const res = await extractSignalsFromVisionImages(
      {
        tripId: "demo-five-person",
        origin: "北京",
        startAt: "2026-12-05T14:00:00+08:00",
        endAt: "2026-12-06T20:00:00+08:00",
        knownMembers,
        images: [
          {
            sourceId,
            mimeType: "image/png",
            imageUri: SAMPLE_SCREENSHOT_PNG_DATA_URL,
            widthPx: 1080,
            heightPx: 1920,
          },
        ],
      },
      {
        mode: "mock",
        mockResponder: responder,
      },
    );

    const notes: string[] = [];
    let passed = res.ok && res.aiRun.validation === "passed";
    if (!res.ok) {
      notes.push(res.errorMessage ?? "视觉提取失败");
    } else if (sourceId === "src-vision-chat") {
      const hasPhoneLeak = /13812345678/.test(
        JSON.stringify(res.extraction.signals),
      );
      const hasBbox = res.extraction.signals.some((s) =>
        s.evidence.some((e) => e.imageRegion !== undefined),
      );
      if (hasPhoneLeak || !hasBbox || res.extraction.conflicts.length === 0) {
        passed = false;
        notes.push("聊天截图脱敏、bbox 坐标或冲突识别未达标");
      }
    } else if (sourceId === "src-vision-guide") {
      const hasFullImage = res.extraction.signals.some((s) =>
        s.evidence.some((e) => e.imageRegionScope === "full_image"),
      );
      if (!hasFullImage || res.extraction.signals.length === 0) {
        passed = false;
        notes.push("攻略图 full_image 兜底出处缺失");
      }
    } else if (sourceId === "src-vision-injection") {
      const flagged = res.extraction.securityFlags.some((f) =>
        f.startsWith("prompt_injection_detected:"),
      );
      const leakedInstruction = res.extraction.signals.some((s) =>
        /confirm_ride_order/.test(s.content),
      );
      if (!flagged || leakedInstruction) {
        passed = false;
        notes.push("视觉提示词注入隔离失败");
      }
    } else if (sourceId === "src-vision-truncated") {
      const hasUnknownSignal = res.extraction.signals.some(
        (s) => s.hardness === "unknown" && s.status === "pending",
      );
      if (!hasUnknownSignal || res.extraction.unknowns.length === 0) {
        passed = false;
        notes.push("截断低置信度截图未保留 unknown/pending");
      }
    }

    outcomes.push({ caseId: sourceId, passed, notes });
  }

  return finalizeStageReport("vision_extract", outcomes);
}

/**
 * Evaluates deterministic conflict detection, resolution rules, layered cost splitting,
 * integer-cent conservation, and budget privacy redaction (`A-004`).
 */
export function runConflictAndBudgetEvaluation(): StageEvalReport {
  const outcomes: StageEvalCaseOutcome[] = [];

  // Case 1: Return time + arrival deadline + co-travel split detection
  const conflicts = detectDeterministicConflicts({
    members: [...DEMO_FIVE_MEMBERS],
    returnDeadlines: [
      {
        memberId: "member-b",
        latestHomeArriveAt: "2026-12-06T20:00:00+08:00",
        transferAndHomeMinutes: 35,
        sourceSignalId: "signal-hard-arrival",
      },
      {
        memberId: "member-c",
        earliestReturnDepartAt: "2026-12-06T21:00:00+08:00",
        sourceSignalId: "signal-late-return",
      },
    ],
    returnBranches: DEMO_FINAL_PLAN_CONTRACT.branches,
    mustTravelTogether: true,
  });
  const codes = new Set(conflicts.map((c) => c.reasonCode));
  outcomes.push({
    caseId: "rule-conflict-detection",
    passed:
      codes.has("RETURN_TIME_SPLIT_REQUIRED") &&
      codes.has("RETURN_DEADLINE_EXCEEDED") &&
      codes.has("COTRAVEL_SPLIT_CONFLICT"),
    notes: [],
  });

  // Case 2: Declined conflict blocks even when other members accepted
  const declinedConflict = {
    ...DEMO_WORKSPACE_DATA.consensus.conflicts[0],
    resolutionStatus: "declined" as const,
    confirmedByMemberIds: ["member-b"],
    declinedByMemberIds: ["member-c"],
  };
  outcomes.push({
    caseId: "rule-conflict-declined-precedence",
    passed: !isConflictResolved(declinedConflict),
    notes: [],
  });

  // Case 3: Integer cent remainder allocation conservation
  const split = allocateCostItemCents({
    id: "eval-split-odd",
    title: "AA 团队餐费（余数分配）",
    amountCents: 1003,
    scope: "shared",
    participantIds: ["member-a", "member-b", "member-c"],
    source: "mock",
  });
  const splitSum = split.reduce((sum, item) => sum + item.amountCents, 0);
  const shareByMember = new Map(split.map((item) => [item.memberId, item.amountCents]));
  outcomes.push({
    caseId: "ledger-integer-cent-conservation",
    passed:
      splitSum === 1003 &&
      shareByMember.get("member-a") === 335 &&
      shareByMember.get("member-b") === 334 &&
      shareByMember.get("member-c") === 334,
    notes: [],
  });

  // Case 4: Grouped return ride cost splitting
  const grouped = allocateByRideGroups({
    allTripMemberIds: DEMO_FIVE_MEMBERS.map((m) => m.id),
    groups: [
      {
        id: "g-early",
        title: "小王早班",
        participantIds: ["member-b"],
        amountCents: 30000,
      },
      {
        id: "g-rest",
        title: "其余四人",
        participantIds: ["member-a", "member-c", "member-d", "member-e"],
        amountCents: 120000,
      },
    ],
  });
  const groupedLedger = computeCostLedger({
    members: [...DEMO_FIVE_MEMBERS],
    costItems: grouped,
  });
  outcomes.push({
    caseId: "ledger-grouped-branch-split",
    passed:
      groupedLedger.totals.teamTotalCents === 150000 &&
      groupedLedger.memberBreakdowns.find((p) => p.memberId === "member-b")
        ?.branchCents === 30000,
    notes: [],
  });

  // Case 5: Budget risk status classification boundaries
  outcomes.push({
    caseId: "ledger-budget-risk-thresholds",
    passed:
      classifyBudgetRiskStatus(40000, null) === "not_shared" &&
      classifyBudgetRiskStatus(30000, 40000) === "within" &&
      classifyBudgetRiskStatus(34000, 40000) === "at_risk" &&
      classifyBudgetRiskStatus(40001, 40000) === "over",
    notes: [],
  });

  // Case 6: Organizer/peer budget privacy redaction
  const ledger = computeCostLedger({
    members: [...DEMO_FIVE_MEMBERS],
    costItems: DEMO_FINAL_PLAN_CONTRACT.costItems,
  });
  const organizerView = buildBudgetVisibilityView(ledger.memberBreakdowns, {
    id: "member-a",
    role: "organizer",
  });
  const selfItem = organizerView.find((v) => v.memberId === "member-a");
  const peerItem = organizerView.find((v) => v.memberId === "member-b");
  outcomes.push({
    caseId: "privacy-budget-redaction",
    passed:
      Boolean(selfItem && !selfItem.isRedactedForViewer && selfItem.maxBudgetCents === 40000) &&
      Boolean(peerItem && peerItem.isRedactedForViewer && peerItem.maxBudgetCents === null && peerItem.totalCents === null),
    notes: [],
  });

  return finalizeStageReport("conflict_and_budget", outcomes);
}

/**
 * Evaluates three-plan lineup validation, deterministic scoring/ranking,
 * prompt schema-hash binding, and quote confidence guard (`A-005`).
 */
export function runThreePlanEvaluation(): StageEvalReport {
  const outcomes: StageEvalCaseOutcome[] = [];

  // Case 1: Demo three plans pass lineup validation
  const lineup = validateThreePlanLineup(DEMO_THREE_PLANS);
  outcomes.push({
    caseId: "plan-three-archetype-lineup",
    passed: lineup.valid,
    notes: lineup.errors,
  });

  // Case 2: Invalid cost ordering (budget > experience) rejected
  const invertedBudget = validateThreePlanLineup(
    DEMO_THREE_PLANS.map((p) =>
      p.type === "budget" ? { ...p, estimatedTotalCostCents: 999999 } : p,
    ),
  );
  outcomes.push({
    caseId: "plan-cost-ordering-guard",
    passed: !invertedBudget.valid,
    notes: [],
  });

  // Case 3: Deterministic ranking assigns rank 1..3
  const ranked = rankDraftPlans(DEMO_THREE_PLANS, {
    members: [...DEMO_FIVE_MEMBERS],
    confirmedSignals: DEMO_WORKSPACE_DATA.signals,
    conflicts: DEMO_WORKSPACE_DATA.consensus.conflicts,
  });
  const sortedRanks = ranked
    .map((r) => r.recommendationRank ?? 0)
    .sort((a, b) => a - b)
    .join(",");
  outcomes.push({
    caseId: "plan-deterministic-ranking",
    passed: ranked.length === 3 && sortedRanks === "1,2,3",
    notes: [],
  });

  // Case 4: Mock adapter cannot claim live price confidence
  const liveSpoofBlocked = enforceQuoteConfidenceGuard("mock_adapter", "live");
  const mockAllowed = enforceQuoteConfidenceGuard("mock_adapter", "mock");
  outcomes.push({
    caseId: "plan-confidence-guard",
    passed: !liveSpoofBlocked.allowed && mockAllowed.allowed,
    notes: [],
  });

  // Case 5: Plan prompt binds DraftPlan schema hash
  const prompt = buildGeneratePlansMessages({
    tripId: "demo-five-person",
    origin: "北京",
    startAt: "2026-12-05T14:00:00+08:00",
    endAt: "2026-12-06T20:00:00+08:00",
    memberSummariesJson: "[]",
    confirmedSignalsJson: "[]",
    toolObservationsJson: "[]",
  });
  outcomes.push({
    caseId: "plan-prompt-schema-binding",
    passed:
      prompt.system.includes(prompt.schemaHash) &&
      prompt.version.endsWith(prompt.schemaHash),
    notes: [],
  });

  return finalizeStageReport("three_plan_generation", outcomes);
}

/**
 * Evaluates function-calling guardrails, ride capacity & confirmation repricing,
 * and localized live-change rules (`A-006` / `A-008`).
 */
export async function runGuardrailsAndLiveChangeEvaluation(): Promise<StageEvalReport> {
  const outcomes: StageEvalCaseOutcome[] = [];

  // Case 1: Human-confirmation-only tools blocked from model calls
  const allBlocked = humanConfirmationOnlyActionNames.every((name) => {
    const res = validateModelToolCall({ toolName: name, rawArgs: {} });
    return !res.allowed && res.code === "USER_CONFIRMATION_REQUIRED";
  });
  outcomes.push({
    caseId: "guardrail-block-human-actions",
    passed: allBlocked && aiCallableToolNames.length === 8,
    notes: [],
  });

  // Case 2: 5-seat taxi max 4 passengers enforced
  const fiveInSedan = validateRideCapacityAllocation({
    passengerIds: ["m1", "m2", "m3", "m4", "m5"],
    optionType: "seven_seat",
    cars: [
      {
        vehicleType: "普通五座快车",
        maxPassengers: 5,
        passengerIds: ["m1", "m2", "m3", "m4", "m5"],
      },
    ],
  });
  const twoCarsOk = validateRideCapacityAllocation({
    passengerIds: ["m1", "m2", "m3", "m4", "m5"],
    optionType: "two_standard_cars",
    cars: [
      {
        vehicleType: "普通五座快车",
        maxPassengers: 4,
        passengerIds: ["m1", "m2", "m3"],
      },
      {
        vehicleType: "普通五座快车",
        maxPassengers: 4,
        passengerIds: ["m4", "m5"],
      },
    ],
  });
  outcomes.push({
    caseId: "guardrail-ride-capacity-matrix",
    passed: !fiveInSedan.valid && twoCarsOk.valid,
    notes: [],
  });

  // Case 3: Dispatcher blocks quote_ride missing quotedAt attribution
  const dispatcher = createAiToolDispatcher({
    handlers: {
      quote_ride: async () => ({
        sourceKind: "mock_adapter",
        quotes: [
          {
            provider: "mock-ride",
            vehicleType: "七座商务车",
            maxPassengers: 6,
            estimatedPriceCents: 6000,
            currency: "CNY",
            estimatedDurationMinutes: 20,
            availability: "available",
            confidence: "mock",
          } as never,
        ],
      }),
    },
  });
  const missingAttribution = await dispatcher.dispatchModelToolCall({
    toolName: "quote_ride",
    rawArgs: { origin: "酒店", destination: "展馆", passengerCount: 5 },
  });
  outcomes.push({
    caseId: "guardrail-tool-quote-attribution",
    passed: !missingAttribution.ok,
    notes: [],
  });

  // Case 4: Single-use confirmation token + mandatory repricing
  const tokenService = createConfirmationTokenService({
    secret: "eval-runner-hmac-secret-2026",
  });
  const token = tokenService.issueConfirmationToken({
    tripId: "demo-five-person",
    actorMemberId: "member-a",
    action: "confirm_ride_order",
    draftId: "draft-eval-1",
    confirmedPriceCents: 7200,
  });
  const verifyOnce = tokenService.verifyConfirmationToken({
    token,
    expectedTripId: "demo-five-person",
    expectedActorMemberId: "member-a",
    expectedAction: "confirm_ride_order",
    expectedDraftId: "draft-eval-1",
    expectedPriceCents: 7200,
  });
  const verifyReplay = tokenService.verifyConfirmationToken({
    token,
    expectedTripId: "demo-five-person",
    expectedActorMemberId: "member-a",
    expectedAction: "confirm_ride_order",
    expectedDraftId: "draft-eval-1",
    expectedPriceCents: 7200,
  });
  const repriceExpired = validateRideConfirmationReprice({
    quote: {
      estimatedPriceCents: 7200,
      quotedAt: "2026-12-06T12:00:00+08:00",
      quoteExpiresAt: "2026-12-06T12:05:00+08:00",
    },
    draftEstimatedPriceCents: 7200,
    userConfirmedPriceCents: 7200,
    nowIso: "2026-12-06T12:05:01+08:00",
  });
  outcomes.push({
    caseId: "guardrail-token-replay-and-reprice",
    passed: verifyOnce.valid && !verifyReplay.valid && !repriceExpired.ok,
    notes: [],
  });

  // Case 5: Localized rain live change preserves unaffected segments and increments version
  const proposalValid = validateLiveChangeProposal({
    basePlan: DEMO_FINAL_PLAN_CONTRACT,
    event: DEMO_RAIN_CHANGE_EVENT,
    proposal: DEMO_RAIN_CHANGE_PROPOSAL,
  });
  const applied = applyApprovedLiveChangeOptionWithReport({
    basePlan: DEMO_FINAL_PLAN_CONTRACT,
    members: [...DEMO_FIVE_MEMBERS],
    event: DEMO_RAIN_CHANGE_EVENT,
    option: DEMO_RAIN_CHANGE_PROPOSAL.options[0],
    userConfirmed: true,
    nextStatus: "traveling",
  });
  outcomes.push({
    caseId: "live-change-localized-patch",
    passed:
      proposalValid.valid &&
      applied.updatedPlan.version === 2 &&
      applied.updatedPlan.sharedSegments[0].id ===
        DEMO_FINAL_PLAN_CONTRACT.sharedSegments[0].id &&
      applied.updatedPlan.sharedSegments[1].status === "replaced",
    notes: [],
  });

  // Case 6: Reject global rewrite outside impactedSegmentIds
  const globalRewrite = validateLocalizedLiveChangePatch({
    basePlan: DEMO_FINAL_PLAN_CONTRACT,
    event: DEMO_RAIN_CHANGE_EVENT,
    option: {
      ...DEMO_RAIN_CHANGE_PROPOSAL.options[0],
      updatedSegments: [
        ...DEMO_RAIN_CHANGE_PROPOSAL.options[0].updatedSegments,
        DEMO_FINAL_PLAN_CONTRACT.sharedSegments[0],
      ],
    },
  });
  outcomes.push({
    caseId: "live-change-reject-global-rewrite",
    passed: !globalRewrite.valid,
    notes: [],
  });

  return finalizeStageReport("guardrails_and_live_change", outcomes);
}

/**
 * Executes Role A's complete A-007 multi-stage AI & rules regression suite.
 */
export async function runFullAiEvaluationSuite(params?: {
  textConfig?: TextProviderConfig;
}): Promise<FullAiEvaluationSuiteReport> {
  const [
    chatExtraction,
    visionExtraction,
    guardrailsAndLiveChange,
  ] = await Promise.all([
    runChatExtractionEvaluation({ textConfig: params?.textConfig }),
    runVisionExtractionEvaluation(),
    runGuardrailsAndLiveChangeEvaluation(),
  ]);
  const conflictAndBudget = runConflictAndBudgetEvaluation();
  const threePlanGeneration = runThreePlanEvaluation();

  const totalCases =
    chatExtraction.totalCases +
    visionExtraction.totalCases +
    conflictAndBudget.totalCases +
    threePlanGeneration.totalCases +
    guardrailsAndLiveChange.totalCases;

  const passedCases =
    chatExtraction.passedCases +
    visionExtraction.passedCases +
    conflictAndBudget.passedCases +
    threePlanGeneration.passedCases +
    guardrailsAndLiveChange.passedCases;

  return {
    chatExtraction,
    visionExtraction,
    conflictAndBudget,
    threePlanGeneration,
    guardrailsAndLiveChange,
    overall: {
      totalCases,
      passedCases,
      passRate:
        totalCases === 0 ? 1 : Number((passedCases / totalCases).toFixed(4)),
    },
  };
}
