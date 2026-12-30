import { z } from "zod";

import {
  buildGeneratePlansMessages,
  DraftPlanSchema,
  generateStructured,
  rankDraftPlans,
  readTextProviderConfigFromEnv,
  validateThreePlanLineup,
  type AiRun,
  type ConflictItem,
  type DraftPlan,
  type Member,
  type PromptMessages,
  type TextProviderConfig,
  type WorkspaceSignal,
} from "@/ai";
import { prisma } from "@/lib/db";
import {
  createMcpToolBridge,
  type McpCallTrace,
  type McpToolBridge,
} from "@/lib/mcp";
import { demoPlans } from "@/lib/mock-data/five-person-trip";
import {
  formatRagContextForPrompt,
  retrieveTravelKnowledge,
  type KnowledgeCitation,
} from "@/lib/rag";

import type { PlanAgentContext } from "./plan-context";
import { createMockToolHandlers } from "./mock-tool-providers";
import { buildItinerarySchedule } from "./itinerary-planning";
import { runToolLoop, type ToolLoopResult } from "./tool-loop";

const PlansOutputSchema = z
  .object({
    plans: z.array(DraftPlanSchema).length(3),
  })
  .superRefine((value, context) => {
    const lineup = validateThreePlanLineup(value.plans);
    if (!lineup.valid) {
      for (const message of lineup.errors) {
        context.addIssue({
          code: "custom",
          path: ["plans"],
          message,
        });
      }
    }
  });

type PlansOutput = z.infer<typeof PlansOutputSchema>;

function buildPlanSchedule(
  context: PlanAgentContext,
  profile: PlansOutput["plans"][number]["type"],
) {
  return buildItinerarySchedule({
    places: context.selectedPlaces,
    startAt: context.startAt,
    endAt: context.endAt,
    profile,
    travelerCount: context.members.length,
    lodging: context.lodging,
  });
}

function attachVisitOrders(
  plans: PlansOutput["plans"],
  context: PlanAgentContext,
): PlansOutput["plans"] {
  if (context.selectedPlaces.length === 0) {
    return plans.map((plan) => {
      const rest = { ...plan };
      delete rest.visitOrder;
      return rest;
    });
  }

  return plans.map((plan) => {
    const schedule = buildPlanSchedule(context, plan.type);
    const recommended = schedule.visitOrder;
    const transportCostCents = schedule.stops.reduce(
      (sum, stop) =>
        sum +
        (stop.kind === "place" ? stop.estimatedTravelCostCents : 0),
      0,
    );
    const byName = new Map(
      context.selectedPlaces.map((place) => [
        place.name.trim().toLocaleLowerCase("zh-CN"),
        place.name,
      ]),
    );
    const seen = new Set<string>();
    const visitOrder: string[] = [];

    for (const requestedName of plan.visitOrder ?? []) {
      const actualName = byName.get(
        requestedName.trim().toLocaleLowerCase("zh-CN"),
      );
      if (!actualName || seen.has(actualName)) continue;
      seen.add(actualName);
      visitOrder.push(actualName);
    }
    for (const fallbackName of recommended) {
      if (seen.has(fallbackName)) continue;
      seen.add(fallbackName);
      visitOrder.push(fallbackName);
    }

    const memberCount = Math.max(1, context.members.length);
    const sharedShare = Math.floor(transportCostCents / memberCount);
    const remainder = transportCostCents - sharedShare * memberCount;
    const memberCosts = plan.memberCosts?.map((memberCost, index) => ({
      ...memberCost,
      estimatedCostCents:
        memberCost.estimatedCostCents +
        sharedShare +
        (index === 0 ? remainder : 0),
    }));
    return {
      ...plan,
      visitOrder,
      estimatedLocalTransportCostCents: transportCostCents,
      estimatedTotalCostCents:
        plan.estimatedTotalCostCents + transportCostCents,
      estimatedPerPersonRangeCents: {
        min:
          plan.estimatedPerPersonRangeCents.min +
          Math.floor(transportCostCents / memberCount),
        max:
          plan.estimatedPerPersonRangeCents.max +
          Math.ceil(transportCostCents / memberCount),
      },
      ...(memberCosts ? { memberCosts } : {}),
    };
  });
}

function toSignalKind(kind: string): WorkspaceSignal["kind"] {
  switch (kind) {
    case "availability":
    case "hard_constraint":
    case "preference":
    case "budget":
    case "inspiration":
    case "commitment":
    case "question":
      return kind;
    default:
      return "preference";
  }
}

function toHardness(hardness: string): WorkspaceSignal["hardness"] {
  return hardness === "hard" || hardness === "soft" ? hardness : "unknown";
}

function toConflictSeverity(severity: string): ConflictItem["severity"] {
  return severity === "blocking" ? "blocking" : "warning";
}

function toResolutionStatus(status: string): ConflictItem["resolutionStatus"] {
  return status === "resolved" ||
    status === "partially_resolved" ||
    status === "declined"
    ? status
    : "unresolved";
}

function scoreAndRankPlans(
  plans: DraftPlan[],
  context: PlanAgentContext,
): DraftPlan[] {
  const members: Member[] = context.members.map((member) => ({
    id: member.id,
    name: member.name,
    role: member.role === "organizer" ? "organizer" : "member",
    maxBudgetCents: null,
  }));
  const confirmedSignals: WorkspaceSignal[] = context.confirmedSignals.map(
    (signal) => ({
      id: signal.id,
      memberId: signal.memberId,
      kind: toSignalKind(signal.kind),
      hardness: toHardness(signal.hardness),
      status: "confirmed",
      content: signal.content,
      source: {
        type: "form",
        label: "已确认共识信号",
      },
    }),
  );
  const conflicts: ConflictItem[] = context.conflicts.map((conflict) => ({
    id: conflict.id,
    severity: toConflictSeverity(conflict.severity),
    title: conflict.title,
    description: conflict.title,
    memberIds: members.length > 0 ? [members[0].id] : ["unknown"],
    resolutionStatus: toResolutionStatus(conflict.resolutionStatus),
    confirmedByMemberIds: [],
    declinedByMemberIds: [],
  }));
  return rankDraftPlans(plans, { members, confirmedSignals, conflicts });
}

