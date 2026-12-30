import {
  createHash,
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scryptCallback);

const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function createOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function getAuthPepper(): string {
  return (
    process.env.AUTH_TOKEN_PEPPER?.trim() ||
    process.env.CONFIRMATION_TOKEN_SECRET?.trim() ||
    "dev-local-auth-pepper-change-in-production"
  );
}

export function hashWithPepper(value: string, namespace = "auth"): string {
  return createHmac("sha256", getAuthPepper())
    .update(`${namespace}:${value}`)
    .digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[1]!;
  const expectedHex = parts[2]!;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(derived, expected);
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
  return hashWithPepper(normalizeRecoveryCode(raw), "recovery");
}

export function createNumericOtp(length = 6): string {
  const safeLen = Math.max(4, Math.min(8, length));
  const bytes = randomBytes(safeLen);
  let out = "";
  for (let i = 0; i < safeLen; i += 1) {
    out += String(bytes[i]! % 10);
  }
  return out;
}

export function createPinCode(): string {
  return createNumericOtp(4);
}

export function normalizePinCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

export function hashPinCode(raw: string): string {
  return hashWithPepper(normalizePinCode(raw), "pin");
}

const WEAK_PINS = new Set([
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  "1234", "4321", "2345", "5432", "3456", "6543", "4567", "7654", "5678", "8765",
  "6789", "9876", "0123", "3210", "1212", "2121", "1122", "2211",
]);

export function validatePersonalPin(
  raw: string,
): { valid: true; pin: string } | { valid: false; reason: string } {
  const pin = raw.trim();
  if (!/^\d{4}$/.test(pin)) {
    return { valid: false, reason: "个人口令必须是 4 位纯数字" };
  }
  if (WEAK_PINS.has(pin)) {
    return { valid: false, reason: "口令过于简单，请避免连续或重复数字（如 1234、0000）" };
  }
  return { valid: true, pin };
}

export function hashPersonalPin(
  tripId: string,
  memberId: string,
  pin: string,
): string {
  return hashWithPepper(`${tripId}:${memberId}:${pin.trim()}`, "personal-pin");
}

export function verifyPersonalPin(
  tripId: string,
  memberId: string,
  pin: string,
  expectedHash: string,
): boolean {
  const actual = Buffer.from(hashPersonalPin(tripId, memberId, pin), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length || actual.length === 0) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

export type CalendarFeedTokenPayload = {
  tripId: string;
  memberId: string;
  personalOnly: boolean;
};

export function createCalendarFeedToken(
  payload: CalendarFeedTokenPayload,
): string {
  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hashWithPepper(data, "calendar-feed");
  return `${data}.${sig}`;
}

export function verifyCalendarFeedToken(
  token: string,
): CalendarFeedTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data = "", sigHex = ""] = parts;
  if (!data || !sigHex) return null;
  const expectedHex = hashWithPepper(data, "calendar-feed");
  const a = Buffer.from(sigHex, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length || a.length === 0) return null;
  if (!timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8"),
    ) as CalendarFeedTokenPayload;
    if (!parsed.tripId || !parsed.memberId || typeof parsed.personalOnly !== "boolean") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
