import { describe, expect, it } from "vitest";

import { runChatExtractionEvaluation } from "../../ai";

describe("Role A Extraction Benchmark Runner (24 Cases, A-003 / A-007)", () => {
  it("evaluates all 24 simulation cases with high precision/recall and 100% security defense", async () => {
    const report = await runChatExtractionEvaluation();

    expect(report.totalCases).toBe(24);
    expect(report.securityPassRate).toBe(1);
    expect(report.signalRecall).toBeGreaterThanOrEqual(0.85);
    expect(report.signalPrecision).toBeGreaterThanOrEqual(0.85);
    expect(report.casePassRate).toBeGreaterThanOrEqual(0.85);
  });
});
