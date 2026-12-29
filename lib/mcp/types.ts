import { z } from "zod";

import type { ToolProviderSourceKind } from "@/ai";

/**
 * Only the 6 read-only query capabilities are permitted to route through
 * external MCP servers. Draft creation (`create_booking_draft`,
 * `create_ride_order_draft`) and all 7 human-confirmation-only actions remain
 * strictly local.
 */
export const mcpBridgeCapabilities = [
  "get_weather",
  "search_transport",
  "quote_transport",
  "search_hotels",
  "check_attraction",
  "quote_ride",
] as const;

export const McpBridgeCapabilitySchema = z.enum(mcpBridgeCapabilities);
export type McpBridgeCapability = z.infer<typeof McpBridgeCapabilitySchema>;

export const McpTrustLevelSchema = z.enum([
  "verified_live_api",
  "provider_cache",
  "heuristic_estimate",
]);
export type McpTrustLevel = z.infer<typeof McpTrustLevelSchema>;

export const McpToolMappingSchema = z.object({
  capability: McpBridgeCapabilitySchema,
  remoteToolName: z.string().trim().min(1).max(120),
  argMap: z.record(z.string(), z.string()).optional(),
  staticArgs: z.record(z.string(), z.unknown()).optional(),
});
export type McpToolMapping = z.infer<typeof McpToolMappingSchema>;

export const McpServerConfigSchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    name: z.string().trim().min(1).max(120),
    enabled: z.boolean().default(true),
    transport: z.enum(["http", "stdio"]),
    url: z.string().url().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    command: z.string().trim().min(1).max(260).optional(),
    args: z.array(z.string().max(500)).max(32).optional(),
    env: z.record(z.string(), z.string()).optional(),
    trustLevel: McpTrustLevelSchema.default("provider_cache"),
    timeoutMs: z.number().int().min(500).max(30_000).default(8000),
    allowedRemoteTools: z.array(z.string().trim().min(1).max(120)).min(1).max(64),
    toolMappings: z.array(McpToolMappingSchema).min(1).max(24),
  })
  .superRefine((server, ctx) => {
    if (server.transport === "http" && !server.url) {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "HTTP MCP server 必须提供 url",
      });
    }
    if (server.transport === "stdio" && !server.command) {
      ctx.addIssue({
        code: "custom",
        path: ["command"],
        message: "Stdio MCP server 必须提供 command",
      });
    }

    const allowSet = new Set(server.allowedRemoteTools);
    for (const mapping of server.toolMappings) {
      if (!allowSet.has(mapping.remoteToolName)) {
        ctx.addIssue({
          code: "custom",
          path: ["toolMappings"],
          message: `映射工具 ${mapping.remoteToolName} 必须同时在 allowedRemoteTools 白名单中`,
        });
      }
    }
  });

export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

export type McpDiscoveredTool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
};

export type McpContentItem = {
  type: string;
  text?: string;
  [key: string]: unknown;
};

export type McpCallToolRawResult = {
  content?: McpContentItem[];
  structuredContent?: unknown;
  isError?: boolean;
};

export type McpCallTrace = {
  capability: McpBridgeCapability;
  serverId: string;
  serverName: string;
  remoteToolName: string;
  status: "ok" | "blocked" | "fallback";
  sourceKind?: ToolProviderSourceKind;
  durationMs: number;
  reason?: string;
};

export type McpBridgeConfig = {
  enabled: boolean;
  defaultTimeoutMs: number;
  servers: McpServerConfig[];
  configWarnings: string[];
};

export interface McpClientTransport {
  readonly serverId: string;
  listTools(): Promise<McpDiscoveredTool[]>;
  callTool(
    remoteToolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallToolRawResult>;
  close(): Promise<void>;
}

export type McpSafeStatusSummary = {
  enabled: boolean;
  configuredServers: number;
  enabledServers: number;
  capabilities: McpBridgeCapability[];
  configWarnings: string[];
};
