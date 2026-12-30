import { randomUUID } from "node:crypto";

import { logger } from "@/lib/infra/logger";

type CounterMap = Map<string, number>;
type HistogramBucket = {
  count: number;
  sumMs: number;
};

type MetricsStore = {
  httpRequestsTotal: CounterMap;
  aiRequestsTotal: CounterMap;
  aiDurationMs: Map<string, HistogramBucket>;
  aiTokensTotal: CounterMap;
  redisCacheOps: CounterMap;
  queueJobsTotal: CounterMap;
};

const globalTelemetry = globalThis as typeof globalThis & {
  __weekendMetricsStore?: MetricsStore;
};

function getMetrics(): MetricsStore {
  if (!globalTelemetry.__weekendMetricsStore) {
    globalTelemetry.__weekendMetricsStore = {
      httpRequestsTotal: new Map(),
      aiRequestsTotal: new Map(),
      aiDurationMs: new Map(),
      aiTokensTotal: new Map(),
      redisCacheOps: new Map(),
      queueJobsTotal: new Map(),
    };
  }
  return globalTelemetry.__weekendMetricsStore;
}

function inc(map: CounterMap, key: string, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

export function recordHttpMetric(params: {
  method: string;
  route: string;
  status: number;
}): void {
  const key = `${params.method.toUpperCase()}|${params.route}|${params.status}`;
  inc(getMetrics().httpRequestsTotal, key);
}

export function recordAiMetric(params: {
  provider: string;
  model: string;
  status: "ok" | "error" | "fallback";
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
}): void {
  const metrics = getMetrics();
  const baseKey = `${params.provider}|${params.model}|${params.status}`;
  inc(metrics.aiRequestsTotal, baseKey);

  const histKey = `${params.provider}|${params.model}`;
  const current = metrics.aiDurationMs.get(histKey) ?? { count: 0, sumMs: 0 };
  metrics.aiDurationMs.set(histKey, {
    count: current.count + 1,
    sumMs: current.sumMs + Math.max(0, params.durationMs),
  });

  if (params.promptTokens) {
    inc(metrics.aiTokensTotal, `${params.provider}|${params.model}|prompt`, params.promptTokens);
  }
  if (params.completionTokens) {
    inc(
      metrics.aiTokensTotal,
      `${params.provider}|${params.model}|completion`,
      params.completionTokens,
    );
  }
}

export function recordCacheMetric(
  scope: string,
  outcome: "hit" | "miss" | "error",
): void {
  inc(getMetrics().redisCacheOps, `${scope}|${outcome}`);
}

export function recordQueueJobMetric(
  queue: string,
  status: "queued" | "completed" | "failed",
): void {
  inc(getMetrics().queueJobsTotal, `${queue}|${status}`);
}

function escapePromLabel(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");
}

export function renderPrometheusMetrics(): string {
  const m = getMetrics();
  const lines: string[] = [];

  lines.push("# HELP app_http_requests_total Total HTTP requests handled");
  lines.push("# TYPE app_http_requests_total counter");
  for (const [key, value] of m.httpRequestsTotal) {
    const [method = "GET", route = "/", status = "200"] = key.split("|");
    lines.push(
      `app_http_requests_total{method="${escapePromLabel(method)}",route="${escapePromLabel(route)}",status="${escapePromLabel(status)}"} ${value}`,
    );
  }

  lines.push("# HELP app_ai_requests_total Total AI model calls");
  lines.push("# TYPE app_ai_requests_total counter");
  for (const [key, value] of m.aiRequestsTotal) {
    const [provider = "unknown", model = "unknown", status = "ok"] = key.split("|");
    lines.push(
      `app_ai_requests_total{provider="${escapePromLabel(provider)}",model="${escapePromLabel(model)}",status="${escapePromLabel(status)}"} ${value}`,
    );
  }

  lines.push("# HELP app_ai_duration_ms_sum Sum of AI call durations in ms");
  lines.push("# TYPE app_ai_duration_ms_sum counter");
  lines.push("# HELP app_ai_duration_ms_count Count of AI call durations");
  lines.push("# TYPE app_ai_duration_ms_count counter");
  for (const [key, bucket] of m.aiDurationMs) {
    const [provider = "unknown", model = "unknown"] = key.split("|");
    const labels = `provider="${escapePromLabel(provider)}",model="${escapePromLabel(model)}"`;
    lines.push(`app_ai_duration_ms_sum{${labels}} ${bucket.sumMs}`);
    lines.push(`app_ai_duration_ms_count{${labels}} ${bucket.count}`);
  }

  lines.push("# HELP app_ai_tokens_total Total AI tokens consumed");
  lines.push("# TYPE app_ai_tokens_total counter");
  for (const [key, value] of m.aiTokensTotal) {
    const [provider = "unknown", model = "unknown", kind = "prompt"] = key.split("|");
    lines.push(
      `app_ai_tokens_total{provider="${escapePromLabel(provider)}",model="${escapePromLabel(model)}",kind="${escapePromLabel(kind)}"} ${value}`,
    );
  }

  lines.push("# HELP app_cache_operations_total Total cache operations");
  lines.push("# TYPE app_cache_operations_total counter");
  for (const [key, value] of m.redisCacheOps) {
    const [scope = "default", outcome = "hit"] = key.split("|");
    lines.push(
      `app_cache_operations_total{scope="${escapePromLabel(scope)}",outcome="${escapePromLabel(outcome)}"} ${value}`,
    );
  }

  lines.push("# HELP app_queue_jobs_total Total background queue jobs");
  lines.push("# TYPE app_queue_jobs_total counter");
  for (const [key, value] of m.queueJobsTotal) {
    const [queue = "default", status = "queued"] = key.split("|");
    lines.push(
      `app_queue_jobs_total{queue="${escapePromLabel(queue)}",status="${escapePromLabel(status)}"} ${value}`,
    );
  }

  const mem = process.memoryUsage();
  lines.push("# HELP process_resident_memory_bytes Resident memory size in bytes");
  lines.push("# TYPE process_resident_memory_bytes gauge");
  lines.push(`process_resident_memory_bytes ${mem.rss}`);
  lines.push("# HELP process_heap_used_bytes Heap used size in bytes");
  lines.push("# TYPE process_heap_used_bytes gauge");
  lines.push(`process_heap_used_bytes ${mem.heapUsed}`);
  lines.push("# HELP process_uptime_seconds Process uptime in seconds");
  lines.push("# TYPE process_uptime_seconds gauge");
  lines.push(`process_uptime_seconds ${Math.round(process.uptime())}`);

  return `${lines.join("\n")}\n`;
}

export function resetMetricsForTests(): void {
  globalTelemetry.__weekendMetricsStore = {
    httpRequestsTotal: new Map(),
    aiRequestsTotal: new Map(),
    aiDurationMs: new Map(),
    aiTokensTotal: new Map(),
    redisCacheOps: new Map(),
    queueJobsTotal: new Map(),
  };
}

function parseSentryDsn(dsn: string): {
  envelopeUrl: string;
  publicKey: string;
} | null {
  try {
    const url = new URL(dsn);
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\/+/, "");
    if (!publicKey || !projectId) return null;
    const base = `${url.protocol}//${url.host}`;
    return {
      envelopeUrl: `${base}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export function captureException(
  error: unknown,
  context?: Record<string, unknown>,
): void {
  const err = error instanceof Error ? error : new Error(String(error));
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn || process.env.VITEST === "true") {
    return;
  }
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return;

  const eventId = randomUUID().replace(/-/g, "");
  const header = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn,
  });
  const itemHeader = JSON.stringify({ type: "event" });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: new Date().toISOString(),
    platform: "node",
    level: "error",
    environment: process.env.NODE_ENV ?? "production",
    release: process.env.APP_RELEASE ?? process.env.npm_package_version ?? "0.1.0",
    exception: {
      values: [
        {
          type: err.name || "Error",
          value: err.message,
        },
      ],
    },
    extra: context ?? {},
  });

  const envelope = `${header}\n${itemHeader}\n${payload}\n`;
  void fetch(parsed.envelopeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=weekend-trip-assistant/1.0`,
    },
    body: envelope,
    signal: AbortSignal.timeout(3_000),
  }).catch((sendErr) => {
    logger.warn({ err: sendErr }, "Sentry envelope upload failed");
  });
}

