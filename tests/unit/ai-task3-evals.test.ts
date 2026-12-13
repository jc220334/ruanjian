import { describe, expect, it } from "vitest";

import { runTask3EvaluationSuite } from "../../ai";

describe("Role A Task 3 Evaluation Runner (A3-03)", () => {
  it("passes all Task 3 acceptance scenarios across transport evidence, minimal hard constraints, publish/privacy, and Baidu/safety", () => {
    const report = runTask3EvaluationSuite();

    expect(report.transportEvidence.totalCases).toBe(5);
    expect(report.minimalHardConstraints.totalCases).toBe(4);
    expect(report.publishAndPrivacy.totalCases).toBe(2);
    expect(report.baiduAndSafety.totalCases).toBe(3);

    expect(report.transportEvidence.passRate).toBe(1);
    expect(report.minimalHardConstraints.passRate).toBe(1);
    expect(report.publishAndPrivacy.passRate).toBe(1);
    expect(report.baiduAndSafety.passRate).toBe(1);

    expect(report.overall.totalCases).toBe(14);
    expect(report.overall.passedCases).toBe(14);
    expect(report.overall.passRate).toBe(1);
  });
});
