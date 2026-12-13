import { NextResponse } from "next/server";

import type { ApiError, ApiSuccess } from "@/types/trip";

export function createRequestId(): string {
  return `req_${crypto.randomUUID()}`;
}

export function apiSuccess<T>(data: T, status = 200): NextResponse<ApiSuccess<T>> {
  return NextResponse.json(
    {
      data,
      meta: {
        requestId: createRequestId(),
        updatedAt: new Date().toISOString(),
      },
    },
    { status },
  );
}

export function apiError(
  status: number,
  code: string,
  message: string,
  field?: string,
): NextResponse<ApiError> {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        ...(field ? { field } : {}),
      },
    },
    { status },
  );
}

export function appendSetCookie<T>(
  response: NextResponse<T>,
  cookie: string,
): NextResponse<T> {
  response.headers.append("Set-Cookie", cookie);
  return response;
}

export function appendSetCookies<T>(
  response: NextResponse<T>,
  cookies: string[],
): NextResponse<T> {
  for (const cookie of cookies) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}
