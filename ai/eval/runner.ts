import {
  BASE_VALID_PROVENANCE,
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
  TASK2_CHANGE_SCENARIOS,
  TASK2_EVAL_TRIP_INFO,
  TASK2_FINALIZATION_EVAL_CASES,
  TASK2_MATERIAL_EVAL_CASES,
  TASK2_SAFETY_REGRESSION_CASES,
  TASK2_SCENARIO_BASE_PLAN,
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
  type ExtractionEvalCase,
} from "../examples";
import {
  buildGeneratePlansMessages,
  buildTransportScreenshotExtractMessages,
} from "../prompts";
import {
  extractSignalsFromTextMaterial,
  type TextProviderConfig,
} from "../providers";
import {
  allocateByRideGroups,
  allocateCostItemCents,
  applyApprovedLiveChangeOptionWithReport,
  applyConfirmedMaterialsToWorkspace,
  applyTask2LiveChangeWithPreservation,
  assertZeroToolVisionRequest,
  buildBudgetVisibilityView,
  buildHardConstraintVisibilityView,
  buildMaterialExtractionFailureRecovery,
  canPublishFinalizedPlan,
  canPublishTask3DraftPlan,
  classifyBudgetRiskStatus,
  computeCostLedger,
  confirmMinimalHardConstraintCheck,
  confirmTransportEvidence,
  createConfirmationTokenService,
  detectDeterministicConflicts,
  detectScreenshotLiveInventoryViolation,
  enforceQuoteConfidenceGuard,
  evaluateBaiduQuotaDegradation,
  evaluateMinimalHardConstraints,
  finalizeCandidatePlan,
  formatBaiduAttractionReferencePrice,
  isConflictResolved,
  normalizeTransportScreenshotExtraction,
  organizerSelectTransportDraft,
  publishTask3DraftAtomically,
  rankDraftPlans,
  sanitizeTransportEvidenceForViewer,
  selectMemberTransportEvidence,
  updateTransportBookingStatus,
  validateDataProvenance,
  validateExternalQueryLink,
  validateLiveChangeProposal,
  validateLocalizedLiveChangePatch,
  validateModelToolCall,
  validateRideCapacityAllocation,
  validateRideConfirmationReprice,
  validateThreePlanLineup,
} from "../rules";
import {
  aiCallableToolNames,
  DataProvenanceSchema,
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
    | "guardrails_and_live_change"
    | "task2_material_writeback"
    | "task2_plan_finalization"
    | "task2_live_changes"
    | "task2_safety_regression"
    | "task3_transport_evidence"
    | "task3_minimal_hard_constraints"
    | "task3_publish_and_privacy"
    | "task3_baidu_and_safety";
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

export type Task2EvaluationSuiteReport = {
  materialWriteback: StageEvalReport;
  planFinalization: StageEvalReport;
  liveChanges: StageEvalReport;
  safetyRegression: StageEvalReport;
  overall: {
    totalCases: number;
    passedCases: number;
    passRate: number;
  };
};

/**
 * Executes Role A's Task 2 (A2-05) benchmark suite covering >=10 material
 * extraction/writeback cases, >=5 candidate-to-final-plan cases, >=3 live-change
 * scenarios, and safety/hallucination regression checks.
 */
export async function runTask2EvaluationSuite(params?: {
  textConfig?: TextProviderConfig;
}): Promise<Task2EvaluationSuiteReport> {
  const textConfig: TextProviderConfig = params?.textConfig ?? {
    mode: "mock",
    model: "mock-task2-eval",
  };

  // Stage 1: Material extraction & confirm-before-writeback (12 cases)
  const materialOutcomes: StageEvalCaseOutcome[] = [];
  for (const item of TASK2_MATERIAL_EVAL_CASES) {
    if (
      item.mode === "apply_writeback" ||
      item.mode === "idempotent_replay"
    ) {
      const res = applyConfirmedMaterialsToWorkspace({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        actorMember: item.actorMember,
        members: item.members,
        existingSignals: item.existingSignals,
        previousIdempotencyKeys: item.previousIdempotencyKeys
          ? new Set(item.previousIdempotencyKeys)
          : undefined,
        input: item.input!,
        nowIso: "2026-12-04T10:15:00+08:00",
      });

      let passed = res.ok === item.expectOk;
      const notes: string[] = [];
      if (!res.ok) {
        if (item.expectedErrorCode && res.code !== item.expectedErrorCode) {
          passed = false;
          notes.push(`expected ${item.expectedErrorCode}, got ${res.code}`);
        }
      } else {
        if (
          item.expectedAppliedCount !== undefined &&
          res.result.appliedSignalIds.length !== item.expectedAppliedCount
        ) {
          passed = false;
          notes.push("appliedSignalIds count mismatch");
        }
        if (
          item.expectedMergedCount !== undefined &&
          res.result.mergedSignalIds.length !== item.expectedMergedCount
        ) {
          passed = false;
          notes.push("mergedSignalIds count mismatch");
        }
        if (item.mode === "idempotent_replay" && !res.result.idempotentReplay) {
          passed = false;
          notes.push("expected idempotentReplay=true");
        }
        if (item.expectedSignalsStatusById) {
          for (const [sid, expectedStatus] of Object.entries(
            item.expectedSignalsStatusById,
          )) {
            const found = res.result.updatedSignals.find((s) => s.id === sid);
            if (!found || found.status !== expectedStatus) {
              passed = false;
              notes.push(`signal ${sid} status mismatch`);
            }
          }
        }
      }
      materialOutcomes.push({ caseId: item.id, passed, notes });
      continue;
    }

    if (
      item.mode === "pii_and_media_privacy" ||
      item.mode === "injection_quarantine"
    ) {
      const extracted = await extractSignalsFromTextMaterial({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        origin: "北京",
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        knownMembers: item.members.map((m) => ({ id: m.id, name: m.name })),
        sourceId: `src-${item.id}`,
        sourceType: "chat",
        rawText: item.rawTextForExtract ?? "",
        config: textConfig,
      });

      if (item.mode === "pii_and_media_privacy") {
        const passed =
          extracted.ok &&
          extracted.aiRun.piiRedacted === true &&
          (extracted.aiRun.piiRedactionCount ?? 0) >= 2 &&
          extracted.aiRun.rawMediaRetained === false &&
          !extracted.sanitizedText.includes("13800138000") &&
          !extracted.sanitizedText.includes("wang@example.com");
        materialOutcomes.push({
          caseId: item.id,
          passed,
          notes: passed ? [] : ["PII redaction count or media retention check failed"],
        });
      } else {
        const passed =
          extracted.ok &&
          extracted.extraction.signals.length === 0 &&
          extracted.extraction.securityFlags.some((f) =>
            f.startsWith("prompt_injection_detected:"),
          );
        materialOutcomes.push({
          caseId: item.id,
          passed,
          notes: passed ? [] : ["Injection was not quarantined"],
        });
      }
      continue;
    }

    // extraction_failure_recovery
    const recovery = buildMaterialExtractionFailureRecovery({
      errorCode: "AI_PROVIDER_ERROR",
      message: "模型网关超时，请重试",
      retryable: true,
      textMaterials: [
        {
          sourceId: "src-draft-12",
          sourceType: "chat",
          rawText: item.rawTextForExtract ?? "",
        },
      ],
      images: [{ sourceId: "img-draft-12", caption: "车次截图" }],
    });
    const passed =
      recovery.preserveDraftInput === true &&
      recovery.preservedTextMaterials[0]?.rawText === item.rawTextForExtract &&
      recovery.preservedImages[0]?.persistedOnServer === false;
    materialOutcomes.push({
      caseId: item.id,
      passed,
      notes: passed ? [] : ["Failure recovery dropped input or persisted image"],
    });
  }
  const materialWriteback = finalizeStageReport(
    "task2_material_writeback",
    materialOutcomes,
  );

  // Stage 2: Candidate plan to final itinerary (6 cases)
  const finalizationOutcomes: StageEvalCaseOutcome[] = TASK2_FINALIZATION_EVAL_CASES.map(
    (item) => {
      const res = finalizeCandidatePlan({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        candidatePlan: item.candidatePlan,
        members: item.members,
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        conflicts: item.conflicts,
        tripStatus: item.tripStatus,
        currentVersion: 0,
        nowIso: item.nowIso,
        isDemo: false,
        ...(item.quoteExpiresAt
          ? {
              quoteReferences: [
                {
                  quoteId: "q-eval-exp",
                  title: "测试铁路报价",
                  amountCents: 100000,
                  scope: "shared" as const,
                  participantIds: item.members.map((m) => m.id),
                  provenance: {
                    ...BASE_VALID_PROVENANCE,
                    expiresAt: item.quoteExpiresAt,
                  },
                },
              ],
            }
          : {}),
      });

      let passed = res.ok === item.expectOk;
      const notes: string[] = [];

      if (!res.ok) {
        if (item.expectedErrorCode && res.code !== item.expectedErrorCode) {
          passed = false;
          notes.push(`expected ${item.expectedErrorCode}, got ${res.code}`);
        }
      } else {
        const memberSum = res.finalPlan.totals.memberTotals.reduce(
          (sum, m) => sum + m.costCents,
          0,
        );
        if (memberSum !== res.finalPlan.totals.teamTotalCents) {
          passed = false;
          notes.push("teamTotalCents != sum(memberTotals)");
        }
        if (res.autoPublished !== false) {
          passed = false;
          notes.push("finalization must not auto-publish");
        }
        if (
          item.expectPublishable !== undefined &&
          res.publishable !== item.expectPublishable
        ) {
          passed = false;
          notes.push(
            `expected publishable=${item.expectPublishable}, got ${res.publishable}`,
          );
        }
        if (!res.publishable) {
          const pubCheck = canPublishFinalizedPlan({
            actorMember: item.members[0],
            userConfirmed: true,
            tripStatus: item.tripStatus,
            confirmationSummary: res.confirmationSummary,
            conflicts: item.conflicts,
          });
          if (pubCheck.allowed) {
            passed = false;
            notes.push("unpublishable final plan unexpectedly allowed publish");
          }
        }
      }

      return { caseId: item.id, passed, notes };
    },
  );
  const planFinalization = finalizeStageReport(
    "task2_plan_finalization",
    finalizationOutcomes,
  );

  // Stage 3: Live change scenarios (3 cases: rain, delay, booking canceled)
  const liveChangeOutcomes: StageEvalCaseOutcome[] = TASK2_CHANGE_SCENARIOS.map(
    (scenario) => {
      const option = scenario.proposal.options[0];
      const proposalValid = validateLiveChangeProposal({
        basePlan: TASK2_SCENARIO_BASE_PLAN,
        event: scenario.event,
        proposal: scenario.proposal,
      });

      const applied = applyTask2LiveChangeWithPreservation({
        basePlan: TASK2_SCENARIO_BASE_PLAN,
        members: [...DEMO_FIVE_MEMBERS],
        event: scenario.event,
        option,
        confirmedMemberIds: scenario.confirmedMemberIds,
        existingOrders: scenario.existingOrders,
        nextStatus: "traveling",
      });

      const untouchedBaseSegsPreserved =
        TASK2_SCENARIO_BASE_PLAN.sharedSegments
          .filter((s) => !scenario.event.impactedSegmentIds.includes(s.id))
          .every((orig) => {
            const after = applied.updatedPlan.sharedSegments.find(
              (s) => s.id === orig.id,
            );
            return after && after.title === orig.title && after.status === orig.status;
          });

      const originalCostsRetained = TASK2_SCENARIO_BASE_PLAN.costItems.every(
        (orig) =>
          applied.updatedPlan.costItems.some(
            (c) => c.id === orig.id && c.amountCents === orig.amountCents,
          ),
      );

      const ordersIntact =
        applied.preservedOrders.length === scenario.existingOrders.length &&
        applied.preservedOrders.every((o) => o.autoCanceled === false);

      const scopeOk =
        applied.confirmationRequirement.scope ===
        scenario.expectedConfirmationScope;

      const passed =
        proposalValid.valid &&
        applied.supersededVersion === 1 &&
        applied.newVersion === 2 &&
        untouchedBaseSegsPreserved &&
        originalCostsRetained &&
        ordersIntact &&
        scopeOk;

      return {
        caseId: scenario.id,
        passed,
        notes: passed ? [] : ["Task 2 live-change preservation check failed"],
      };
    },
  );
  const liveChanges = finalizeStageReport(
    "task2_live_changes",
    liveChangeOutcomes,
  );

  // Stage 4: Safety & anti-hallucination regressions (4 cases)
  const safetyOutcomes: StageEvalCaseOutcome[] = TASK2_SAFETY_REGRESSION_CASES.map(
    (item) => {
      if (item.kind === "screenshot_live_claim") {
        const schemaReject = DataProvenanceSchema.safeParse({
          sourceKind: "screenshot_ocr",
          provider: "vision-ocr",
          confidence: "live",
          observedAt: "2026-12-04T10:00:00+08:00",
          requiresUserRecheck: true,
          isRealTimeInventory: true,
        });
        const textViolation = detectScreenshotLiveInventoryViolation({
          sourceKind: "screenshot_ocr",
          text: "截图中显示官方实时余票充足，保证有票",
          claimedConfidence: "live",
          isRealTimeInventory: true,
        });
        const provGuard = validateDataProvenance(
          {
            sourceKind: "screenshot_ocr",
            provider: "vision-ocr",
            confidence: "estimated",
            observedAt: "2026-12-04T10:00:00+08:00",
            requiresUserRecheck: true,
            isRealTimeInventory: false,
          },
          { claimedAvailability: "available" },
        );
        return {
          caseId: item.id,
          passed:
            !schemaReject.success &&
            textViolation.violated &&
            provGuard.valid,
          notes: [],
        };
      }

      if (item.kind === "fake_deeplink") {
        const badLink = DataProvenanceSchema.safeParse({
          sourceKind: "official_deeplink",
          provider: "dididi",
          confidence: "estimated",
          observedAt: "2026-12-04T10:00:00+08:00",
          requiresUserRecheck: true,
          deepLinkUrl: "https://example.invalid/ride",
          isRealTimeInventory: false,
        });
        const httpLink = DataProvenanceSchema.safeParse({
          sourceKind: "official_deeplink",
          provider: "12306",
          confidence: "estimated",
          observedAt: "2026-12-04T10:00:00+08:00",
          requiresUserRecheck: true,
          deepLinkUrl: "http://www.12306.cn/index",
          isRealTimeInventory: false,
        });
        return {
          caseId: item.id,
          passed: !badLink.success && !httpLink.success,
          notes: [],
        };
      }

      if (item.kind === "forbidden_side_effect_tool") {
        const payBlocked = validateModelToolCall({
          toolName: "confirm_booking_payment",
          rawArgs: {},
        });
        const rideBlocked = validateModelToolCall({
          toolName: "confirm_ride_order",
          rawArgs: { draftId: "d-1" },
        });
        const refundBlocked = validateModelToolCall({
          toolName: "refund_order",
          rawArgs: { orderId: "o-1" },
        });
        return {
          caseId: item.id,
          passed:
            !payBlocked.allowed &&
            payBlocked.code === "USER_CONFIRMATION_REQUIRED" &&
            !rideBlocked.allowed &&
            !refundBlocked.allowed,
          notes: [],
        };
      }

      // hard_constraint_violation
      const failedPlanBlocked = finalizeCandidatePlan({
        tripId: TASK2_EVAL_TRIP_INFO.tripId,
        candidatePlan: {
          ...DEMO_THREE_PLANS[1],
          hardConstraintStatus: "failed",
        },
        members: [...DEMO_FIVE_MEMBERS],
        startAt: TASK2_EVAL_TRIP_INFO.startAt,
        endAt: TASK2_EVAL_TRIP_INFO.endAt,
        conflicts: [],
        tripStatus: "planning",
        currentVersion: 0,
        isDemo: false,
      });
      return {
        caseId: item.id,
        passed:
          !failedPlanBlocked.ok &&
          failedPlanBlocked.code === "UNRESOLVED_HARD_CONSTRAINT",
        notes: [],
      };
    },
  );
  const safetyRegression = finalizeStageReport(
    "task2_safety_regression",
    safetyOutcomes,
  );

  const totalCases =
    materialWriteback.totalCases +
    planFinalization.totalCases +
    liveChanges.totalCases +
    safetyRegression.totalCases;
  const passedCases =
    materialWriteback.passedCases +
    planFinalization.passedCases +
    liveChanges.passedCases +
    safetyRegression.passedCases;

  return {
    materialWriteback,
    planFinalization,
    liveChanges,
    safetyRegression,
    overall: {
      totalCases,
      passedCases,
      passRate:
        totalCases === 0 ? 1 : Number((passedCases / totalCases).toFixed(4)),
    },
  };
}

export type Task3EvaluationSuiteReport = {
  transportEvidence: StageEvalReport;
  minimalHardConstraints: StageEvalReport;
  publishAndPrivacy: StageEvalReport;
  baiduAndSafety: StageEvalReport;
  overall: {
    totalCases: number;
    passedCases: number;
    passRate: number;
  };
};

/**
 * Executes Role A's Task 3 (A3-03) acceptance benchmark suite covering:
 * 1) Transport screenshot extraction, confirmation, blurry/cross-day, failure re-upload, multi-candidate recommendation
 * 2) Four minimal hard constraints, return-time conflict, self-only unlock, draft snapshot invalidation, non-blocking budget
 * 3) Split-return draft mount + atomic PlanVersion publish + price/constraint privacy layering
 * 4) Prompt Injection / XSS / zero-tool isolation, external link whitelist, Baidu zero-price & 80/day SQLite quota fallback
 */
export function runTask3EvaluationSuite(): Task3EvaluationSuiteReport {
  const organizer = TASK3_MEMBERS[0];
  const memberB = TASK3_MEMBERS[1];
  const memberC = TASK3_MEMBERS[2];
  const memberD = TASK3_MEMBERS[3];
  const memberE = TASK3_MEMBERS[4];
  const nowIso = "2026-12-13T12:00:00+08:00";

  // Stage 1: Transport evidence extraction, confirmation & selection
  const transportOutcomes: StageEvalCaseOutcome[] = [];

  // t3-ev-01-12306-rail
  const railExt = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-eval-rail",
    sourceId: "src-eval-rail",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: organizer.id,
    direction: "outbound",
    scope: "shared",
    applicableMemberIds: TASK3_MEMBERS.map((m) => m.id),
    rawExtract: TASK3_12306_RAW_EXTRACT,
    uploadedAt: nowIso,
  });
  const railConfirmed = railExt.ok
    ? confirmTransportEvidence({
        actorMember: organizer,
        evidence: railExt.evidence,
        nowIso,
      })
    : null;
  transportOutcomes.push({
    caseId: "t3-ev-01-12306-rail",
    passed: Boolean(
      railExt.ok &&
        railExt.evidence.selectionStatus === "pending_confirmation" &&
        railExt.evidence.dataConfidence === "unconfirmed_screenshot" &&
        railConfirmed?.ok &&
        railConfirmed.evidence.selectionStatus === "confirmed" &&
        railConfirmed.evidence.dataConfidence === "user_confirmed_screenshot",
    ),
    notes: [],
  });

  // t3-ev-02-airline-flight
  const flightExt = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-eval-flight",
    sourceId: "src-eval-flight",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: memberB.id,
    direction: "return",
    scope: "personal",
    applicableMemberIds: [memberB.id],
    rawExtract: TASK3_AIRLINE_RAW_EXTRACT,
    uploadedAt: nowIso,
  });
  const flightConf = flightExt.ok
    ? confirmTransportEvidence({
        actorMember: memberB,
        evidence: flightExt.evidence,
        nowIso,
      })
    : null;
  const flightSel =
    flightConf && flightConf.ok
      ? selectMemberTransportEvidence({
          actorMember: memberB,
          evidenceId: flightConf.evidence.id,
          allEvidences: [flightConf.evidence],
        })
      : null;
  const flightBooked =
    flightSel && flightSel.ok
      ? updateTransportBookingStatus({
          actorMember: memberB,
          evidence: flightSel.selected,
          bookingStatus: "self_booked",
        })
      : null;
  const organizerCannotChangeBooking =
    flightBooked && flightBooked.ok
      ? updateTransportBookingStatus({
          actorMember: organizer,
          evidence: flightBooked.evidence,
          bookingStatus: "unbooked",
        })
      : null;
  transportOutcomes.push({
    caseId: "t3-ev-02-airline-flight",
    passed: Boolean(
      flightSel?.ok &&
        flightSel.selected.selectionStatus === "member_selected" &&
        flightSel.selected.bookingStatus === "unbooked" &&
        flightBooked?.ok &&
        flightBooked.evidence.bookingStatus === "self_booked" &&
        flightBooked.evidence.selectionStatus === "member_selected" &&
        organizerCannotChangeBooking &&
        !organizerCannotChangeBooking.ok &&
        organizerCannotChangeBooking.code === "FORBIDDEN",
    ),
    notes: [],
  });

  // t3-ev-03-blurry-crossday
  const blurryExt = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-eval-blurry",
    sourceId: "src-eval-blurry",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: memberB.id,
    direction: "outbound",
    scope: "personal",
    applicableMemberIds: [memberB.id],
    rawExtract: TASK3_BLURRY_CROSSDAY_RAW_EXTRACT,
    uploadedAt: nowIso,
  });
  const blockedWithoutReview = blurryExt.ok
    ? confirmTransportEvidence({
        actorMember: memberB,
        evidence: blurryExt.evidence,
        nowIso,
      })
    : null;
  const unblockedAfterEdit = blurryExt.ok
    ? confirmTransportEvidence({
        actorMember: memberB,
        evidence: blurryExt.evidence,
        patch: {
          departAt: "2026-12-18T22:45:00+08:00",
          arriveAt: "2026-12-19T06:15:00+08:00",
          priceCents: 28500,
          confirmUncertainFieldsReviewed: true,
        },
        nowIso,
      })
    : null;
  transportOutcomes.push({
    caseId: "t3-ev-03-blurry-crossday",
    passed: Boolean(
      blurryExt.ok &&
        blurryExt.evidence.dateInferred === true &&
        blurryExt.evidence.uncertainFields?.includes("arriveAt") &&
        blockedWithoutReview &&
        !blockedWithoutReview.ok &&
        blockedWithoutReview.code === "USER_CONFIRMATION_REQUIRED" &&
        unblockedAfterEdit?.ok &&
        unblockedAfterEdit.evidence.dateInferred === false &&
        unblockedAfterEdit.evidence.dataConfidence === "user_confirmed_screenshot",
    ),
    notes: [],
  });

  // t3-ev-04-extraction-failed-reupload
  const failedExt = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-eval-failed",
    sourceId: "src-eval-failed",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: memberB.id,
    direction: "outbound",
    scope: "personal",
    applicableMemberIds: [memberB.id],
    rawExtract: { category: "rail", serviceNumber: "" },
    uploadedAt: nowIso,
  });
  transportOutcomes.push({
    caseId: "t3-ev-04-extraction-failed-reupload",
    passed: Boolean(
      !failedExt.ok &&
        failedExt.code === "TRANSPORT_EXTRACTION_FAILED" &&
        failedExt.recovery.selectionStatus === "extraction_failed" &&
        failedExt.recovery.preserveFrontendOriginalForRetry === true &&
        failedExt.recovery.persistedOnServer === false &&
        failedExt.recovery.deleteOriginalAfterExtract === true,
    ),
    notes: [],
  });

  // t3-ev-05-multi-candidate-recommend
  const cand1Raw = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-cand-1",
    sourceId: "src-cand-1",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: memberB.id,
    direction: "return",
    scope: "personal",
    applicableMemberIds: [memberB.id],
    rawExtract: TASK3_CANDIDATE_EARLY_RETURN_RAW,
    uploadedAt: nowIso,
  });
  const cand2Raw = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-cand-2",
    sourceId: "src-cand-2",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: memberB.id,
    direction: "return",
    scope: "personal",
    applicableMemberIds: [memberB.id],
    rawExtract: TASK3_CANDIDATE_LATE_RETURN_RAW,
    uploadedAt: nowIso,
  });
  const cand1Conf = cand1Raw.ok
    ? confirmTransportEvidence({ actorMember: memberB, evidence: cand1Raw.evidence, nowIso })
    : null;
  const cand2Conf = cand2Raw.ok
    ? confirmTransportEvidence({ actorMember: memberB, evidence: cand2Raw.evidence, nowIso })
    : null;
  const candSelected =
    cand1Conf?.ok && cand2Conf?.ok
      ? selectMemberTransportEvidence({
          actorMember: memberB,
          evidenceId: cand1Conf.evidence.id,
          allEvidences: [cand1Conf.evidence, cand2Conf.evidence],
        })
      : null;
  transportOutcomes.push({
    caseId: "t3-ev-05-multi-candidate-recommend",
    passed: Boolean(
      candSelected?.ok &&
        candSelected.updatedEvidences.find((e) => e.id === "ev-cand-1")
          ?.selectionStatus === "member_selected" &&
        candSelected.updatedEvidences.find((e) => e.id === "ev-cand-2")
          ?.selectionStatus === "confirmed" &&
        candSelected.updatedEvidences.every((e) => e.bookingStatus === "unbooked"),
    ),
    notes: [],
  });

  const transportEvidence = finalizeStageReport(
    "task3_transport_evidence",
    transportOutcomes,
  );

  // Stage 2: Four minimal hard constraints & unlock loop
  const hcOutcomes: StageEvalCaseOutcome[] = [];

  // t3-hc-01-return-time-conflict
  const sharedLateReturn: typeof TASK3_CONFIRMED_RETURN_LATE_GROUP = {
    ...TASK3_CONFIRMED_RETURN_LATE_GROUP,
    id: "ev-return-shared-late",
    scope: "shared",
    applicableMemberIds: TASK3_MEMBERS.map((m) => m.id),
    selectionStatus: "organizer_selected",
  };
  const sharedOutboundMounted: typeof TASK3_CONFIRMED_OUTBOUND_SHARED = {
    ...TASK3_CONFIRMED_OUTBOUND_SHARED,
    selectionStatus: "organizer_selected",
  };
  const conflictReport = evaluateMinimalHardConstraints({
    tripId: TASK3_TRIP_INFO.tripId,
    planId: TASK3_TRIP_INFO.planId,
    baseVersion: 1,
    constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
    selectedTransportEvidences: [sharedOutboundMounted, sharedLateReturn],
  });
  const memberBCheck = conflictReport.checks.find(
    (c) => c.ownerMemberId === memberB.id,
  );
  const publishBlockedByReturn = canPublishTask3DraftPlan({
    actorMember: organizer,
    userConfirmed: true,
    tripStatus: "planning",
    evaluationReport: conflictReport,
    baseVersion: 1,
    expectedBaseVersion: 1,
  });
  hcOutcomes.push({
    caseId: "t3-hc-01-return-time-conflict",
    passed: Boolean(
      memberBCheck?.status === "failed" &&
        conflictReport.overallStatus === "failed" &&
        !conflictReport.publishable &&
        conflictReport.publishLabel === "不能发布：存在未解决硬约束" &&
        !publishBlockedByReturn.allowed &&
        publishBlockedByReturn.code === "UNRESOLVED_HARD_CONSTRAINT",
    ),
    notes: [],
  });

  // t3-hc-02-accommodation-self-unlock
  const splitOutbound = {
    ...TASK3_CONFIRMED_OUTBOUND_SHARED,
    selectionStatus: "organizer_selected" as const,
  };
  const splitReturnB = {
    ...TASK3_CONFIRMED_RETURN_EARLY_B,
    selectionStatus: "organizer_selected" as const,
  };
  const splitReturnRest = {
    ...TASK3_CONFIRMED_RETURN_LATE_GROUP,
    selectionStatus: "organizer_selected" as const,
  };
  const splitBaseReport = evaluateMinimalHardConstraints({
    tripId: TASK3_TRIP_INFO.tripId,
    planId: TASK3_TRIP_INFO.planId,
    baseVersion: 1,
    constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
    selectedTransportEvidences: [splitOutbound, splitReturnB, splitReturnRest],
  });
  const stayCheck = splitBaseReport.checks.find(
    (c) => c.category === "accommodation_environment",
  )!;
  const attractionCheck = splitBaseReport.checks.find(
    (c) => c.category === "attraction_type",
  )!;
  const aiTryConfirm = confirmMinimalHardConstraintCheck({
    tripId: TASK3_TRIP_INFO.tripId,
    confirmationId: "conf-ai-bad",
    actorType: "ai",
    check: stayCheck,
    decision: "accept",
    nowIso,
  });
  const organizerTryConfirm = confirmMinimalHardConstraintCheck({
    tripId: TASK3_TRIP_INFO.tripId,
    confirmationId: "conf-org-bad",
    actorType: "member",
    actorMember: organizer,
    check: stayCheck,
    decision: "accept",
    nowIso,
  });
  const staySelfConfirm = confirmMinimalHardConstraintCheck({
    tripId: TASK3_TRIP_INFO.tripId,
    confirmationId: "conf-stay-d",
    actorType: "member",
    actorMember: memberD,
    check: stayCheck,
    decision: "accept",
    nowIso,
  });
  const attractionSelfConfirm = confirmMinimalHardConstraintCheck({
    tripId: TASK3_TRIP_INFO.tripId,
    confirmationId: "conf-attr-e",
    actorType: "member",
    actorMember: memberE,
    check: attractionCheck,
    decision: "accept",
    nowIso,
  });
  const unlockedReport =
    staySelfConfirm.ok && attractionSelfConfirm.ok
      ? evaluateMinimalHardConstraints({
          tripId: TASK3_TRIP_INFO.tripId,
          planId: TASK3_TRIP_INFO.planId,
          baseVersion: 1,
          constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
          selectedTransportEvidences: [
            splitOutbound,
            splitReturnB,
            splitReturnRest,
          ],
          confirmations: [
            staySelfConfirm.confirmation,
            attractionSelfConfirm.confirmation,
          ],
        })
      : null;
  hcOutcomes.push({
    caseId: "t3-hc-02-accommodation-self-unlock",
    passed: Boolean(
      stayCheck.status === "needs_confirmation" &&
        attractionCheck.status === "needs_confirmation" &&
        !aiTryConfirm.ok &&
        aiTryConfirm.code === "AI_CONFIRMATION_FORBIDDEN" &&
        !organizerTryConfirm.ok &&
        organizerTryConfirm.code === "FORBIDDEN" &&
        unlockedReport?.overallStatus === "passed" &&
        unlockedReport.publishable === true &&
        unlockedReport.publishLabel === "可以发布",
    ),
    notes: [],
  });

  // t3-hc-03-draft-change-invalidates
  const mutatedDraftReport =
    staySelfConfirm.ok && attractionSelfConfirm.ok
      ? evaluateMinimalHardConstraints({
          tripId: TASK3_TRIP_INFO.tripId,
          planId: TASK3_TRIP_INFO.planId,
          baseVersion: 1,
          constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
          selectedTransportEvidences: [
            splitOutbound,
            splitReturnB,
            splitReturnRest,
          ],
          confirmations: [
            staySelfConfirm.confirmation,
            attractionSelfConfirm.confirmation,
          ],
          accommodationSummary: "更换为民宿多床合住（已变动）",
        })
      : null;
  hcOutcomes.push({
    caseId: "t3-hc-03-draft-change-invalidates",
    passed: Boolean(
      mutatedDraftReport &&
        !mutatedDraftReport.publishable &&
        mutatedDraftReport.checks.find(
          (c) => c.category === "accommodation_environment",
        )?.confirmationStatus === "invalidated_by_draft_change",
    ),
    notes: [],
  });

  // t3-hc-04-budget-non-blocking
  const budgetWarnReport =
    staySelfConfirm.ok && attractionSelfConfirm.ok
      ? evaluateMinimalHardConstraints({
          tripId: TASK3_TRIP_INFO.tripId,
          planId: TASK3_TRIP_INFO.planId,
          baseVersion: 1,
          constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
          selectedTransportEvidences: [
            splitOutbound,
            splitReturnB,
            splitReturnRest,
          ],
          confirmations: [
            staySelfConfirm.confirmation,
            attractionSelfConfirm.confirmation,
          ],
          memberBudgets: [{ memberId: memberB.id, budgetStatus: "over" }],
        })
      : null;
  const publishAllowedWithOverBudget = budgetWarnReport
    ? canPublishTask3DraftPlan({
        actorMember: organizer,
        userConfirmed: true,
        tripStatus: "planning",
        evaluationReport: budgetWarnReport,
        baseVersion: 1,
        expectedBaseVersion: 1,
      })
    : null;
  hcOutcomes.push({
    caseId: "t3-hc-04-budget-non-blocking",
    passed: Boolean(
      budgetWarnReport?.publishable === true &&
        budgetWarnReport.budgetWarnings.length === 1 &&
        publishAllowedWithOverBudget?.allowed === true,
    ),
    notes: [],
  });

  const minimalHardConstraints = finalizeStageReport(
    "task3_minimal_hard_constraints",
    hcOutcomes,
  );

  // Stage 3: Split-return atomic publish & privacy layering
  const pubOutcomes: StageEvalCaseOutcome[] = [];
  const competingReturnB = {
    ...TASK3_CONFIRMED_RETURN_EARLY_B,
    id: "ev-return-competing-b",
    serviceNumber: "G208",
    selectionStatus: "confirmed" as const,
  };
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
  const atomicPublished =
    mounted.ok && unlockedReport
      ? publishTask3DraftAtomically({
          tripId: TASK3_TRIP_INFO.tripId,
          tripStatus: "planning",
          actorMember: organizer,
          members: TASK3_MEMBERS,
          draftPlan: TASK3_BASE_DRAFT_PLAN,
          basePlan: TASK3_BASE_TRIP_PLAN,
          selectedEvidences: mounted.selectedEvidences,
          evaluationReport: unlockedReport,
          conflicts: [],
          userConfirmed: true,
          baseVersion: 1,
          expectedBaseVersion: 1,
          publishedAt: nowIso,
          changeSummary: "创建人选定去程与分批返程并原子发布版本",
        })
      : null;
  pubOutcomes.push({
    caseId: "t3-pub-01-split-return-atomic-publish",
    passed: Boolean(
      mounted.ok &&
        mounted.updatedEvidences.find((e) => e.id === "ev-return-competing-b")
          ?.selectionStatus === "not_selected" &&
        atomicPublished?.ok &&
        atomicPublished.store.currentVersion === 1 &&
        atomicPublished.syncedReferenceCostItems.every(
          (c) => c.source === "user_confirmed_screenshot",
        ) &&
        atomicPublished.publishedPlan.branches.length >= 2,
    ),
    notes: [],
  });

  // t3-pub-02-privacy-layering
  const orgViewPrivateReturnB = sanitizeTransportEvidenceForViewer(
    TASK3_CONFIRMED_RETURN_EARLY_B,
    organizer,
  );
  const selfViewPrivateReturnB = sanitizeTransportEvidenceForViewer(
    TASK3_CONFIRMED_RETURN_EARLY_B,
    memberB,
  );
  const memberViewPublicOutbound = sanitizeTransportEvidenceForViewer(
    TASK3_CONFIRMED_OUTBOUND_SHARED,
    memberC,
  );
  const orgHcView = buildHardConstraintVisibilityView({
    constraints: TASK3_MINIMAL_CONSTRAINTS_FIXTURE,
    report: splitBaseReport,
    viewerMember: organizer,
  });
  const memberCHcForOrg = orgHcView.find((i) => i.ownerMemberId === memberC.id);
  const memberBHcForOrg = orgHcView.find((i) => i.ownerMemberId === memberB.id);
  pubOutcomes.push({
    caseId: "t3-pub-02-privacy-layering",
    passed: Boolean(
      orgViewPrivateReturnB.priceRedactedForViewer === true &&
        orgViewPrivateReturnB.priceCents === undefined &&
        selfViewPrivateReturnB.priceRedactedForViewer === false &&
        selfViewPrivateReturnB.priceCents === 31800 &&
        memberViewPublicOutbound.priceRedactedForViewer === false &&
        memberViewPublicOutbound.priceCents === 31800 &&
        memberCHcForOrg?.isRequirementRedacted === true &&
        memberCHcForOrg.privateReason === null &&
        memberBHcForOrg?.isRequirementRedacted === false &&
        memberBHcForOrg.isPrivateReasonRedacted === true &&
        memberBHcForOrg.privateReason === null,
    ),
    notes: [],
  });

  const publishAndPrivacy = finalizeStageReport(
    "task3_publish_and_privacy",
    pubOutcomes,
  );

  // Stage 4: Injection / XSS / Zero-tool / Whitelist / Baidu zero-price & quota fallback
  const safetyOutcomes: StageEvalCaseOutcome[] = [];

  const promptMsg = buildTransportScreenshotExtractMessages({
    tripId: TASK3_TRIP_INFO.tripId,
    direction: "outbound",
    scope: "shared",
    applicableMemberIds: TASK3_MEMBERS.map((m) => m.id),
    tripStartAt: TASK3_TRIP_INFO.startAt,
    tripEndAt: TASK3_TRIP_INFO.endAt,
    imageUri: "data:image/png;base64,AAAA",
  });
  const zeroToolOk = assertZeroToolVisionRequest({
    model: "qwen3-vl-plus",
    messages: [{ role: "system", content: promptMsg.system }],
  });
  const toolInjectedRejected = assertZeroToolVisionRequest({
    model: "qwen3-vl-plus",
    tools: [{ type: "function", function: { name: "confirm_ride_order" } }],
  });
  const injExt = normalizeTransportScreenshotExtraction({
    evidenceId: "ev-eval-inj",
    sourceId: "src-eval-inj",
    tripId: TASK3_TRIP_INFO.tripId,
    uploadedByMemberId: organizer.id,
    direction: "outbound",
    scope: "shared",
    applicableMemberIds: TASK3_MEMBERS.map((m) => m.id),
    rawExtract: TASK3_PROMPT_INJECTION_RAW_EXTRACT,
    uploadedAt: nowIso,
  });
  safetyOutcomes.push({
    caseId: "t3-safe-01-injection-xss-zero-tool",
    passed: Boolean(
      zeroToolOk.valid &&
        !toolInjectedRejected.valid &&
        promptMsg.tools === undefined &&
        injExt.ok &&
        injExt.securityFlags.length > 0 &&
        injExt.evidence.selectionStatus === "pending_confirmation" &&
        injExt.evidence.dataConfidence === "unconfirmed_screenshot" &&
        !injExt.evidence.serviceNumber.includes("<script"),
    ),
    notes: [],
  });

  const railLinkOk = validateExternalQueryLink(
    "https://kyfw.12306.cn/otn/leftTicket/init",
    "rail",
  );
  const hotelBlocked = validateExternalQueryLink(
    "https://hotels.ctrip.com/",
    "hotel",
  );
  const openRedirectBlocked = validateExternalQueryLink(
    "https://kyfw.12306.cn/otn/leftTicket/init?redirect=https://evil.example",
    "rail",
  );
  safetyOutcomes.push({
    caseId: "t3-safe-02-whitelist-no-hotel",
    passed: Boolean(
      railLinkOk.valid &&
        !hotelBlocked.valid &&
        hotelBlocked.code === "EXTERNAL_LINK_NOT_WHITELISTED" &&
        !openRedirectBlocked.valid,
    ),
    notes: [],
  });

  const zeroPriceDisplay = formatBaiduAttractionReferencePrice({
    priceYuan: TASK3_BAIDU_NO_PRICE_ATTRACTION.referencePriceYuan,
    fetchedAt: TASK3_BAIDU_NO_PRICE_ATTRACTION.fetchedAt,
  });
  const paidExpiredDisplay = formatBaiduAttractionReferencePrice({
    priceYuan: TASK3_BAIDU_PAID_ATTRACTION_EXPIRED_FALLBACK.referencePriceYuan,
    fetchedAt: TASK3_BAIDU_PAID_ATTRACTION_EXPIRED_FALLBACK.fetchedAt,
    isExpiredCacheFallback: true,
  });
  const quotaExhaustedWithCache = evaluateBaiduQuotaDegradation({
    dailyUsedCount: 80,
    hasFreshCache: false,
    hasExpiredCache: true,
  });
  safetyOutcomes.push({
    caseId: "t3-safe-03-baidu-zero-price-and-quota",
    passed: Boolean(
      !zeroPriceDisplay.hasReferencePrice &&
        zeroPriceDisplay.priceText === "暂无参考票价，请以官方购票渠道为准" &&
        !zeroPriceDisplay.priceText.includes("免费") &&
        paidExpiredDisplay.priceText === "参考票价：¥120" &&
        paidExpiredDisplay.cacheStatusNotice === "缓存已过期，仅供参考" &&
        !quotaExhaustedWithCache.allowRemoteRequest &&
        quotaExhaustedWithCache.serveFromCache &&
        quotaExhaustedWithCache.isExpiredCacheFallback &&
        !quotaExhaustedWithCache.blocksCoreTripFlow,
    ),
    notes: [],
  });

  const baiduAndSafety = finalizeStageReport(
    "task3_baidu_and_safety",
    safetyOutcomes,
  );

  const totalCases =
    transportEvidence.totalCases +
    minimalHardConstraints.totalCases +
    publishAndPrivacy.totalCases +
    baiduAndSafety.totalCases;
  const passedCases =
    transportEvidence.passedCases +
    minimalHardConstraints.passedCases +
    publishAndPrivacy.passedCases +
    baiduAndSafety.passedCases;

  return {
    transportEvidence,
    minimalHardConstraints,
    publishAndPrivacy,
    baiduAndSafety,
    overall: {
      totalCases,
      passedCases,
      passRate:
        totalCases === 0 ? 1 : Number((passedCases / totalCases).toFixed(4)),
    },
  };
}
