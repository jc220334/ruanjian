import {
  ALLOWED_CONFIDENCE_BY_SOURCE_KIND,
  ToolQuoteAttributionSchema,
  type AiCallableToolName,
  type DataConfidence,
  type RideOrder,
  type RideQuote,
  type TransportOffer,
} from "../schemas";
import {
  type ConfirmationTokenService,
  type HumanConfirmableAction,
} from "../rules/confirmation-token";
import { enforceQuoteConfidenceGuard } from "../rules/plan-evaluation";
import {
  validateModelToolCall,
  validateRideCapacityAllocation,
} from "../rules/tool-guardrails";

export type ToolProviderSourceKind =
  | "verified_live_api"
  | "provider_cache"
  | "heuristic_estimate"
  | "mock_adapter";

export type ToolHandlerMap = Partial<{
  search_transport: (args: unknown) => Promise<{
    offers: TransportOffer[];
    sourceKind: ToolProviderSourceKind;
  }>;
  quote_transport: (args: unknown) => Promise<{
    offer: TransportOffer;
    sourceKind: ToolProviderSourceKind;
  }>;
  search_hotels: (args: unknown) => Promise<{
    hotels: Array<{ id: string; name: string; nightlyCents: number; confidence: DataConfidence }>;
    sourceKind: ToolProviderSourceKind;
  }>;
  get_weather: (args: unknown) => Promise<{
    summary: string;
    rainRisk: boolean;
    confidence: DataConfidence;
    sourceKind: ToolProviderSourceKind;
  }>;
  check_attraction: (args: unknown) => Promise<{
    open: boolean;
    confidence: DataConfidence;
    sourceKind: ToolProviderSourceKind;
  }>;
  create_booking_draft: (args: unknown) => Promise<{
    draftId: string;
    userConfirmed: false;
  }>;
  quote_ride: (args: unknown) => Promise<{
    quotes: RideQuote[];
    sourceKind: ToolProviderSourceKind;
  }>;
  create_ride_order_draft: (args: unknown) => Promise<{
    order: RideOrder;
    sourceKind: ToolProviderSourceKind;
  }>;
}>;

export type DispatchToolResult =
  | {
      ok: true;
      toolName: AiCallableToolName;
      output: unknown;
      callCount: number;
    }
  | {
      ok: false;
      code: "USER_CONFIRMATION_REQUIRED" | "INVALID_REQUEST" | "AI_PROVIDER_ERROR";
      reason: string;
      callCount: number;
    };

export type HumanActionHandlerMap = Partial<
  Record<
    HumanConfirmableAction,
    (args: { draftId: string; actorMemberId: string; tripId: string }) => Promise<unknown>
  >
>;

export type AiToolDispatcher = {
  dispatchModelToolCall: (params: {
    toolName: string;
    rawArgs: unknown;
  }) => Promise<DispatchToolResult>;
  executeHumanConfirmedAction: (params: {
    tripId: string;
    actorMemberId: string;
    action: HumanConfirmableAction;
    draftId: string;
    token: string;
    expectedPriceCents?: number;
  }) => Promise<
    | { ok: true; output: unknown }
    | { ok: false; code: string; reason: string }
  >;
  getCallCount: () => number;
  resetCallCount: () => void;
};

/**
 * Runtime guardrail dispatcher executing validated AI read-only/draft tools within
 * per-turn iteration budgets and enforcing signed single-use tokens for human actions.
 */
