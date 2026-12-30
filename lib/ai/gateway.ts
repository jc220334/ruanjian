import { logger } from "@/lib/infra/logger";
import { recordAiMetric, reportLangfuseGeneration } from "@/lib/infra/telemetry";

export type LlmProviderEndpoint = {
  id: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  inputCostPer1kCny: number;
  outputCostPer1kCny: number;
};

type CircuitState = {
  consecutiveFailures: number;
  openedUntilMs: number;
};

const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 60_000;

const globalGateway = globalThis as typeof globalThis & {
  __weekendAiCircuits?: Map<string, CircuitState>;
};

function getCircuits(): Map<string, CircuitState> {
  if (!globalGateway.__weekendAiCircuits) {
    globalGateway.__weekendAiCircuits = new Map();
  }
  return globalGateway.__weekendAiCircuits;
}

export function buildLlmProviderChainFromEnv(
  env: Record<string, string | undefined> = process.env,
): LlmProviderEndpoint[] {
  const chain: LlmProviderEndpoint[] = [];

  if (env.DEEPSEEK_API_KEY?.trim()) {
    chain.push({
      id: "deepseek",
      baseUrl: (env.DEEPSEEK_API_BASE_URL?.trim() || "https://api.deepseek.com/v1").replace(
        /\/+$/,
        "",
      ),
      apiKey: env.DEEPSEEK_API_KEY.trim(),
      model: env.DEEPSEEK_MODEL?.trim() || "deepseek-chat",
      inputCostPer1kCny: 0.002,
      outputCostPer1kCny: 0.008,
    });
  }

  if (env.QWEN_API_KEY?.trim()) {
    chain.push({
      id: "qwen",
      baseUrl: (
        env.QWEN_API_BASE_URL?.trim() ||
        "https://dashscope.aliyuncs.com/compatible-mode/v1"
      ).replace(/\/+$/, ""),
      apiKey: env.QWEN_API_KEY.trim(),
      model: env.QWEN_MODEL?.trim() || "qwen-plus",
      inputCostPer1kCny: 0.004,
      outputCostPer1kCny: 0.012,
    });
  }

  if (
    env.FALLBACK_LLM_API_KEY?.trim() &&
    env.FALLBACK_LLM_API_BASE_URL?.trim() &&
    env.FALLBACK_LLM_MODEL?.trim()
  ) {
    chain.push({
      id: "fallback",
      baseUrl: env.FALLBACK_LLM_API_BASE_URL.trim().replace(/\/+$/, ""),
      apiKey: env.FALLBACK_LLM_API_KEY.trim(),
      model: env.FALLBACK_LLM_MODEL.trim(),
      inputCostPer1kCny: 0.004,
      outputCostPer1kCny: 0.012,
    });
  }

  return chain;
}

export function isProviderCircuitOpen(providerId: string, nowMs = Date.now()): boolean {
  const state = getCircuits().get(providerId);
  if (!state) return false;
  if (state.openedUntilMs > nowMs) return true;
  if (state.openedUntilMs > 0) {
    state.openedUntilMs = 0;
    state.consecutiveFailures = 0;
  }
  return false;
}

export function recordProviderSuccess(providerId: string): void {
  getCircuits().set(providerId, {
    consecutiveFailures: 0,
    openedUntilMs: 0,
  });
}

export function recordProviderFailure(providerId: string, nowMs = Date.now()): void {
  const current = getCircuits().get(providerId) ?? {
    consecutiveFailures: 0,
    openedUntilMs: 0,
  };
  const nextFailures = current.consecutiveFailures + 1;
  const openedUntilMs =
    nextFailures >= CIRCUIT_FAILURE_THRESHOLD ? nowMs + CIRCUIT_OPEN_MS : 0;
  getCircuits().set(providerId, {
    consecutiveFailures: nextFailures,
    openedUntilMs,
  });
  if (openedUntilMs > 0) {
    logger.warn(
      { providerId, nextFailures, reopenAt: new Date(openedUntilMs).toISOString() },
      "AI provider circuit breaker opened",
    );
  }
}

export function estimateCostCny(
  endpoint: LlmProviderEndpoint,
  promptTokens: number,
  completionTokens: number,
): number {
  return Number(
    (
      (promptTokens / 1000) * endpoint.inputCostPer1kCny +
      (completionTokens / 1000) * endpoint.outputCostPer1kCny
    ).toFixed(6),
  );
}

export async function callLlmWithFailover(params: {
  traceName: string;
  body: Record<string, unknown>;
  providers?: LlmProviderEndpoint[];
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<{
  response: Response;
  provider: LlmProviderEndpoint;
  usedFallback: boolean;
  durationMs: number;
}> {
  const providers = params.providers ?? buildLlmProviderChainFromEnv();
  if (providers.length === 0) {
    throw new Error("未配置任何可用大模型供应商（DEEPSEEK_API_KEY / QWEN_API_KEY / FALLBACK_LLM_*）");
  }

  const fetchFn = params.fetchFn ?? globalThis.fetch;
  const timeoutMs = params.timeoutMs ?? 25_000;
  let lastError: unknown = null;

  for (let i = 0; i < providers.length; i += 1) {
    const provider = providers[i]!;
    if (isProviderCircuitOpen(provider.id)) {
      continue;
    }

    const startedAt = Date.now();
    try {
      const response = await fetchFn(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify({
          ...params.body,
          model: provider.model,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const durationMs = Date.now() - startedAt;

      if (response.ok) {
        recordProviderSuccess(provider.id);
        recordAiMetric({
          provider: provider.id,
          model: provider.model,
          status: i > 0 ? "fallback" : "ok",
          durationMs,
        });
        reportLangfuseGeneration({
          traceName: params.traceName,
          provider: provider.id,
          model: provider.model,
          durationMs,
          status: "ok",
          metadata: { usedFallback: i > 0 },
        });
        return { response, provider, usedFallback: i > 0, durationMs };
      }

      if (response.status >= 500 || response.status === 429) {
        recordProviderFailure(provider.id);
      }
      recordAiMetric({
        provider: provider.id,
        model: provider.model,
        status: "error",
        durationMs,
      });
      lastError = new Error(`${provider.id} HTTP ${response.status}`);
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      recordProviderFailure(provider.id);
      recordAiMetric({
        provider: provider.id,
        model: provider.model,
        status: "error",
        durationMs,
      });
      reportLangfuseGeneration({
        traceName: params.traceName,
        provider: provider.id,
        model: provider.model,
        durationMs,
        status: "error",
        errorMessage: err instanceof Error ? err.message : "unknown",
      });
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("所有大模型供应商均不可用或已熔断");
}

export function resetAiGatewayCircuitsForTests(): void {
  globalGateway.__weekendAiCircuits = new Map();
}
