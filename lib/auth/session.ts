export const MEMBER_SESSION_COOKIE = "trip_member_session";
export const MEMBER_SESSIONS_COOKIE = "trip_member_sessions";
export const MEMBER_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export const CLIENT_PLATFORM_HEADER = "x-client-platform";
export const ANDROID_APP_PLATFORM = "android-app";
export const WECHAT_MINIPROGRAM_PLATFORM = "wechat-miniprogram";
export const SESSION_TRANSPORT_HEADER = "x-session-transport";
export const TRIP_SESSIONS_HEADER = "x-trip-sessions";
const MAX_MULTI_TRIP_SESSIONS = 20;

export function isMobileTokenClient(request: Request): boolean {
  const platform = request.headers
    .get(CLIENT_PLATFORM_HEADER)
    ?.trim()
    .toLowerCase();
  if (
    platform === ANDROID_APP_PLATFORM ||
    platform === WECHAT_MINIPROGRAM_PLATFORM
  ) {
    return true;
  }
  const transport = request.headers
    .get(SESSION_TRANSPORT_HEADER)
    ?.trim()
    .toLowerCase();
  return transport === "bearer";
}

export function readBearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (!auth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

function readCookieValue(request: Request, cookieName: string): string | null {
  const cookieHeader = request.headers.get("cookie");

  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const [name, ...valueParts] = part.trim().split("=");
    if (name === cookieName) {
      return decodeURIComponent(valueParts.join("="));
    }
  }

  return null;
}

function parseSessionTokenPairs(raw: string | null): Record<string, string> {
  if (!raw) {
    return {};
  }

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }

  const map: Record<string, string> = {};
  let count = 0;
  for (const entry of decoded.split(",")) {
    if (count >= MAX_MULTI_TRIP_SESSIONS) break;
    const colon = entry.indexOf(":");
    if (colon <= 0) continue;
    const tripId = entry.slice(0, colon).trim();
    const token = entry.slice(colon + 1).trim();
    if (tripId && token) {
      map[tripId] = token;
      count += 1;
    }
  }
  return map;
}

export function readHeaderSessionTokenMap(
  request: Request,
): Record<string, string> {
  return parseSessionTokenPairs(request.headers.get(TRIP_SESSIONS_HEADER));
}

export function readSessionTokenMap(request: Request): Record<string, string> {
  const cookieMap = parseSessionTokenPairs(
    readCookieValue(request, MEMBER_SESSIONS_COOKIE),
  );
  const headerMap = readHeaderSessionTokenMap(request);
  return {
    ...cookieMap,
    ...headerMap,
  };
}

export function readSessionToken(
  request: Request,
  tripId?: string,
): string | null {
  const bearer = readBearerToken(request);
  if (bearer) {
    return bearer;
  }
  if (tripId) {
    const mapped = readSessionTokenMap(request)[tripId];
    if (mapped) {
      return mapped;
    }
  }
  return readCookieValue(request, MEMBER_SESSION_COOKIE);
}

export function readAllSessionTokens(request: Request): string[] {
  const tokens = new Set<string>();
  const bearer = readBearerToken(request);
  if (bearer) {
    tokens.add(bearer);
  }
  const map = readSessionTokenMap(request);
  for (const token of Object.values(map)) {
    if (token) tokens.add(token);
  }
  const legacy = readCookieValue(request, MEMBER_SESSION_COOKIE);
  if (legacy) {
    tokens.add(legacy);
  }
  return Array.from(tokens);
}

export function buildMobileSessionPayload(
  request: Request,
  token: string | null | undefined,
  expiresAt?: Date | null,
): { sessionToken?: string; sessionExpiresAt?: string } {
  if (!isMobileTokenClient(request) || !token) {
    return {};
  }
  return {
    sessionToken: token,
    ...(expiresAt ? { sessionExpiresAt: expiresAt.toISOString() } : {}),
  };
}

export function serializeMemberSessionCookie(
  token: string,
  expiresAt: Date,
): string {
  const secure =
    process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";

  return (
    [
      `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
      "HttpOnly",
      "SameSite=Lax",
      "Path=/",
      `Expires=${expiresAt.toUTCString()}`,
      `Max-Age=${MEMBER_SESSION_MAX_AGE_SECONDS}`,
    ].join("; ") + secure
  );
}

export function serializeClearedMemberSessionCookie(): string {
  const secure =
    process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";

  return (
    [
      `${MEMBER_SESSION_COOKIE}=`,
      "HttpOnly",
      "SameSite=Lax",
      "Path=/",
      "Max-Age=0",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    ].join("; ") + secure
  );
}

function serializeSessionMapCookie(
  entries: Array<[string, string]>,
  expiresAt: Date,
): string {
  const secure =
    process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";
  const encoded = encodeURIComponent(
    entries.map(([id, token]) => `${id}:${token}`).join(","),
  );
  return (
    [
      `${MEMBER_SESSIONS_COOKIE}=${encoded}`,
      "HttpOnly",
      "SameSite=Lax",
      "Path=/",
      `Expires=${expiresAt.toUTCString()}`,
      `Max-Age=${MEMBER_SESSION_MAX_AGE_SECONDS}`,
    ].join("; ") + secure
  );
}

function serializeClearedSessionMapCookie(): string {
  const secure =
    process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";
  return (
    [
      `${MEMBER_SESSIONS_COOKIE}=`,
      "HttpOnly",
      "SameSite=Lax",
      "Path=/",
      "Max-Age=0",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    ].join("; ") + secure
  );
}

export function buildSessionSetCookies(
  request: Request,
  tripId: string,
  token: string,
  expiresAt: Date,
): string[] {
  const current = readSessionTokenMap(request);
  const filtered = Object.entries(current).filter(([id]) => id !== tripId);
  const entry: [string, string] = [tripId, token];
  const nextEntries: Array<[string, string]> = [
    ...filtered,
    entry,
  ].slice(-MAX_MULTI_TRIP_SESSIONS);

  return [
    serializeMemberSessionCookie(token, expiresAt),
    serializeSessionMapCookie(nextEntries, expiresAt),
  ];
}

export function buildClearedSessionSetCookies(
  request: Request,
  tripId?: string,
): string[] {
  if (!tripId) {
    return [
      serializeClearedMemberSessionCookie(),
      serializeClearedSessionMapCookie(),
    ];
  }
  const current = readSessionTokenMap(request);
  const remaining = Object.entries(current).filter(([id]) => id !== tripId);
  const expiresAt = new Date(
    Date.now() + MEMBER_SESSION_MAX_AGE_SECONDS * 1000,
  );
  return [
    serializeClearedMemberSessionCookie(),
    remaining.length > 0
      ? serializeSessionMapCookie(remaining, expiresAt)
      : serializeClearedSessionMapCookie(),
  ];
}
