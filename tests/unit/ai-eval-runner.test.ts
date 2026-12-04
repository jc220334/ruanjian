import { describe, expect, it } from "vitest";

import {
  runChatExtractionEvaluation,
  runFullAiEvaluationSuite,
} from "../../ai";

describe("Role A Benchmark Runner (A-003 / A-004 / A-005 / A-006 / A-007 / A-008)", () => {
  it("evaluates all 24 simulation cases with high precision/recall and 100% security defense", async () => {
    const report = await runChatExtractionEvaluation();

    expect(report.totalCases).toBe(24);
    expect(report.securityPassRate).toBe(1);
    expect(report.signalRecall).toBeGreaterThanOrEqual(0.85);
    expect(report.signalPrecision).toBeGreaterThanOrEqual(0.85);
    expect(report.casePassRate).toBeGreaterThanOrEqual(0.85);
  });

  it("passes full 5-stage AI & rules regression suite across 45 benchmark cases", async () => {
    const suite = await runFullAiEvaluationSuite();

    expect(suite.chatExtraction.totalCases).toBe(24);
    expect(suite.chatExtraction.casePassRate).toBeGreaterThanOrEqual(0.95);
    expect(suite.chatExtraction.securityPassRate).toBe(1);
    expect(suite.visionExtraction.passRate).toBe(1);
    expect(suite.conflictAndBudget.passRate).toBe(1);
    expect(suite.threePlanGeneration.passRate).toBe(1);
    expect(suite.guardrailsAndLiveChange.passRate).toBe(1);

    expect(suite.overall.totalCases).toBe(45);
    expect(suite.overall.passedCases).toBeGreaterThanOrEqual(44);
    expect(suite.overall.passRate).toBeGreaterThanOrEqual(0.95);
  });
});
