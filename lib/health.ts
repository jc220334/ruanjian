import { isQueueAvailable } from "@/lib/infra/queue";
import { isRedisConfigured } from "@/lib/infra/redis";
import { isStorageConfigured } from "@/lib/infra/storage";
import { getSafeMcpStatusSummary } from "@/lib/mcp/config";
import { readRagConfigFromEnv } from "@/lib/rag/retriever";

export type HealthStatus = {
  status: "ok" | "degraded";
  service: "weekend-trip-assistant";
  version: string;
  timestamp: string;
  database?: "ok" | "unavailable" | "not_required";
  redis?: "ok" | "unavailable" | "not_configured";
  storage?: "configured" | "not_configured";
  queue?: "ready" | "not_configured";
  integrations?: {
    ragEnabled: boolean;
    ragMode: string;
    mcpEnabled: boolean;
    mcpEnabledServerCount: number;
    redisConfigured: boolean;
    storageConfigured: boolean;
    queueAvailable: boolean;
    androidPackageName: string;
    androidAppLinksConfigured: boolean;
  };
};

export function getHealthStatus(now: Date = new Date()): HealthStatus {
  const rag = readRagConfigFromEnv();
  const mcp = getSafeMcpStatusSummary();
  const redisConfigured = isRedisConfigured();
  const storageConfigured = isStorageConfigured();
  const queueAvailable = isQueueAvailable();
  const androidPackageName =
    process.env.ANDROID_PACKAGE_NAME?.trim() || "com.wanderjournal.app";
  const androidAppLinksConfigured = Boolean(
    process.env.ANDROID_APP_SHA256_CERT_FINGERPRINTS?.trim(),
  );
  return {
    status: "ok",
    service: "weekend-trip-assistant",
    version: process.env.npm_package_version ?? "0.1.0",
    timestamp: now.toISOString(),
    storage: storageConfigured ? "configured" : "not_configured",
    queue: queueAvailable ? "ready" : "not_configured",
    integrations: {
      ragEnabled: rag.enabled,
      ragMode: rag.enabled
        ? process.env.RAG_STORE_MODE?.trim().toLowerCase() === "pgvector"
          ? "pgvector_hybrid"
          : rag.embeddingMode === "openai-compat"
            ? "embedding_hybrid"
            : "local_hybrid"
        : "disabled",
      mcpEnabled: mcp.enabled,
      mcpEnabledServerCount: mcp.enabledServers,
      redisConfigured,
      storageConfigured,
      queueAvailable,
      androidPackageName,
      androidAppLinksConfigured,
    },
  };
}