export function createAiToolDispatcher(params: {
  handlers: ToolHandlerMap;
  humanActionHandlers?: HumanActionHandlerMap;
  confirmationService?: ConfirmationTokenService;
  maxCallsPerTurn?: number;
}): AiToolDispatcher {
  const maxCallsPerTurn = Math.max(1, params.maxCallsPerTurn ?? 8);
  let callCount = 0;

  return {
    async dispatchModelToolCall({ toolName, rawArgs }) {
      if (callCount >= maxCallsPerTurn) {
        return {
          ok: false,
          code: "INVALID_REQUEST",
          reason: `单轮工具调用次数已达上限 (${maxCallsPerTurn})`,
          callCount,
        };
      }

      const gate = validateModelToolCall({ toolName, rawArgs });
      if (!gate.allowed) {
        return {
          ok: false,
          code: gate.code,
          reason: gate.reason,
          callCount,
        };
      }

      const handler = params.handlers[gate.toolName] as
        | ((args: unknown) => Promise<unknown>)
        | undefined;
      if (!handler) {
        return {
          ok: false,
          code: "AI_PROVIDER_ERROR",
          reason: `工具 ${gate.toolName} 尚未注册后端处理器`,
          callCount,
        };
      }

      callCount += 1;
      const output = await handler(gate.parsedArgs);

      // Post-condition checks on provider responses
      if (
        (gate.toolName === "search_transport" ||
          gate.toolName === "quote_transport") &&
        output &&
        typeof output === "object" &&
        "sourceKind" in output
      ) {
        const record = output as {
          sourceKind: ToolProviderSourceKind;
          offers?: TransportOffer[];
          offer?: TransportOffer;
        };
        const items = record.offers ?? (record.offer ? [record.offer] : []);
        for (const offer of items) {
          const confCheck = enforceQuoteConfidenceGuard(
            record.sourceKind,
            offer.confidence,
          );
          if (!confCheck.allowed) {
            return {
              ok: false,
              code: "AI_PROVIDER_ERROR",
              reason: confCheck.reason ?? "报价可信度冲突",
              callCount,
            };
          }
          if (
            record.sourceKind === "provider_cache" ||
            record.sourceKind === "heuristic_estimate"
          ) {
            const allowed =
              ALLOWED_CONFIDENCE_BY_SOURCE_KIND[record.sourceKind]
                .allowedConfidences;
            if (!allowed.includes(offer.confidence)) {
              return {
                ok: false,
                code: "AI_PROVIDER_ERROR",
                reason: `数据源 ${record.sourceKind} 仅允许可信度 [${allowed.join(", ")}]，禁止标注为 "${offer.confidence}"`,
                callCount,
              };
            }
          }
          const attribution = ToolQuoteAttributionSchema.safeParse({
            confidence: offer.confidence,
            quotedAt: offer.updatedAt,
            provider: offer.provider,
            ...(offer.quoteExpiresAt
              ? { quoteExpiresAt: offer.quoteExpiresAt }
              : {}),
          });
          if (!attribution.success) {
            return {
              ok: false,
              code: "AI_PROVIDER_ERROR",
              reason: "交通报价缺少合法来源或报价时间口径",
              callCount,
            };
          }
        }
      }

      if (
        gate.toolName === "quote_ride" &&
        output &&
        typeof output === "object" &&
        "quotes" in output
      ) {
        const argsObj = gate.parsedArgs as { passengerCount: number };
        const record = output as {
          sourceKind?: ToolProviderSourceKind;
          quotes: RideQuote[];
        };
        for (const q of record.quotes) {
          if (record.sourceKind) {
            const confCheck = enforceQuoteConfidenceGuard(
              record.sourceKind,
              q.confidence,
            );
            if (!confCheck.allowed) {
              return {
                ok: false,
                code: "AI_PROVIDER_ERROR",
                reason: confCheck.reason ?? "打车估价可信度非法",
                callCount,
              };
            }
            if (
              record.sourceKind === "provider_cache" ||
              record.sourceKind === "heuristic_estimate"
            ) {
              const allowed =
                ALLOWED_CONFIDENCE_BY_SOURCE_KIND[record.sourceKind]
                  .allowedConfidences;
              if (!allowed.includes(q.confidence)) {
                return {
                  ok: false,
                  code: "AI_PROVIDER_ERROR",
                  reason: `数据源 ${record.sourceKind} 仅允许可信度 [${allowed.join(", ")}]，禁止标注为 "${q.confidence}"`,
                  callCount,
                };
              }
            }
          }
          const attribution = ToolQuoteAttributionSchema.safeParse({
            confidence: q.confidence,
            quotedAt: q.quotedAt,
            provider: q.provider,
            ...(q.quoteExpiresAt ? { quoteExpiresAt: q.quoteExpiresAt } : {}),
          });
          if (!attribution.success) {
            return {
              ok: false,
              code: "AI_PROVIDER_ERROR",
              reason: "打车报价缺少合法 quotedAt 或来源口径",
              callCount,
            };
          }
          if (/五座|5座|普通|sedan/i.test(q.vehicleType) && q.maxPassengers > 4) {
            const cap = validateRideCapacityAllocation({
              passengerIds: Array.from(
                { length: argsObj.passengerCount },
                (_, i) => `p-${i + 1}`,
              ),
              optionType: "seven_seat",
              cars: [
                {
                  vehicleType: q.vehicleType,
                  maxPassengers: q.maxPassengers,
                  passengerIds: Array.from(
                    { length: argsObj.passengerCount },
                    (_, i) => `p-${i + 1}`,
                  ),
                },
              ],
            });
            if (!cap.valid) {
              return {
                ok: false,
                code: "AI_PROVIDER_ERROR",
                reason: cap.errors.join("; "),
                callCount,
              };
            }
          }
        }
      }

      return {
        ok: true,
        toolName: gate.toolName,
        output,
        callCount,
      };
    },

    async executeHumanConfirmedAction(actionParams) {
      if (!params.confirmationService) {
        return {
          ok: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "未配置确认令牌校验服务",
        };
      }

      const verified = params.confirmationService.verifyConfirmationToken({
        token: actionParams.token,
        expectedTripId: actionParams.tripId,
        expectedActorMemberId: actionParams.actorMemberId,
        expectedAction: actionParams.action,
        expectedDraftId: actionParams.draftId,
        expectedPriceCents: actionParams.expectedPriceCents,
      });

      if (!verified.valid) {
        return {
          ok: false,
          code: verified.code,
          reason: verified.reason,
        };
      }

      const handler = params.humanActionHandlers?.[actionParams.action];
      if (!handler) {
        return {
          ok: false,
          code: "AI_PROVIDER_ERROR",
          reason: `确认后执行器 ${actionParams.action} 尚未注册`,
        };
      }

      const output = await handler({
        draftId: actionParams.draftId,
        actorMemberId: actionParams.actorMemberId,
        tripId: actionParams.tripId,
      });
      return { ok: true, output };
    },

    getCallCount: () => callCount,
    resetCallCount: () => {
      callCount = 0;
    },
  };
}
