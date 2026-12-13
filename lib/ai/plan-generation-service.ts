import { z } from "zod";

import {
  DraftPlanSchema,
  generateStructured,
  readTextProviderConfigFromEnv,
  renderSchemaForPrompt,
  type AiRun,
  type PromptMessages,
  type TextProviderConfig,
} from "@/ai";
import { prisma } from "@/lib/db";
import { demoPlans } from "@/lib/mock-data/five-person-trip";

import type { PlanAgentContext } from "./plan-context";
import { createMockToolHandlers } from "./mock-tool-providers";
import { runToolLoop, type ToolLoopResult } from "./tool-loop";

const PlansOutputSchema = z
  .object({
    plans: z.array(DraftPlanSchema).length(3),
  })
  .superRefine((value, context) => {
    const types = value.plans.map((plan) => plan.type);
    for (const expected of ["safe", "experience", "budget"] as const) {
      if (!types.includes(expected)) {
        context.addIssue({
          code: "custom",
          path: ["plans"],
          message: `缺少${expected}方案`,
        });
      }
    }
  });

type PlansOutput = z.infer<typeof PlansOutputSchema>;

function buildPlanPrompt(
  context: PlanAgentContext,
  toolLoop: ToolLoopResult,
): PromptMessages {
  const rendered = renderSchemaForPrompt("DraftPlan");

  return {
    version: `b-plan-tools-v1+${rendered.schemaHash}`,
    schemaName: "DraftPlan",
    schemaHash: rendered.schemaHash,
    system: `你是旅行方案生成代理。仅根据已确认约束和工具观察生成安全、体验、预算三个方案。
不得编造实时价格；所有工具结果都是Mock时，dataConfidence必须为mock。
不得违反硬约束，不得选择方案或发布版本，不得调用支付、退订、叫车确认等副作用操作。
输出必须是一个JSON对象，格式为{"plans":[safe, experience, budget]}，每个方案严格符合以下DraftPlan Schema：
${rendered.renderedJsonSchema}`,
    user: JSON.stringify({
      trip: {
        tripId: context.tripId,
        origin: context.origin,
        destination: context.destination,
        startAt: context.startAt,
        endAt: context.endAt,
      },
      selectedPlaces: context.selectedPlaces,
      members: context.members,
      confirmedSignals: context.confirmedSignals,
      agreed: context.agreed,
      conflicts: context.conflicts,
      toolObservations: toolLoop.observations,
      warnings: toolLoop.warnings,
    }),
  };
}

function mockConfig(
  config: TextProviderConfig,
  context: PlanAgentContext,
): TextProviderConfig {
  const contextualPlans = JSON.parse(
    JSON.stringify(demoPlans)
      .replaceAll("近郊古镇", context.destination)
      .replaceAll("青岛", context.destination)
      .replaceAll("秦皇岛", context.destination),
  ) as typeof demoPlans;
  return {
    ...config,
    mode: "mock",
    mockResponder: () => ({ plans: contextualPlans }),
  };
}

async function saveAiRun(input: {
  tripId: string;
  stage: "plan";
  providerMode: string;
  model: string;
  promptVersion: string;
  toolLoop: ToolLoopResult;
  validation: "passed" | "failed";
  validationErrors: string[];
  usedFallback: boolean;
  durationMs: number;
}) {
  try {
    await prisma.aiRunRecord.create({
      data: {
        tripId: input.tripId,
        stage: input.stage,
        providerMode: input.providerMode,
        model: input.model,
        promptVersion: input.promptVersion,
        toolCallsJson: JSON.stringify(input.toolLoop.attemptedToolCalls),
        blockedToolCallsJson: JSON.stringify(input.toolLoop.blockedToolCalls),
        validation: input.validation,
        validationErrorsJson: JSON.stringify(input.validationErrors),
        outputConfidence: input.providerMode === "mock" ? "mock" : "estimated",
        usedFallback: input.usedFallback,
        durationMs: input.durationMs,
      },
    });
  } catch (error) {
    console.warn("Unable to persist AI run", error);
  }
}

export type PlanGenerationResult = {
  context: PlanAgentContext;
  plans: PlansOutput["plans"];
  toolLoop: ToolLoopResult;
  aiRun: AiRun;
  execution: {
    providerMode: "mock" | "live";
    model: string;
    attempts: number;
    usedFallback: boolean;
    durationMs: number;
  };
};

export async function generatePlansWithTools(params: {
  context: PlanAgentContext;
  config?: TextProviderConfig;
}): Promise<PlanGenerationResult> {
  const start = Date.now();
  const config: TextProviderConfig =
    params.config ??
    readTextProviderConfigFromEnv(process.env);
  const handlers = createMockToolHandlers(params.context, {
    liveWeather:
      config.mode === "live" &&
      process.env.WEATHER_PROVIDER_MODE === "live",
  });
  let usedFallback = false;
  let toolLoop: ToolLoopResult;

  try {
    toolLoop = await runToolLoop({
      context: params.context,
      handlers,
      config,
      fetchFn: config.fetchFn,
    });
  } catch (error) {
    usedFallback = true;
    toolLoop = await runToolLoop({
      context: params.context,
      handlers,
      config: mockConfig(config, params.context),
      fetchFn: config.fetchFn,
    });
    toolLoop.warnings.push(
      `Live工具调用失败，已降级为Mock：${error instanceof Error ? error.message : "未知错误"}`,
    );
  }

  const messages = buildPlanPrompt(params.context, toolLoop);
  const finalConfig =
    config.mode === "mock" ? mockConfig(config, params.context) : config;
  let finalResult = await generateStructured({
    messages,
    schemaName: "DraftPlan",
    schema: PlansOutputSchema,
    config: finalConfig,
  });

  if (!finalResult.ok && config.mode === "live") {
    usedFallback = true;
    finalResult = await generateStructured({
      messages,
      schemaName: "DraftPlan",
      schema: PlansOutputSchema,
      config: mockConfig(config, params.context),
    });
  }

  const durationMs = Date.now() - start;
  const aiRun: AiRun = {
    id: `airun-plan-${Date.now()}`,
    tripId: params.context.tripId,
    stage: "plan",
    promptVersion: messages.version,
    model: config.model ?? "deepseek-chat",
    piiRedacted: true,
    toolCallsAttempted: toolLoop.attemptedToolCalls,
    blockedToolCalls: toolLoop.blockedToolCalls.map(
      (item) => `${item.toolName}:${item.reason}`,
    ),
    validation: finalResult.ok ? "passed" : "failed",
    validationErrors: finalResult.ok ? [] : finalResult.validationErrors,
    userCorrection: null,
    outputConfidence: usedFallback || config.mode === "mock" ? "mock" : "estimated",
    createdAt: new Date().toISOString(),
  };

  await saveAiRun({
    tripId: params.context.tripId,
    stage: "plan",
    providerMode: usedFallback ? "mock-fallback" : config.mode,
    model: aiRun.model,
    promptVersion: messages.version,
    toolLoop,
    validation: aiRun.validation,
    validationErrors: aiRun.validationErrors,
    usedFallback,
    durationMs,
  });

  if (!finalResult.ok) {
    throw new Error(finalResult.errorMessage);
  }

  return {
    context: params.context,
    plans: finalResult.parsed.plans,
    toolLoop,
    aiRun,
    execution: {
      providerMode: usedFallback ? "mock" : config.mode,
      model: config.model ?? "deepseek-chat",
      attempts: finalResult.attempts,
      usedFallback,
      durationMs,
    },
  };
}
