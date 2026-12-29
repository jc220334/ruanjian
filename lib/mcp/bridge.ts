import type { ToolHandlerMap, ToolProviderSourceKind } from "@/ai";

import { createMcpClient, type SpawnLike } from "./client";
import { readMcpBridgeConfigFromEnv } from "./config";
import {
  isRemoteToolSafeReadOnly,
  normalizeMcpToolResult,
  sanitizeArgsForMcp,
} from "./guardrails";
import {
  mcpBridgeCapabilities,
  type McpBridgeCapability,
  type McpBridgeConfig,
  type McpCallTrace,
  type McpClientTransport,
  type McpServerConfig,
  type McpToolMapping,
} from "./types";

function mapArguments(
  rawArgs: Record<string, unknown>,
  mapping: McpToolMapping,
): Record<string, unknown> {
  const mapped: Record<string, unknown> = {
    ...(mapping.staticArgs ?? {}),
  };

  if (mapping.argMap && Object.keys(mapping.argMap).length > 0) {
    for (const [sourceKey, targetKey] of Object.entries(mapping.argMap)) {
      if (sourceKey in rawArgs && rawArgs[sourceKey] !== undefined) {
        mapped[targetKey] = rawArgs[sourceKey];
      }
    }
    return mapped;
  }

  for (const [key, value] of Object.entries(rawArgs)) {
    if (value !== undefined) {
      mapped[key] = value;
    }
  }
  return mapped;
}

export class McpToolBridge {
  private readonly config: McpBridgeConfig;
  private readonly clientFactory: (server: McpServerConfig) => McpClientTransport;
  private readonly clients = new Map<string, McpClientTransport>();
  private readonly traces: McpCallTrace[] = [];
  private readonly warnings: string[] = [];

