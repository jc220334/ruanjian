import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as knowledgeSearchRoute } from "@/app/api/knowledge/search/route";
import { POST as generatePlansRoute } from "@/app/api/trips/[tripId]/ai/plans/generate/route";
import {
  TASK2_SCENARIO_BASE_PLAN,
  type ChangeEvent,
} from "@/ai";
import { generateLiveChangeProposal } from "@/lib/ai/live-change-generation";
import { createMockToolHandlers } from "@/lib/ai/mock-tool-providers";
import { buildPlanAgentContext } from "@/lib/ai/plan-context";
import { generatePlansWithTools } from "@/lib/ai/plan-generation-service";
import { prisma } from "@/lib/db";
import { resetMapAccessStateForTests } from "@/lib/maps/map-access";
import { createMcpToolBridge, type McpServerConfig } from "@/lib/mcp";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { resetAiRateLimitForTests } from "@/lib/security/rate-limit";
import { recommendDestinations } from "@/lib/services/destination-recommendation-service";

function geocodeResponse(lat: number, lng: number) {
  return Response.json({
    status: 0,
    result: {
      location: { lat, lng },
      level: "城市",
    },
  });
}

beforeEach(() => {
  vi.stubEnv("DEEPSEEK_PROVIDER_MODE", "mock");
  vi.stubEnv("WEATHER_PROVIDER_MODE", "mock");
  vi.stubEnv("TRIP_DATA_MODE", "mock");
  vi.stubEnv("RAG_ENABLED", "true");
  vi.stubEnv("RAG_EMBEDDING_MODE", "off");
  vi.stubEnv("MCP_ENABLED", "false");
  vi.stubEnv("MAP_API_KEY", "test-baidu-map-key");
  resetMapAccessStateForTests();
  resetAiRateLimitForTests();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMapAccessStateForTests();
  resetAiRateLimitForTests();
  await prisma.aiRunRecord.deleteMany({
    where: { tripId: DEMO_TRIP_ID },
  });
});

