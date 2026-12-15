import {
  createAiToolDispatcher,
  type ToolHandlerMap,
  type TextProviderConfig,
} from "@/ai";

import type { PlanAgentContext } from "./plan-context";
import { buildDeepSeekToolDefinitions } from "./tool-definitions";

type ChatToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string | Record<string, unknown>;
  };
};

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: ChatToolCall[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

type CompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: ChatToolCall[];
    };
  }>;
  error?: { message?: string };
};

export type ToolObservation = {
  toolName: string;
  args: unknown;
  result: unknown;
};

export type ToolLoopResult = {
  observations: ToolObservation[];
  attemptedToolCalls: string[];
  blockedToolCalls: Array<{ toolName: string; reason: string }>;
  warnings: string[];
};

function toolCallArguments(call: ChatToolCall): unknown {
  if (typeof call.function.arguments !== "string") {
    return call.function.arguments;
  }

  try {
    return JSON.parse(call.function.arguments);
  } catch {
    return call.function.arguments;
  }
}

async function fetchWithRetry(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  maxRetries = 2,
): Promise<Response> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetchFn(url, init);
      if (response.ok || (response.status < 500 && response.status !== 429)) {
        return response;
      }
      lastError = new Error(`DeepSeek HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("DeepSeek请求失败");
}

export async function runToolLoop(params: {
  context: PlanAgentContext;
  handlers: ToolHandlerMap;
  config: TextProviderConfig;
  fetchFn?: typeof fetch;
}): Promise<ToolLoopResult> {
  const dispatcher = createAiToolDispatcher({
    handlers: params.handlers,
    maxCallsPerTurn: Math.max(8, 4 + params.context.selectedPlaces.length),
  });
  const observations: ToolObservation[] = [];
  const attemptedToolCalls: string[] = [];
  const blockedToolCalls: Array<{ toolName: string; reason: string }> = [];
  const warnings: string[] = [];
  const startDate = params.context.startAt.slice(0, 10);
  const endDate = params.context.endAt.slice(0, 10);

  const mockCalls = [
    {
      toolName: "get_weather",
      args: {
        destination: params.context.destination,
        startDate,
        endDate,
      },
    },
    {
      toolName: "search_transport",
      args: {
        origin: params.context.origin,
        destination: params.context.destination,
        departDate: startDate,
        returnDate: endDate,
        passengers: params.context.members.length,
        mode: "rail",
      },
    },
    {
      toolName: "search_hotels",
      args: {
        destination: params.context.destination,
        checkIn: startDate,
        checkOut: endDate,
        guests: params.context.members.length,
      },
    },
    {
      toolName: "quote_ride",
      args: {
        origin: `${params.context.destination}酒店`,
        destination: `${params.context.destination}景点`,
        passengerCount: params.context.members.length,
      },
    },
    ...params.context.selectedPlaces.map((place) => ({
      toolName: "check_attraction",
      args: {
        attractionId: place.id ?? place.name,
        date: startDate,
        visitors: Math.max(1, params.context.members.length),
      },
    })),
  ];

  const executeCall = async (toolName: string, args: unknown) => {
    attemptedToolCalls.push(toolName);
    const result = await dispatcher.dispatchModelToolCall({
      toolName,
      rawArgs: args,
    });

    if (!result.ok) {
      blockedToolCalls.push({ toolName, reason: result.reason });
      return { ok: false as const, reason: result.reason };
    }

    observations.push({
      toolName: result.toolName,
      args,
      result: result.output,
    });
    return { ok: true as const, output: result.output };
  };

  if (params.config.mode === "mock") {
    for (const call of mockCalls) {
      await executeCall(call.toolName, call.args);
    }
    warnings.push("当前使用Mock工具数据，不代表实时价格或库存。");
    return {
      observations,
      attemptedToolCalls,
      blockedToolCalls,
      warnings,
    };
  }

  if (!params.config.baseUrl || !params.config.apiKey || !params.config.model) {
    throw new Error("DeepSeek live模式缺少baseUrl、apiKey或model");
  }

  const fetchFn = params.fetchFn ?? globalThis.fetch;
  const endpoint = `${params.config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "你是旅行方案规划代理。你可以调用只读或草稿工具获取客观信息。" +
        "不得调用支付、退订、确认叫车或共享个人信息。selectedPlaces 是无序心愿清单，" +
        "必须查询开放时间并结合路程与预算判断先后，不能沿用点击顺序。工具完成后简要总结即可，不生成最终方案。",
    },
    {
      role: "user",
      content: JSON.stringify({
        tripId: params.context.tripId,
        origin: params.context.origin,
        destination: params.context.destination,
        startAt: params.context.startAt,
        endAt: params.context.endAt,
        selectedPlaces: params.context.selectedPlaces,
        members: params.context.members,
        confirmedSignals: params.context.confirmedSignals,
        conflicts: params.context.conflicts,
      }),
    },
  ];
  const tools = buildDeepSeekToolDefinitions();

  for (let round = 0; round < 3; round += 1) {
    const response = await fetchWithRetry(fetchFn, endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.config.apiKey}`,
      },
      body: JSON.stringify({
        model: params.config.model,
        temperature: 0.1,
        messages,
        tools,
        tool_choice: "auto",
      }),
      signal: AbortSignal.timeout(params.config.timeoutMs ?? 30_000),
    });
    const payload = (await response.json()) as CompletionResponse;

    if (!response.ok) {
      throw new Error(payload.error?.message ?? `DeepSeek HTTP ${response.status}`);
    }

    const assistant = payload.choices?.[0]?.message;
    const toolCalls = assistant?.tool_calls ?? [];

    if (!assistant || toolCalls.length === 0) {
      return {
        observations,
        attemptedToolCalls,
        blockedToolCalls,
        warnings,
      };
    }

    messages.push({
      role: "assistant",
      content: assistant.content ?? null,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const args = toolCallArguments(call);
      const execution = await executeCall(call.function.name, args);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(
          execution.ok
            ? execution.output
            : { error: execution.reason, blocked: true },
        ),
      });
    }
  }

  warnings.push("模型工具调用达到轮次上限，后续使用已获取信息生成方案。");
  return {
    observations,
    attemptedToolCalls,
    blockedToolCalls,
    warnings,
  };
}
