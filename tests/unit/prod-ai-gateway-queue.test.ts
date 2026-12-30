import { beforeEach, describe, expect, it } from "vitest";

import {
  callLlmWithFailover,
  estimateCostCny,
  isProviderCircuitOpen,
  recordProviderFailure,
  resetAiGatewayCircuitsForTests,
  type LlmProviderEndpoint,
} from "@/lib/ai/gateway";
import { buildBullMqConnectionOptions, isQueueAvailable } from "@/lib/infra/queue";

describe("AI multi-provider failover gateway & BullMQ queue config", () => {
  beforeEach(() => {
    resetAiGatewayCircuitsForTests();
    delete process.env.REDIS_URL;
  });

  it("fails over from primary provider to backup on 500 error", async () => {
    const providers: LlmProviderEndpoint[] = [
      {
        id: "primary",
        baseUrl: "https://primary.example/v1",
        apiKey: "k1",
        model: "deepseek-chat",
        inputCostPer1kCny: 0.002,
        outputCostPer1kCny: 0.008,
      },
      {
        id: "backup",
        baseUrl: "https://backup.example/v1",
        apiKey: "k2",
        model: "qwen-plus",
        inputCostPer1kCny: 0.004,
        outputCostPer1kCny: 0.012,
      },
    ];

    const calls: string[] = [];
    const result = await callLlmWithFailover({
      traceName: "test-failover",
      providers,
      body: { messages: [] },
      fetchFn: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("primary")) {
          return new Response("upstream error", { status: 500 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    });

    expect(calls).toHaveLength(2);
    expect(result.usedFallback).toBe(true);
    expect(result.provider.id).toBe("backup");
    expect(estimateCostCny(providers[0]!, 1000, 500)).toBe(0.006);
  });

  it("opens circuit breaker after consecutive failures", () => {
    for (let i = 0; i < 5; i += 1) {
      recordProviderFailure("flaky", 1000);
    }
    expect(isProviderCircuitOpen("flaky", 2000)).toBe(true);
    expect(isProviderCircuitOpen("flaky", 70_000)).toBe(false);
  });

  it("parses REDIS_URL into BullMQ connection options", () => {
    expect(isQueueAvailable()).toBe(false);
    process.env.REDIS_URL = "redis://:secret@127.0.0.1:6380/2";
    expect(isQueueAvailable()).toBe(true);
    expect(buildBullMqConnectionOptions()).toEqual({
      host: "127.0.0.1",
      port: 6380,
      password: "secret",
      db: 2,
      maxRetriesPerRequest: null,
    });
  });
});