export function reportLangfuseGeneration(params: {
  traceName: string;
  model: string;
  provider: string;
  inputSummary?: string;
  outputSummary?: string;
  promptTokens?: number;
  completionTokens?: number;
  durationMs: number;
  status: "ok" | "error";
  errorMessage?: string;
  metadata?: Record<string, unknown>;
}): void {
  const host = process.env.LANGFUSE_HOST?.trim();
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY?.trim();
  const secretKey = process.env.LANGFUSE_SECRET_KEY?.trim();
  if (!host || !publicKey || !secretKey || process.env.VITEST === "true") {
    return;
  }

  const now = new Date();
  const startedAt = new Date(now.getTime() - Math.max(0, params.durationMs));
  const traceId = randomUUID();
  const generationId = randomUUID();
  const authHeader = `Basic ${Buffer.from(`${publicKey}:${secretKey}`).toString("base64")}`;

  const body = {
    batch: [
      {
        id: randomUUID(),
        type: "trace-create",
        timestamp: now.toISOString(),
        body: {
          id: traceId,
          name: params.traceName,
          timestamp: startedAt.toISOString(),
          metadata: {
            provider: params.provider,
            ...(params.metadata ?? {}),
          },
        },
      },
      {
        id: randomUUID(),
        type: "generation-create",
        timestamp: now.toISOString(),
        body: {
          id: generationId,
          traceId,
          name: params.traceName,
          model: params.model,
          startTime: startedAt.toISOString(),
          endTime: now.toISOString(),
          level: params.status === "error" ? "ERROR" : "DEFAULT",
          ...(params.errorMessage ? { statusMessage: params.errorMessage } : {}),
          ...(params.inputSummary ? { input: params.inputSummary.slice(0, 800) } : {}),
          ...(params.outputSummary ? { output: params.outputSummary.slice(0, 800) } : {}),
          usage: {
            input: params.promptTokens ?? 0,
            output: params.completionTokens ?? 0,
            total: (params.promptTokens ?? 0) + (params.completionTokens ?? 0),
          },
        },
      },
    ],
  };

  void fetch(`${host.replace(/\/+$/, "")}/api/public/ingestion`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4_000),
  }).catch((sendErr) => {
    logger.warn({ err: sendErr }, "Langfuse ingestion upload failed");
  });
}
