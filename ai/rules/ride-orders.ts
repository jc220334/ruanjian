import type { RideOrderStatus, RideQuote } from "../schemas";

export const DEFAULT_RIDE_QUOTE_TTL_MS = 5 * 60 * 1000;

export const RIDE_REPRICE_COPY = {
  quoteMissing: "打车报价不存在或已失效，请重新查询",
  quoteExpired: "打车报价已过期，请重新报价后再确认",
  priceChanged: "打车实时/演示价格已发生变化，请按最新报价重新确认",
  demoNonDispatch: "演示模式已校验用户确认并留痕，未向真实打车平台派车。",
} as const;

const ALLOWED_RIDE_ORDER_TRANSITIONS: Record<
  RideOrderStatus,
  readonly RideOrderStatus[]
> = {
  draft: [
    "waiting_for_user_confirmation",
    "quote_expired",
    "canceled_by_user",
    "failed",
  ],
  waiting_for_user_confirmation: [
    "confirmed",
    "matching",
    "quote_expired",
    "canceled_by_user",
    "failed",
  ],
  confirmed: ["dispatching", "matching", "canceled_by_user", "failed"],
  dispatching: [
    "matching",
    "driver_assigned",
    "no_driver",
    "canceled_by_user",
    "failed",
  ],
  matching: [
    "driver_assigned",
    "no_driver",
    "canceled_by_user",
    "canceled_by_driver",
    "failed",
  ],
  driver_assigned: [
    "driver_arriving",
    "canceled_by_user",
    "canceled_by_driver",
    "failed",
  ],
  driver_arriving: [
    "passenger_onboard",
    "canceled_by_user",
    "canceled_by_driver",
    "failed",
  ],
  passenger_onboard: ["completed", "failed"],
  completed: [],
  quote_expired: ["draft"],
  no_driver: ["matching", "canceled_by_user", "failed"],
  canceled_by_user: [],
  canceled_by_driver: ["matching", "failed"],
  failed: [],
};

/**
 * Checks whether a ride order status transition conforms to Role A's state machine.
 */
export function canTransitionRideOrderStatus(
  from: RideOrderStatus,
  to: RideOrderStatus,
): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_RIDE_ORDER_TRANSITIONS[from].includes(to);
}

export type RideRepriceValidationResult =
  | {
      ok: true;
      confirmedPriceCents: number;
    }
  | {
      ok: false;
      code:
        | "RIDE_QUOTE_NOT_FOUND"
        | "RIDE_QUOTE_EXPIRED"
        | "RIDE_PRICE_CHANGED";
      message: string;
    };

/**
 * Mandatory pre-confirmation re-pricing check ensuring quote existence,
 * TTL validity, and price consistency with user confirmation.
 */
export function validateRideConfirmationReprice(params: {
  quote: Pick<
    RideQuote,
    "estimatedPriceCents" | "quotedAt" | "quoteExpiresAt"
  > | null;
  draftEstimatedPriceCents: number;
  userConfirmedPriceCents: number;
  nowIso?: string;
}): RideRepriceValidationResult {
  if (!params.quote) {
    return {
      ok: false,
      code: "RIDE_QUOTE_NOT_FOUND",
      message: RIDE_REPRICE_COPY.quoteMissing,
    };
  }

  const nowMs = params.nowIso ? Date.parse(params.nowIso) : Date.now();
  const expiresMs = params.quote.quoteExpiresAt
    ? Date.parse(params.quote.quoteExpiresAt)
    : Date.parse(params.quote.quotedAt) + DEFAULT_RIDE_QUOTE_TTL_MS;

  if (Number.isNaN(expiresMs) || nowMs >= expiresMs) {
    return {
      ok: false,
      code: "RIDE_QUOTE_EXPIRED",
      message: RIDE_REPRICE_COPY.quoteExpired,
    };
  }

  if (
    params.quote.estimatedPriceCents !== params.userConfirmedPriceCents ||
    params.draftEstimatedPriceCents !== params.userConfirmedPriceCents
  ) {
    return {
      ok: false,
      code: "RIDE_PRICE_CHANGED",
      message: RIDE_REPRICE_COPY.priceChanged,
    };
  }

  return {
    ok: true,
    confirmedPriceCents: params.userConfirmedPriceCents,
  };
}
