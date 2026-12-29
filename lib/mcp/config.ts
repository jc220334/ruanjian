import { z } from "zod";

import {
  McpServerConfigSchema,
  type McpBridgeCapability,
  type McpBridgeConfig,
  type McpSafeStatusSummary,
  type McpServerConfig,
} from "./types";

const McpServersArraySchema = z.array(McpServerConfigSchema).max(16);

function resolveEnvMap(
  rawMap: Record<string, string> | undefined,
  env: NodeJS.ProcessEnv,
): Record<string, string> | undefined {
  if (!rawMap) return undefined;
  const resolved: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawMap)) {
    if (value.startsWith("env:")) {
      const envName = value.slice(4).trim();
      const envValue = envName ? env[envName] : undefined;
      if (envValue !== undefined) {
        resolved[key] = envValue;
      }
      continue;
    }
    resolved[key] = value;
  }
  return resolved;
}

function validateHttpServerUrl(
  rawUrl: string,
  env: NodeJS.ProcessEnv,
): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: "URL 格式不合法" };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      reason: "MCP server URL 禁止内嵌用户名或密码凭据",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      valid: false,
      reason: `不支持的 MCP URL 协议: ${parsed.protocol}`,
    };
  }

  const isLocal =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "::1";
  const allowInsecure = env.ALLOW_INSECURE_HTTP === "true";

  if (
    env.NODE_ENV === "production" &&
    parsed.protocol !== "https:" &&
    !allowInsecure
  ) {
    return {
      valid: false,
      reason: "生产环境 HTTP MCP server 必须使用 HTTPS（除非 ALLOW_INSECURE_HTTP=true）",
    };
  }

  if (!isLocal && parsed.protocol === "http:" && env.NODE_ENV === "production" && !allowInsecure) {
    return {
      valid: false,
      reason: "非本地 MCP 服务必须使用 HTTPS",
    };
  }

  return { valid: true };
}

export function readMcpBridgeConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): McpBridgeConfig {
  const enabled = env.MCP_ENABLED === "true";
  const rawTimeout = Number(env.MCP_DEFAULT_TIMEOUT_MS ?? 8000);
  const defaultTimeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(500, Math.min(30_000, Math.round(rawTimeout)))
    : 8000;
  const configWarnings: string[] = [];

  const rawJson = env.MCP_SERVERS_JSON?.trim();
  if (!rawJson) {
    return {
      enabled,
      defaultTimeoutMs,
      servers: [],
      configWarnings,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    configWarnings.push("MCP_SERVERS_JSON 不是合法 JSON，已忽略外部 MCP 配置。");
    return {
      enabled,
      defaultTimeoutMs,
      servers: [],
      configWarnings,
    };
  }

  const parsedServers = McpServersArraySchema.safeParse(parsedJson);
  if (!parsedServers.success) {
    configWarnings.push(
      `MCP_SERVERS_JSON 配置校验失败：${parsedServers.error.issues[0]?.message ?? "格式非法"}`,
    );
    return {
      enabled,
      defaultTimeoutMs,
      servers: [],
      configWarnings,
    };
  }

  const servers: McpServerConfig[] = [];
  for (const server of parsedServers.data) {
    if (server.transport === "http" && server.url) {
      const urlCheck = validateHttpServerUrl(server.url, env);
      if (!urlCheck.valid) {
        configWarnings.push(`已跳过 MCP 服务 ${server.id}：${urlCheck.reason}`);
        continue;
      }
    }

    servers.push({
      ...server,
      timeoutMs: server.timeoutMs ?? defaultTimeoutMs,
      headers: resolveEnvMap(server.headers, env),
      env: resolveEnvMap(server.env, env),
    });
  }

  return {
    enabled,
    defaultTimeoutMs,
    servers,
    configWarnings,
  };
}

export function getSafeMcpStatusSummary(
  env: NodeJS.ProcessEnv = process.env,
): McpSafeStatusSummary {
  const config = readMcpBridgeConfigFromEnv(env);
  const enabledServers = config.servers.filter((server) => server.enabled);
  const capabilities = new Set<McpBridgeCapability>();

  if (config.enabled) {
    for (const server of enabledServers) {
      for (const mapping of server.toolMappings) {
        capabilities.add(mapping.capability);
      }
    }
  }

  return {
    enabled: config.enabled,
    configuredServers: config.servers.length,
    enabledServers: enabledServers.length,
    capabilities: Array.from(capabilities),
    configWarnings: config.configWarnings,
  };
}
