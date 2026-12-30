import { createHmac, timingSafeEqual } from "node:crypto";

export type CollabTokenPayload = {
  tripId: string;
  memberId: string;
  memberName: string;
  role: "organizer" | "member";
  exp: number;
};

function getCollabSecret(): string {
  const secret =
    process.env.COLLAB_TOKEN_SECRET?.trim() ||
    process.env.CONFIRMATION_TOKEN_SECRET?.trim();
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("生产环境必须配置 COLLAB_TOKEN_SECRET 或 CONFIRMATION_TOKEN_SECRET");
  }
  return "dev-local-collab-secret-change-in-production";
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlDecode(input: string): string {
  const padded = input + "=".repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
    "utf8",
  );
}

export function signCollabToken(
  payload: Omit<CollabTokenPayload, "exp">,
  ttlSeconds = 600,
): string {
  const fullPayload: CollabTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + Math.max(60, ttlSeconds),
  };
  const encoded = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = createHmac("sha256", getCollabSecret())
    .update(encoded)
    .digest();
  return `${encoded}.${base64UrlEncode(sig)}`;
}

export function verifyCollabToken(
  token: string,
  expectedTripId?: string,
): CollabTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded = "", providedSigB64 = ""] = parts;
  if (!encoded || !providedSigB64) return null;

  let expectedSig: Buffer;
  try {
    expectedSig = createHmac("sha256", getCollabSecret())
      .update(encoded)
      .digest();
  } catch {
    return null;
  }

  const providedSig = Buffer.from(
    providedSigB64.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - (providedSigB64.length % 4)) % 4),
    "base64",
  );
  if (providedSig.length !== expectedSig.length) return null;
  if (!timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as CollabTokenPayload;
    if (!parsed.tripId || !parsed.memberId || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (expectedTripId && parsed.tripId !== expectedTripId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
