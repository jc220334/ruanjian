import { getSafeMcpStatusSummary } from "@/lib/mcp/config";
import { readRagConfigFromEnv } from "@/lib/rag/retriever";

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
  };
};

export function getHealthStatus(now: Date = new Date()): HealthStatus {
  const rag = readRagConfigFromEnv();
  const mcp = getSafeMcpStatusSummary();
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
    },
  };
}
