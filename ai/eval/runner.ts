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
  applyConfirmedMaterialsToWorkspace,
  applyTask2LiveChangeWithPreservation,
  buildBudgetVisibilityView,
  buildMaterialExtractionFailureRecovery,
  canPublishFinalizedPlan,
  classifyBudgetRiskStatus,
  computeCostLedger,
  createConfirmationTokenService,
  detectDeterministicConflicts,
  detectScreenshotLiveInventoryViolation,
  enforceQuoteConfidenceGuard,
  finalizeCandidatePlan,
  isConflictResolved,
  rankDraftPlans,
  validateDataProvenance,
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
    | "task2_safety_regression";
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
