import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as generatePlansRoute } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import { prisma } from "@/lib/db";
import { generatePlansWithTools } from "@/lib/ai/plan-generation-service";
import { buildPlanAgentContext } from "@/lib/ai/plan-context";
import { createMockToolHandlers } from "@/lib/ai/mock-tool-providers";
import { runToolLoop } from "@/lib/ai/tool-loop";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { demoPlans } from "@/lib/mock-data/five-person-trip";

function completion(
  message: Record<string, unknown>,
): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message }],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 10,
        total_tokens: 20,
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

beforeEach(() => {
  vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
  vi.stubEnv("WEATHER_PROVIDER_MODE", "mock");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await prisma.aiRunRecord.deleteMany({
    where: { tripId: DEMO_TRIP_ID },
  });
});

describe("B-004 DeepSeek tool loop", () => {
  it("exposes a validated plan generation endpoint", async () => {
    const response = await generatePlansRoute(
      new Request(
        `http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`,
        { method: "POST" },
      ),
      {
        params: Promise.resolve({ tripId: DEMO_TRIP_ID }),
      },
    );
    const payload = (await response.json()) as {
      data: {
        plans: unknown[];
        execution: { providerMode: string };
        toolObservations: unknown[];
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.plans).toHaveLength(3);
    expect(payload.data.execution.providerMode).toBe("mock");
    expect(payload.data.toolObservations.length).toBeGreaterThan(0);
  });

  it("generates three validated plans in mock mode using tool observations", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const result = await generatePlansWithTools({
      context,
      config: {
        mode: "mock",
        model: "mock-deepseek",
      },
    });

    expect(result.execution.providerMode).toBe("mock");
    expect(result.plans.map((plan) => plan.type).sort()).toEqual([
      "budget",
      "experience",
      "safe",
    ]);
    expect(result.aiRun.promptVersion).toMatch(/^a-plan-/);
    expect(
      result.plans.every(
        (plan) =>
          typeof plan.score?.totalScore === "number" &&
          typeof plan.recommendationRank === "number",
      ),
    ).toBe(true);
    expect(result.toolLoop.observations.map((item) => item.toolName)).toEqual(
      expect.arrayContaining([
        "get_weather",
        "search_transport",
        "search_hotels",
        "quote_ride",
      ]),
    );
    expect(result.aiRun.validation).toBe("passed");
  });

  it("rejects invalid three-plan lineup costs via validateThreePlanLineup and falls back", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const invalidLineup = demoPlans.map((plan) =>
      plan.type === "budget"
        ? { ...plan, estimatedTotalCostCents: 999999 }
        : plan,
    );
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(completion({ content: "工具已执行" }))
      .mockResolvedValue(
        completion({ content: JSON.stringify({ plans: invalidLineup }) }),
      );

    const result = await generatePlansWithTools({
      context,
      config: {
        mode: "live",
        baseUrl: "https://deepseek.test/v1",
        apiKey: "test-key",
        model: "deepseek-chat",
        maxRetries: 0,
        fetchFn,
      },
    });

    expect(result.execution.usedFallback).toBe(true);
    expect(result.plans).toHaveLength(3);
  });

  it("executes a live tool call and feeds the result back to the model", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        completion({
          content: null,
          tool_calls: [
            {
              id: "call_weather",
              type: "function",
              function: {
                name: "get_weather",
                arguments: JSON.stringify({
                  destination: "青岛",
                  startDate: "2026-12-05",
                  endDate: "2026-12-06",
                }),
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(completion({ content: "工具信息已获取" }))
      .mockResolvedValueOnce(
        completion({
          content: JSON.stringify({ plans: demoPlans }),
        }),
      );

    const result = await generatePlansWithTools({
      context,
      config: {
        mode: "live",
        providerName: "deepseek-test",
        baseUrl: "https://deepseek.test/v1",
        apiKey: "test-key",
        model: "deepseek-chat",
        fetchFn,
      },
    });

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(result.toolLoop.observations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ toolName: "get_weather" }),
      ]),
    );
    expect(result.execution.providerMode).toBe("live");
    expect(result.execution.usedFallback).toBe(false);
  });

  it("blocks human-confirmation actions attempted by the model", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const handlers = createMockToolHandlers(context);
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        completion({
          content: null,
          tool_calls: [
            {
              id: "call_forbidden",
              type: "function",
              function: {
                name: "confirm_ride_order",
                arguments: "{}",
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(completion({ content: "停止" }));

    const result = await runToolLoop({
      context,
      handlers,
      config: {
        mode: "live",
        baseUrl: "https://deepseek.test/v1",
        apiKey: "test-key",
        model: "deepseek-chat",
      },
      fetchFn,
    });

    expect(result.blockedToolCalls).toEqual([
      expect.objectContaining({
        toolName: "confirm_ride_order",
      }),
    ]);
  });

  it("falls back to mock plans when the live provider is unavailable", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("network down"));

    const result = await generatePlansWithTools({
      context,
      config: {
        mode: "live",
        baseUrl: "https://deepseek.test/v1",
        apiKey: "test-key",
        model: "deepseek-chat",
        fetchFn,
      },
    });

    expect(result.execution.providerMode).toBe("mock");
    expect(result.execution.usedFallback).toBe(true);
    expect(result.plans).toHaveLength(3);
    expect(result.toolLoop.warnings.join(" ")).toContain("降级");
  });
});
