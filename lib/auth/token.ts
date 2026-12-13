import { createHash, randomBytes } from "node:crypto";

const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function createOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createRecoveryCode(): string {
  const bytes = randomBytes(12);
  let raw = "";
  for (let i = 0; i < 12; i += 1) {
    raw += RECOVERY_CODE_ALPHABET[bytes[i]! & 31];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase();
}

export function hashRecoveryCode(raw: string): string {
  return hashOpaqueToken(`recovery:${normalizeRecoveryCode(raw)}`);
}
