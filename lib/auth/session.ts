export const MEMBER_SESSION_COOKIE = "trip_member_session";
export const MEMBER_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export function readSessionToken(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie");

  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const [name, ...valueParts] = part.trim().split("=");
    if (name === MEMBER_SESSION_COOKIE) {
      return decodeURIComponent(valueParts.join("="));
    }
  }

  return null;
}

export function serializeMemberSessionCookie(
  token: string,
  expiresAt: Date,
): string {
  const secure =
    process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";

  return [
    `${MEMBER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Expires=${expiresAt.toUTCString()}`,
    `Max-Age=${MEMBER_SESSION_MAX_AGE_SECONDS}`,
  ].join("; ") + secure;
}

export function serializeClearedMemberSessionCookie(): string {
  const secure =
    process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";

  return [
    `${MEMBER_SESSION_COOKIE}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ].join("; ") + secure;
}
