import { describe, expect, it } from "vitest";

import { runTask2EvaluationSuite } from "../../ai";

describe("Role A Task 2 Evaluation Runner (A2-05)", () => {
  it("passes all >=10 material, >=5 finalization, >=3 live-change, and safety regression cases", async () => {
    const report = await runTask2EvaluationSuite();

    expect(report.materialWriteback.totalCases).toBeGreaterThanOrEqual(10);
    expect(report.planFinalization.totalCases).toBeGreaterThanOrEqual(5);
    expect(report.liveChanges.totalCases).toBeGreaterThanOrEqual(3);
    expect(report.safetyRegression.totalCases).toBeGreaterThanOrEqual(4);

    expect(report.materialWriteback.passRate).toBe(1);
    expect(report.planFinalization.passRate).toBe(1);
    expect(report.liveChanges.passRate).toBe(1);
    expect(report.safetyRegression.passRate).toBe(1);

    expect(report.overall.totalCases).toBe(25);
    expect(report.overall.passedCases).toBe(25);
    expect(report.overall.passRate).toBe(1);
  });
});