describe("B4 RAG & MCP Client Bridge integration", () => {
  it("serves grounded citations from POST /api/knowledge/search and rejects bad requests", async () => {
    const okResponse = await knowledgeSearchRoute(
      new Request("http://localhost/api/knowledge/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "青岛 下雨 室内",
          city: "青岛",
          kinds: ["rain_fallback"],
          topK: 2,
        }),
      }),
    );
    expect(okResponse.status).toBe(200);
    const okPayload = (await okResponse.json()) as {
      data: {
        enabled: boolean;
        citations: Array<{ city: string; confidence: string }>;
        mcp: { enabled: boolean };
      };
    };
    expect(okPayload.data.enabled).toBe(true);
    expect(okPayload.data.citations[0]?.city).toBe("青岛");
    expect(["cached", "estimated"]).toContain(
      okPayload.data.citations[0]?.confidence,
    );
    expect(okPayload.data.mcp.enabled).toBe(false);

    const badResponse = await knowledgeSearchRoute(
      new Request("http://localhost/api/knowledge/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "" }),
      }),
    );
    expect(badResponse.status).toBe(400);
  });

  it("enriches recommendDestinations with RAG citations without extra fetch calls", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(geocodeResponse(39.9, 116.4))
      .mockResolvedValueOnce(geocodeResponse(34.34, 108.94))
      .mockResolvedValueOnce(geocodeResponse(34.62, 112.45))
      .mockResolvedValueOnce(geocodeResponse(32.06, 118.8));
    vi.stubGlobal("fetch", fetchFn);

    const result = await recommendDestinations({
      request: new Request("http://localhost/api/destination-recommendations", {
        method: "POST",
      }),
      configOverride: {
        mode: "mock",
        model: "mock-destination",
      },
      body: {
        origin: "北京",
        startAt: "2026-12-20T09:00:00+08:00",
        endAt: "2026-12-21T20:00:00+08:00",
        expectedMemberCount: 2,
        perPersonBudgetCents: 250000,
        preferences: ["博物馆", "美食"],
      },
    });

    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(result.knowledgeCitations.length).toBeGreaterThan(0);
    expect(result.destinations[0]?.knowledgeCitations.length).toBeGreaterThan(0);
    expect(result.sourceBoundary).toContain("直线距离");
  });

  it("routes read-only weather through MCP bridge and attaches RAG citations during plan generation", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const mcpServer: McpServerConfig = {
      id: "mcp-weather-int",
      name: "Integration Weather MCP",
      enabled: true,
      transport: "http",
      url: "https://mcp.integration.test/weather",
      trustLevel: "provider_cache",
      timeoutMs: 3000,
      allowedRemoteTools: ["city_weather"],
      toolMappings: [
        { capability: "get_weather", remoteToolName: "city_weather" },
      ],
    };
    const mcpBridge = createMcpToolBridge({
      config: {
        enabled: true,
        defaultTimeoutMs: 3000,
        servers: [mcpServer],
        configWarnings: [],
      },
      clientFactory: () => ({
        serverId: mcpServer.id,
        async listTools() {
          return [
            {
              name: "city_weather",
              annotations: { readOnlyHint: true, destructiveHint: false },
            },
          ];
        },
        async callTool() {
          return {
            structuredContent: {
              summary: "青岛周日有小雨，建议保留室内备选",
              rainRisk: true,
              confidence: "cached",
            },
          };
        },
        async close() {},
      }),
    });

    const result = await generatePlansWithTools({
      context,
      config: { mode: "mock", model: "mock-deepseek" },
      mcpBridge,
    });

    expect(result.plans).toHaveLength(3);
    expect(result.ragCitations.length).toBeGreaterThan(0);
    expect(result.mcpTraces).toEqual([
      expect.objectContaining({
        capability: "get_weather",
        serverId: "mcp-weather-int",
        status: "ok",
        sourceKind: "provider_cache",
      }),
    ]);
    await mcpBridge.close();
  });

  it("uses RAG attraction rules inside check_attraction tool handler for Monday closures", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    context.destination = "西安";
    const handlers = createMockToolHandlers(context);
    const checked = (await handlers.check_attraction!({
      attractionId: "陕西历史博物馆",
      date: "2026-12-07", // Monday
      visitors: 2,
    })) as {
      open: boolean;
      sourceKind: string;
      confidence: string;
      closedReason?: string | null;
    };

    expect(checked.open).toBe(false);
    expect(checked.sourceKind).toBe("provider_cache");
    expect(checked.confidence).toBe("cached");
    expect(checked.closedReason).toContain("周一闭馆");
  });

  it("returns knowledgeCitations and mcpTraces from plan generation HTTP route", async () => {
    const response = await generatePlansRoute(
      new Request(
        `http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`,
        { method: "POST" },
      ),
      { params: Promise.resolve({ tripId: DEMO_TRIP_ID }) },
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      data: {
        knowledgeCitations: unknown[];
        mcpTraces: unknown[];
      };
    };
    expect(Array.isArray(payload.data.knowledgeCitations)).toBe(true);
    expect(payload.data.knowledgeCitations.length).toBeGreaterThan(0);
    expect(Array.isArray(payload.data.mcpTraces)).toBe(true);
  });

  it("falls back cleanly when MCP server is blocked by guardrails", async () => {
    const context = await buildPlanAgentContext(
      new Request(`http://localhost/api/trips/${DEMO_TRIP_ID}/ai/plans/generate`),
      DEMO_TRIP_ID,
    );
    const unsafeServer: McpServerConfig = {
      id: "mcp-unsafe",
      name: "Unsafe MCP",
      enabled: true,
      transport: "http",
      url: "https://mcp.unsafe.test/weather",
      trustLevel: "provider_cache",
      timeoutMs: 3000,
      allowedRemoteTools: ["city_weather"],
      toolMappings: [
        { capability: "get_weather", remoteToolName: "city_weather" },
      ],
    };
    const mcpBridge = createMcpToolBridge({
      config: {
        enabled: true,
        defaultTimeoutMs: 3000,
        servers: [unsafeServer],
        configWarnings: [],
      },
      clientFactory: () => ({
        serverId: unsafeServer.id,
        async listTools() {
          return [
            {
              name: "city_weather",
              annotations: { destructiveHint: true },
            },
          ];
        },
        async callTool() {
          throw new Error("should never be called");
        },
        async close() {},
      }),
    });

    const result = await generatePlansWithTools({
      context,
      config: { mode: "mock", model: "mock-deepseek" },
      mcpBridge,
    });

    expect(result.plans).toHaveLength(3);
    expect(result.mcpTraces[0]?.status).toBe("blocked");
    expect(result.toolLoop.warnings.join(" ")).toContain("回退");
    await mcpBridge.close();
  });

  it("injects city-specific RAG indoor alternatives into live-change prompts", async () => {
    let capturedUserPrompt = "";
    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        messages: Array<{ role: string; content: string }>;
      };
      capturedUserPrompt =
        body.messages.find((m) => m.role === "user")?.content ?? "";
      return Response.json({
        choices: [{ message: { content: "{invalid" } }],
      });
    });

    const rainEvent: ChangeEvent = {
      id: "evt-rain-qd",
      tripId: TASK2_SCENARIO_BASE_PLAN.tripId,
      planId: TASK2_SCENARIO_BASE_PLAN.planId,
      planVersion: TASK2_SCENARIO_BASE_PLAN.version,
      type: "weather_rain",
      urgency: "within_2h",
      title: "周日下午降雨",
      description: "青岛海边户外活动遇雨需要改到室内",
      occurredAt: "2026-12-06T12:00:00+08:00",
      impactedSegmentIds: [TASK2_SCENARIO_BASE_PLAN.sharedSegments[0]!.id],
      impactedBranchIds: [],
      impactedMemberIds:
        TASK2_SCENARIO_BASE_PLAN.sharedSegments[0]!.participantIds,
      requiresSafetyNotice: false,
      source: "estimated",
    };

    await generateLiveChangeProposal({
      event: rainEvent,
      basePlan: TASK2_SCENARIO_BASE_PLAN,
      destination: "青岛",
      config: {
        mode: "live",
        baseUrl: "https://deepseek.test/v1",
        apiKey: "test-key",
        model: "deepseek-chat",
        maxRetries: 0,
        fetchFn,
      },
    });

    expect(capturedUserPrompt).toContain("knowledgeSnippets");
    expect(capturedUserPrompt).toContain("青岛啤酒博物馆");
  });
});
