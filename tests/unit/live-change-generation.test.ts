import { describe, expect, it, vi } from "vitest";

import {
  TASK2_DELAY_CHANGE_EVENT,
  TASK2_DELAY_CHANGE_PROPOSAL,
  TASK2_SCENARIO_BASE_PLAN,
} from "@/ai";
import { generateLiveChangeProposal } from "@/lib/ai/live-change-generation";

function completion(content: string): Response {
  return Response.json({
    choices: [{ message: { content } }],
    usage: {
      prompt_tokens: 10,
      completion_tokens: 10,
      total_tokens: 20,
    },
  });
}

describe("B2-07 DeepSeek live-change proposal", () => {
  it("validates and normalizes a DeepSeek proposal", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      completion(JSON.stringify(TASK2_DELAY_CHANGE_PROPOSAL)),
    );
    const result = await generateLiveChangeProposal({
      event: TASK2_DELAY_CHANGE_EVENT,
      basePlan: TASK2_SCENARIO_BASE_PLAN,
      config: {
        mode: "live",
        providerName: "deepseek-test",
        baseUrl: "https://deepseek.test/v1",
        apiKey: "test-key",
        model: "deepseek-chat",
        fetchFn,
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.providerMode).toBe("live");
    expect(result.proposal.eventId).toBe(TASK2_DELAY_CHANGE_EVENT.id);
    expect(result.proposal.proposedVersion).toBe(
      TASK2_DELAY_CHANGE_EVENT.planVersion + 1,
    );
    expect(result.proposal.options).toHaveLength(1);
    expect(result.proposal.options[0]?.requiresUserConfirmation).toBe(true);
  });

  it("falls back when DeepSeek is not live", async () => {
    const result = await generateLiveChangeProposal({
      event: TASK2_DELAY_CHANGE_EVENT,
      basePlan: TASK2_SCENARIO_BASE_PLAN,
      config: {
        mode: "mock",
        model: "mock",
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.providerMode).toBe("mock-fallback");
    }
  });
});
