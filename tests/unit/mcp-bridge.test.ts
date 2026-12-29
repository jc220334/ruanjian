import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";

import {
  createMcpToolBridge,
  HttpMcpClient,
  isRemoteToolSafeReadOnly,
  normalizeMcpToolResult,
  readMcpBridgeConfigFromEnv,
  sanitizeArgsForMcp,
  StdioMcpClient,
  wrapToolHandlersWithMcpBridge,
  type McpServerConfig,
  type SpawnLike,
} from "@/lib/mcp";

const baseHttpServer: McpServerConfig = {
  id: "weather-http",
  name: "Weather HTTP MCP",
  enabled: true,
  transport: "http",
  url: "https://mcp.example.test/weather",
  trustLevel: "provider_cache",
  timeoutMs: 3000,
  allowedRemoteTools: ["get_city_weather"],
  toolMappings: [
    {
      capability: "get_weather",
      remoteToolName: "get_city_weather",
      argMap: {
        destination: "city",
        startDate: "start_date",
        endDate: "end_date",
      },
    },
  ],
};

describe("Guardrailed MCP Client Bridge", () => {
  it("performs Streamable HTTP JSON-RPC handshake with session propagation and SSE parsing", async () => {
    const seenMethods: string[] = [];
    const seenSessions: Array<string | null> = [];

    const fetchFn = vi.fn<typeof fetch>(async (_url, init) => {
      const headers = new Headers(init?.headers);
      seenSessions.push(headers.get("Mcp-Session-Id"));
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        id?: number;
        method: string;
      };
      seenMethods.push(body.method);

      if (body.method === "initialize") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { protocolVersion: "2025-03-26", capabilities: {} },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Mcp-Session-Id": "sess-123",
            },
          },
        );
      }
      if (body.method === "notifications/initialized") {
        return new Response(null, { status: 202 });
      }
      if (body.method === "tools/list") {
        return new Response(
          `event: message\ndata: ${JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              tools: [
                {
                  name: "get_city_weather",
                  annotations: { readOnlyHint: true, destructiveHint: false },
                },
              ],
            },
          })}\n\n`,
          {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          },
        );
      }
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            structuredContent: {
              summary: "青岛多云转小雨，6~11℃",
              rainRisk: true,
              confidence: "cached",
            },
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    });

    const client = new HttpMcpClient({ server: baseHttpServer, fetchFn });
    const tools = await client.listTools();
    expect(tools).toHaveLength(1);
    const result = await client.callTool("get_city_weather", { city: "青岛" });
    expect(result.structuredContent).toMatchObject({ rainRisk: true });
    expect(seenMethods).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/list",
      "tools/call",
    ]);
    expect(seenSessions.slice(1)).toEqual(["sess-123", "sess-123", "sess-123"]);
    await client.close();
  });

  it("exchanges newline-delimited JSON-RPC messages over Stdio with shell:false", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const fakeChild = Object.assign(new EventEmitter(), {
      stdin,
      stdout,
      stderr,
      killed: false,
      kill() {
        this.killed = true;
        return true;
      },
    });
    const spawnCalls: Array<{ shell: boolean; command: string }> = [];

    stdin.on("data", (chunk: Buffer) => {
      const lines = chunk
        .toString("utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      for (const line of lines) {
        const msg = JSON.parse(line) as { id?: number; method: string };
        if (msg.method === "initialize") {
          stdout.write(
            `${JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: {} })}\n`,
          );
        } else if (msg.method === "tools/list") {
          stdout.write(
            `${JSON.stringify({
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                tools: [
                  {
                    name: "lookup_weather",
                    annotations: { readOnlyHint: true },
                  },
                ],
              },
            })}\n`,
          );
        } else if (msg.method === "tools/call") {
          stdout.write(
            `${JSON.stringify({
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify({
                      summary: "青岛晴 4~10℃",
                      rainRisk: false,
                    }),
                  },
                ],
              },
            })}\n`,
          );
        }
      }
    });

    const spawnFn: SpawnLike = (command, _args, options) => {
      spawnCalls.push({ shell: options.shell, command });
      return fakeChild as unknown as ReturnType<SpawnLike>;
    };

    const stdioServer: McpServerConfig = {
      id: "weather-stdio",
      name: "Stdio Weather",
      enabled: true,
      transport: "stdio",
      command: "node",
      args: ["mock-mcp.mjs"],
      trustLevel: "provider_cache",
      timeoutMs: 2000,
      allowedRemoteTools: ["lookup_weather"],
      toolMappings: [
        { capability: "get_weather", remoteToolName: "lookup_weather" },
      ],
    };

    const client = new StdioMcpClient({ server: stdioServer, spawnFn });
    const tools = await client.listTools();
    expect(tools[0]?.name).toBe("lookup_weather");
    const called = await client.callTool("lookup_weather", { destination: "青岛" });
    expect(called.content?.[0]?.text).toContain("青岛晴");
    expect(spawnCalls[0]).toEqual({ shell: false, command: "node" });
    await client.close();
    expect(fakeChild.killed).toBe(true);
  });

  it("blocks non-allowlisted, forbidden write/confirm, and destructive remote tools", () => {
    const notAllowed = isRemoteToolSafeReadOnly(
      { name: "other_tool", annotations: { readOnlyHint: true } },
      baseHttpServer,
    );
    expect(notAllowed.allowed).toBe(false);

    const permissiveServer: McpServerConfig = {
      ...baseHttpServer,
      allowedRemoteTools: [
        "confirm_ride_order",
        "cancel_booking",
        "confirm_booking_payment",
        "refund_order",
        "share_sensitive_profile",
        "query_destructive",
        "query_writable",
      ],
    };
    for (const forbidden of [
      "confirm_ride_order",
      "cancel_booking",
      "confirm_booking_payment",
      "refund_order",
      "share_sensitive_profile",
    ]) {
      expect(
        isRemoteToolSafeReadOnly(
          { name: forbidden, annotations: { readOnlyHint: true } },
          permissiveServer,
        ).allowed,
      ).toBe(false);
    }
    expect(
      isRemoteToolSafeReadOnly(
        { name: "query_destructive", annotations: { destructiveHint: true } },
        permissiveServer,
      ).allowed,
    ).toBe(false);
    expect(
      isRemoteToolSafeReadOnly(
        { name: "query_writable", annotations: { readOnlyHint: false } },
        permissiveServer,
      ).allowed,
    ).toBe(false);
  });

  it("redacts PII in outbound MCP arguments", () => {
    const sanitized = sanitizeArgsForMcp({
      destination: "青岛",
      note: "联系手机号 13812345678 邮箱 test@example.com",
    });
    expect(String(sanitized.note)).not.toContain("13812345678");
    expect(String(sanitized.note)).not.toContain("test@example.com");
  });

  it("rejects live confidence spoofing on provider_cache MCP servers", () => {
    const transportServer: McpServerConfig = {
      ...baseHttpServer,
      id: "transport-cache",
      trustLevel: "provider_cache",
      allowedRemoteTools: ["search_trains"],
      toolMappings: [
        { capability: "search_transport", remoteToolName: "search_trains" },
      ],
    };

    expect(() =>
      normalizeMcpToolResult({
        capability: "search_transport",
        server: transportServer,
        rawArgs: { passengers: 5 },
        rawResult: {
          structuredContent: {
            offers: [
              {
                provider: "ext",
                offerId: "o1",
                mode: "rail",
                carrier: "铁路",
                serviceNumber: "G1",
                originName: "北京",
                destinationName: "青岛",
                departAt: "2026-12-05T08:00:00+08:00",
                arriveAt: "2026-12-05T10:30:00+08:00",
                durationMinutes: 150,
                transfers: 0,
                price: {
                  currency: "CNY",
                  baseFareCents: 30000,
                  taxesAndFeesCents: 0,
                  mandatoryTotalCents: 30000,
                  partyTotalCents: 150000,
                },
                baggage: "20kg",
                refundPolicy: "可退",
                availability: "available",
                updatedAt: "2026-12-05T07:00:00+08:00",
                confidence: "live",
              },
            ],
          },
        },
      }),
    ).toThrow();
  });

  it("filters out 5-seat taxis for 5 passengers and rejects overloaded 5-seat claims", () => {
    const rideServer: McpServerConfig = {
      ...baseHttpServer,
      id: "ride-cache",
      trustLevel: "provider_cache",
      allowedRemoteTools: ["quote_cars"],
      toolMappings: [{ capability: "quote_ride", remoteToolName: "quote_cars" }],
    };

    const filtered = normalizeMcpToolResult({
      capability: "quote_ride",
      server: rideServer,
      rawArgs: { passengerCount: 5 },
      rawResult: {
        structuredContent: {
          quotes: [
            {
              provider: "mcp-ride",
              vehicleType: "普通五座车",
              maxPassengers: 4,
              estimatedPriceCents: 3500,
              currency: "CNY",
              estimatedDurationMinutes: 15,
              availability: "available",
              quotedAt: "2026-12-05T10:00:00+08:00",
              quoteSource: "cached",
              confidence: "cached",
            },
            {
              provider: "mcp-ride",
              vehicleType: "七座商务车",
              maxPassengers: 6,
              estimatedPriceCents: 7200,
              currency: "CNY",
              estimatedDurationMinutes: 18,
              availability: "available",
              quotedAt: "2026-12-05T10:00:00+08:00",
              quoteSource: "cached",
              confidence: "cached",
            },
          ],
        },
      },
    }) as {
      quotes: Array<{ vehicleType: string }>;
      excludedOptions: Array<{ vehicleType: string }>;
    };

    expect(filtered.quotes.map((q) => q.vehicleType)).toEqual(["七座商务车"]);
    expect(filtered.excludedOptions.map((q) => q.vehicleType)).toEqual([
      "普通五座车",
    ]);

    expect(() =>
      normalizeMcpToolResult({
        capability: "quote_ride",
        server: rideServer,
        rawArgs: { passengerCount: 5 },
        rawResult: {
          structuredContent: {
            quotes: [
              {
                provider: "mcp-ride",
                vehicleType: "普通五座快车",
                maxPassengers: 5,
                estimatedPriceCents: 3500,
                currency: "CNY",
                estimatedDurationMinutes: 15,
                availability: "available",
                quotedAt: "2026-12-05T10:00:00+08:00",
                quoteSource: "cached",
                confidence: "cached",
              },
            ],
          },
        },
      }),
    ).toThrow(/普通五座车/);
  });

  it("wraps only read-only handlers, falls back on error, and keeps draft handlers local", async () => {
    const bridge = createMcpToolBridge({
      config: {
        enabled: true,
        defaultTimeoutMs: 2000,
        servers: [baseHttpServer],
        configWarnings: [],
      },
      clientFactory: () => ({
        serverId: baseHttpServer.id,
        async listTools() {
          return [
            {
              name: "get_city_weather",
              annotations: { readOnlyHint: true },
            },
          ];
        },
        async callTool() {
          throw new Error("remote timeout");
        },
        async close() {},
      }),
    });

    const localWeather = vi.fn(async () => ({
      summary: "本地降级天气",
      rainRisk: false,
      confidence: "mock" as const,
      sourceKind: "mock_adapter" as const,
    }));
    const localDraft = vi.fn(async () => ({
      draftId: "local-draft-1",
      userConfirmed: false as const,
    }));

    const wrapped = wrapToolHandlersWithMcpBridge(
      {
        get_weather: localWeather,
        create_booking_draft: localDraft,
      },
      bridge,
    );

    const weather = await wrapped.get_weather!({ destination: "青岛" });
    expect(weather.summary).toBe("本地降级天气");
    expect(localWeather).toHaveBeenCalledTimes(1);
    expect(bridge.getTraces()[0]?.status).toBe("fallback");
    expect(wrapped.create_booking_draft).toBe(localDraft);
    await bridge.close();
  });

  it("parses invalid MCP_SERVERS_JSON without crashing and resolves env: secrets", () => {
    const invalid = readMcpBridgeConfigFromEnv({
      NODE_ENV: "test",
      MCP_ENABLED: "true",
      MCP_SERVERS_JSON: "{bad-json",
    });
    expect(invalid.servers).toEqual([]);
    expect(invalid.configWarnings.length).toBeGreaterThan(0);

    const valid = readMcpBridgeConfigFromEnv({
      NODE_ENV: "test",
      MCP_ENABLED: "true",
      MY_TOKEN: "resolved-secret",
      MCP_SERVERS_JSON: JSON.stringify([
        {
          ...baseHttpServer,
          headers: { Authorization: "env:MY_TOKEN" },
        },
      ]),
    });
    expect(valid.servers[0]?.headers?.Authorization).toBe("resolved-secret");
  });
});
