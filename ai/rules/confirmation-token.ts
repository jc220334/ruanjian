import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export type HumanConfirmableAction =
  | "select_plan"
  | "publish_plan_version"
  | "confirm_ride_order"
  | "cancel_ride_order"
  | "confirm_booking_payment"
  | "cancel_booking";

export type ConfirmationTokenClaims = {
  nonce: string;
  tripId: string;
  actorMemberId: string;
  action: HumanConfirmableAction;
  draftId: string;
  confirmedPriceCents?: number;
  issuedAtMs: number;
  expiresAtMs: number;
};

export type VerifyConfirmationTokenResult =
  | { valid: true; claims: ConfirmationTokenClaims }
  | { valid: false; code: "USER_CONFIRMATION_REQUIRED"; reason: string };

export type ConfirmationTokenService = {
  issueConfirmationToken: (params: {
    tripId: string;
    actorMemberId: string;
    action: HumanConfirmableAction;
    draftId: string;
    confirmedPriceCents?: number;
  }) => string;
  verifyConfirmationToken: (params: {
    token: string;
    expectedTripId: string;
    expectedActorMemberId: string;
    expectedAction: HumanConfirmableAction;
    expectedDraftId: string;
    expectedPriceCents?: number;
  }) => VerifyConfirmationTokenResult;
};

/**
 * Creates a single-use HMAC-SHA256 confirmation token service that binds each user
 * confirmation click to a specific trip, actor, action, draftId, optional price, and TTL.
 */
export function createConfirmationTokenService(options?: {
  secret?: string;
  ttlMs?: number;
  now?: () => number;
}): ConfirmationTokenService {
  const secret =
    options?.secret ?? randomBytes(32).toString("hex");
  if (secret.length < 16) {
    throw new Error("ConfirmationTokenService secret 长度至少需要 16 个字符");
  }
  const ttlMs = options?.ttlMs ?? 5 * 60_000;
  const now = options?.now ?? (() => Date.now());
  const consumedNonces = new Set<string>();

  const signPayload = (payloadB64: string): string =>
    createHmac("sha256", secret).update(payloadB64).digest("hex");

  return {
    issueConfirmationToken(params) {
      const issuedAtMs = now();
      const claims: ConfirmationTokenClaims = {
        nonce: randomUUID(),
        tripId: params.tripId,
        actorMemberId: params.actorMemberId,
        action: params.action,
        draftId: params.draftId,
        ...(params.confirmedPriceCents !== undefined
          ? { confirmedPriceCents: params.confirmedPriceCents }
          : {}),
        issuedAtMs,
        expiresAtMs: issuedAtMs + ttlMs,
      };
      const payloadB64 = Buffer.from(JSON.stringify(claims), "utf8").toString(
        "base64url",
      );
      const signature = signPayload(payloadB64);
      return `${payloadB64}.${signature}`;
    },

    verifyConfirmationToken(params) {
      const dotIdx = params.token.indexOf(".");
      if (dotIdx <= 0 || dotIdx === params.token.length - 1) {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "确认令牌格式非法",
        };
      }

      const payloadB64 = params.token.slice(0, dotIdx);
      const actualSigHex = params.token.slice(dotIdx + 1);
      const expectedSigHex = signPayload(payloadB64);

      const actualBuf = Buffer.from(actualSigHex, "utf8");
      const expectedBuf = Buffer.from(expectedSigHex, "utf8");
      if (
        actualBuf.length !== expectedBuf.length ||
        !timingSafeEqual(actualBuf, expectedBuf)
      ) {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "确认令牌签名校验失败",
        };
      }

      let claims: ConfirmationTokenClaims;
      try {
        claims = JSON.parse(
          Buffer.from(payloadB64, "base64url").toString("utf8"),
        ) as ConfirmationTokenClaims;
      } catch {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "确认令牌载荷解析失败",
        };
      }

      if (now() > claims.expiresAtMs) {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "确认令牌已过期，请重新点击确认",
        };
      }

      if (consumedNonces.has(claims.nonce)) {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "确认令牌仅限单次使用，禁止重放",
        };
      }

      if (
        claims.tripId !== params.expectedTripId ||
        claims.actorMemberId !== params.expectedActorMemberId ||
        claims.action !== params.expectedAction ||
        claims.draftId !== params.expectedDraftId
      ) {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: "确认令牌绑定目标与当前操作不匹配",
        };
      }

      if (
        params.expectedPriceCents !== undefined &&
        claims.confirmedPriceCents !== params.expectedPriceCents
      ) {
        return {
          valid: false,
          code: "USER_CONFIRMATION_REQUIRED",
          reason: `价格已变化（确认价=${claims.confirmedPriceCents ?? "unset"}，当前=${params.expectedPriceCents}），请重新确认`,
        };
      }

      consumedNonces.add(claims.nonce);
      return { valid: true, claims };
    },
  };
}
