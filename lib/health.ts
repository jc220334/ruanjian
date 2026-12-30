import { getSafeMcpStatusSummary } from "@/lib/mcp/config";
import { readRagConfigFromEnv } from "@/lib/rag/retriever";
import {
  isWechatMiniProgramConfigured,
  readWechatMiniProgramConfig,
} from "@/lib/wechat/config";

export type HealthStatus = {
  status: "ok" | "degraded";
  service: "weekend-trip-assistant";
  version: string;
  timestamp: string;
  database?: "ok" | "unavailable" | "not_required";
  integrations?: {
    ragEnabled: boolean;
    ragMode: string;
    mcpEnabled: boolean;
    mcpEnabledServerCount: number;
    wechatMiniProgramConfigured: boolean;
    wechatAuthMode: string;
  };
};

export function getHealthStatus(now: Date = new Date()): HealthStatus {
  const rag = readRagConfigFromEnv();
  const mcp = getSafeMcpStatusSummary();
  const wechat = readWechatMiniProgramConfig();
  const wechatConfigured = isWechatMiniProgramConfigured();
  return {
    status: "ok",
    service: "weekend-trip-assistant",
    version: process.env.npm_package_version ?? "0.1.0",
    timestamp: now.toISOString(),
    integrations: {
      ragEnabled: rag.enabled,
      ragMode: rag.enabled
        ? rag.embeddingMode === "openai-compat"
          ? "embedding_hybrid"
          : "local_hybrid"
        : "disabled",
      mcpEnabled: mcp.enabled,
      mcpEnabledServerCount: mcp.enabledServers,
      wechatMiniProgramConfigured: wechatConfigured,
      wechatAuthMode:
        wechat.mode === "mock" || !wechatConfigured ? "mock" : "live",
    },
  };
}