  constructor(params?: {
    config?: McpBridgeConfig;
    clientFactory?: (server: McpServerConfig) => McpClientTransport;
    fetchFn?: typeof fetch;
    spawnFn?: SpawnLike;
  }) {
    this.config = params?.config ?? readMcpBridgeConfigFromEnv();
    this.warnings.push(...this.config.configWarnings);
    this.clientFactory =
      params?.clientFactory ??
      ((server) =>
        createMcpClient(server, {
          fetchFn: params?.fetchFn,
          spawnFn: params?.spawnFn,
        }));
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  private getOrCreateClient(server: McpServerConfig): McpClientTransport {
    const existing = this.clients.get(server.id);
    if (existing) return existing;
    const client = this.clientFactory(server);
    this.clients.set(server.id, client);
    return client;
  }

  async tryExecuteCapability<T = unknown>(params: {
    capability: McpBridgeCapability;
    args: unknown;
  }): Promise<
    | { handled: true; output: T; trace: McpCallTrace }
    | { handled: false }
  > {
    if (!this.config.enabled) {
      return { handled: false };
    }

    const candidates: Array<{
      server: McpServerConfig;
      mapping: McpToolMapping;
    }> = [];

    for (const server of this.config.servers) {
      if (!server.enabled) continue;
      for (const mapping of server.toolMappings) {
        if (mapping.capability === params.capability) {
          candidates.push({ server, mapping });
        }
      }
    }

    if (candidates.length === 0) {
      return { handled: false };
    }

    const rawArgsRecord =
      params.args && typeof params.args === "object"
        ? (params.args as Record<string, unknown>)
        : {};

    for (const { server, mapping } of candidates) {
      const startedAt = Date.now();
      try {
        const client = this.getOrCreateClient(server);
        const tools = await client.listTools();
        const remoteTool = tools.find(
          (tool) => tool.name === mapping.remoteToolName,
        );

        if (!remoteTool) {
          const reason = `远端 MCP 服务 ${server.id} 未暴露工具 ${mapping.remoteToolName}`;
          const trace: McpCallTrace = {
            capability: params.capability,
            serverId: server.id,
            serverName: server.name,
            remoteToolName: mapping.remoteToolName,
            status: "blocked",
            durationMs: Date.now() - startedAt,
            reason,
          };
          this.traces.push(trace);
          this.warnings.push(`${reason}，已回退至本地处理器。`);
          continue;
        }

        const safety = isRemoteToolSafeReadOnly(remoteTool, server);
        if (!safety.allowed) {
          const reason = safety.reason ?? "远端工具未通过安全护栏";
          const trace: McpCallTrace = {
            capability: params.capability,
            serverId: server.id,
            serverName: server.name,
            remoteToolName: mapping.remoteToolName,
            status: "blocked",
            durationMs: Date.now() - startedAt,
            reason,
          };
          this.traces.push(trace);
          this.warnings.push(`${reason}，已回退至本地处理器。`);
          continue;
        }

        const mappedArgs = sanitizeArgsForMcp(
          mapArguments(rawArgsRecord, mapping),
        );
        const rawResult = await client.callTool(
          mapping.remoteToolName,
          mappedArgs,
        );
        const normalized = normalizeMcpToolResult({
          capability: params.capability,
          server,
          rawArgs: rawArgsRecord,
          rawResult,
        });

        const sourceKind =
          normalized &&
          typeof normalized === "object" &&
          "sourceKind" in normalized
            ? (normalized as { sourceKind: ToolProviderSourceKind }).sourceKind
            : server.trustLevel;

        const trace: McpCallTrace = {
          capability: params.capability,
          serverId: server.id,
          serverName: server.name,
          remoteToolName: mapping.remoteToolName,
          status: "ok",
          sourceKind,
          durationMs: Date.now() - startedAt,
        };
        this.traces.push(trace);
        return {
          handled: true,
          output: normalized as T,
          trace,
        };
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : "MCP 调用或校验失败";
        const trace: McpCallTrace = {
          capability: params.capability,
          serverId: server.id,
          serverName: server.name,
          remoteToolName: mapping.remoteToolName,
          status: "fallback",
          durationMs: Date.now() - startedAt,
          reason,
        };
        this.traces.push(trace);
        this.warnings.push(
          `MCP 服务 ${server.id} (${mapping.remoteToolName}) 调用失败，已回退至本地处理器：${reason}`,
        );
      }
    }

    return { handled: false };
  }

  getTraces(): McpCallTrace[] {
    return [...this.traces];
  }

  getWarnings(): string[] {
    return [...this.warnings];
  }

  async close(): Promise<void> {
    const closing = Array.from(this.clients.values()).map((client) =>
      client.close().catch(() => undefined),
    );
    this.clients.clear();
    await Promise.all(closing);
  }
}

export function createMcpToolBridge(params?: {
  config?: McpBridgeConfig;
  clientFactory?: (server: McpServerConfig) => McpClientTransport;
  fetchFn?: typeof fetch;
  spawnFn?: SpawnLike;
}): McpToolBridge {
  return new McpToolBridge(params);
}

/**
 * Wraps ONLY the 6 read-only query tool handlers with the guardrailed MCP bridge.
 * Draft-creating handlers (`create_booking_draft`, `create_ride_order_draft`)
 * are explicitly kept local and never routed to external MCP servers.
 */
export function wrapToolHandlersWithMcpBridge(
  baseHandlers: ToolHandlerMap,
  bridge: McpToolBridge,
): ToolHandlerMap {
  if (!bridge.isEnabled()) {
    return baseHandlers;
  }

  const wrapped: ToolHandlerMap = { ...baseHandlers };

  for (const capability of mcpBridgeCapabilities) {
    const fallbackHandler = baseHandlers[capability] as
      | ((args: unknown) => Promise<unknown>)
      | undefined;
    if (!fallbackHandler) continue;

    (wrapped as Record<string, (args: unknown) => Promise<unknown>>)[capability] =
      async (args: unknown) => {
        const mcpResult = await bridge.tryExecuteCapability({
          capability,
          args,
        });
        if (mcpResult.handled) {
          return mcpResult.output;
        }
        return fallbackHandler(args);
      };
  }

  // Explicitly ensure local-only draft handlers are never overridden
  if (baseHandlers.create_booking_draft) {
    wrapped.create_booking_draft = baseHandlers.create_booking_draft;
  }
  if (baseHandlers.create_ride_order_draft) {
    wrapped.create_ride_order_draft = baseHandlers.create_ride_order_draft;
  }

  return wrapped;
}