function buildPlanPrompt(
  context: PlanAgentContext,
  toolLoop: ToolLoopResult,
  knowledgeContextJson?: string,
): PromptMessages {
  return buildGeneratePlansMessages({
    tripId: context.tripId,
    origin: context.origin,
    destination: context.destination,
    startAt: context.startAt,
    endAt: context.endAt,
    memberSummariesJson: JSON.stringify(context.members),
    confirmedSignalsJson: JSON.stringify({
      confirmedSignals: context.confirmedSignals,
      agreed: context.agreed,
      conflicts: context.conflicts,
    }),
    selectedPlacesJson:
      context.selectedPlaces.length > 0
        ? JSON.stringify(context.selectedPlaces)
        : undefined,
    lodgingJson: context.lodging
      ? JSON.stringify(context.lodging)
      : undefined,
    knowledgeContextJson: knowledgeContextJson || undefined,
    toolObservationsJson: JSON.stringify({
      observations: toolLoop.observations,
      warnings: toolLoop.warnings,
    }),
    outputEnvelope: "plans_object",
  });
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
    mockResponder: () => ({
      plans: attachVisitOrders(contextualPlans, context),
    }),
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
  ragCitations: KnowledgeCitation[];
  mcpTraces: McpCallTrace[];
  aiRun: AiRun;
  execution: {
    providerMode: "mock" | "live";
    model: string;
    attempts: number;
    usedFallback: boolean;
    durationMs: number;
  };
};

function monthFromIso(iso: string): number | undefined {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return undefined;
  const shifted = new Date(ms + 8 * 60 * 60_000);
  return shifted.getUTCMonth() + 1;
}

export async function generatePlansWithTools(params: {
  context: PlanAgentContext;
  config?: TextProviderConfig;
  mcpBridge?: McpToolBridge;
}): Promise<PlanGenerationResult> {
  const start = Date.now();
  const config: TextProviderConfig =
    params.config ??
    readTextProviderConfigFromEnv(process.env);
  const ownsBridge = !params.mcpBridge;
  const mcpBridge = params.mcpBridge ?? createMcpToolBridge();
  const handlers = createMockToolHandlers(params.context, {
    liveWeather:
      config.mode === "live" &&
      process.env.WEATHER_PROVIDER_MODE === "live",
    liveMaps:
      config.mode === "live" &&
      Boolean(process.env.MAP_API_KEY?.trim()) &&
      process.env.VITEST !== "true",
    liveHotels:
      config.mode === "live" &&
      Boolean(
        process.env.AMAP_API_KEY?.trim() || process.env.MAP_API_KEY?.trim(),
      ) &&
      process.env.VITEST !== "true",
    mcpBridge,
  });
  let usedFallback = false;
  let toolLoop: ToolLoopResult;

  try {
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

    const hasRainRisk = toolLoop.observations.some(
      (obs) =>
        obs.toolName === "get_weather" &&
        obs.result &&
        typeof obs.result === "object" &&
        (obs.result as { rainRisk?: unknown }).rainRisk === true,
    );
    const preferenceKeywords = params.context.confirmedSignals
      .filter((signal) => signal.kind !== "budget")
      .map((signal) => signal.content);
    const placeKeywords = params.context.selectedPlaces.map((place) => place.name);
    const ragQuery = [
      params.context.destination,
      ...params.context.agreed,
      ...preferenceKeywords,
      ...placeKeywords,
      ...(hasRainRisk ? ["下雨 室内 避雨"] : []),
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 600);

    const ragResult = await retrieveTravelKnowledge({
      query: ragQuery || params.context.destination || "周末旅行",
      ...(params.context.destination ? { city: params.context.destination } : {}),
      month: monthFromIso(params.context.startAt),
      kinds: hasRainRisk
        ? ["destination_guide", "attraction_rule", "rain_fallback", "seasonal_tip"]
        : ["destination_guide", "attraction_rule", "seasonal_tip"],
      topK: 4,
    });
    const knowledgeContextJson = formatRagContextForPrompt(ragResult);
    const mcpWarnings = mcpBridge.getWarnings();
    const mcpTraces = mcpBridge.getTraces();
    if (ragResult.warnings.length > 0) {
      toolLoop.warnings.push(...ragResult.warnings);
    }
    if (mcpWarnings.length > 0) {
      toolLoop.warnings.push(...mcpWarnings);
    }

    const messages = buildPlanPrompt(
      params.context,
      toolLoop,
      knowledgeContextJson,
    );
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

    const plansWithOrder = attachVisitOrders(
      finalResult.parsed.plans,
      params.context,
    );
    return {
      context: params.context,
      plans: scoreAndRankPlans(plansWithOrder, params.context),
      toolLoop,
      ragCitations: ragResult.citations,
      mcpTraces,
      aiRun,
      execution: {
        providerMode: usedFallback ? "mock" : config.mode,
        model: config.model ?? "deepseek-chat",
        attempts: finalResult.attempts,
        usedFallback,
        durationMs,
      },
    };
  } finally {
    if (ownsBridge) {
      await mcpBridge.close();
    }
  }
}
