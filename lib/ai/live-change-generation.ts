import {
  buildLiveChangeMessages,
  generateStructured,
  LiveChangeProposalSchema,
  readTextProviderConfigFromEnv,
  validateLiveChangeProposal,
  type ChangeEvent,
  type LiveChangeProposal,
  type TextProviderConfig,
  type TripPlan,
} from "@/ai";

export type LiveChangeGenerationResult =
  | {
      ok: true;
      proposal: LiveChangeProposal;
      providerMode: "live";
      model: string;
      durationMs: number;
      attempts: number;
    }
  | {
      ok: false;
      providerMode: "mock-fallback";
      reason: string;
    };

export async function generateLiveChangeProposal(input: {
  event: ChangeEvent;
  basePlan: TripPlan;
  config?: TextProviderConfig;
}): Promise<LiveChangeGenerationResult> {
  const config = input.config ?? readTextProviderConfigFromEnv(process.env);
  if (config.mode !== "live") {
    return {
      ok: false,
      providerMode: "mock-fallback",
      reason: "DeepSeek未启用Live模式",
    };
  }

  const start = Date.now();
  const messages = buildLiveChangeMessages({
    tripId: input.event.tripId,
    planId: input.event.planId,
    currentVersion: input.event.planVersion,
    changeEventJson: JSON.stringify(input.event),
    currentPlanSnapshotJson: JSON.stringify(input.basePlan),
    toolObservationsJson: JSON.stringify({
      eventType: input.event.type,
      source: input.event.source,
      observedAt: input.event.occurredAt,
      note: "未调用未授权的实时订单接口；变更只基于当前方案与事件信息。",
    }),
  });
  const generated = await generateStructured({
    messages,
    schemaName: "LiveChangeProposal",
    schema: LiveChangeProposalSchema,
    config,
  });

  if (!generated.ok) {
    return {
      ok: false,
      providerMode: "mock-fallback",
      reason: generated.errorMessage,
    };
  }

  const fallbackConfidence =
    input.event.source === "mock" ? "mock" : "estimated";
  const normalized: LiveChangeProposal = {
    ...generated.parsed,
    eventId: input.event.id,
    tripId: input.event.tripId,
    basePlanVersion: input.event.planVersion,
    proposedVersion: input.event.planVersion + 1,
    urgency: input.event.urgency,
    dataConfidence: fallbackConfidence,
    options: generated.parsed.options.map((option) => ({
      ...option,
      confidence: fallbackConfidence,
      requiresUserConfirmation: true,
      notifyMemberIds: input.event.impactedMemberIds,
      incrementalCostItems: option.incrementalCostItems.map((cost) => ({
        ...cost,
        source: fallbackConfidence,
      })),
    })),
  };
  const validation = validateLiveChangeProposal({
    basePlan: input.basePlan,
    event: input.event,
    proposal: normalized,
  });
  if (!validation.valid) {
    return {
      ok: false,
      providerMode: "mock-fallback",
      reason: validation.errors.join("; "),
    };
  }

  return {
    ok: true,
    proposal: normalized,
    providerMode: "live",
    model: config.model ?? "deepseek-chat",
    durationMs: Date.now() - start,
    attempts: generated.attempts,
  };
}
