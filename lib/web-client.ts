import type { ApiSuccess, ApiError } from "@/types/trip";

export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const identityKey = (tripId: string) => `weekend:demo:${tripId}`;
export function money(cents: number) {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
export function dateTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}
export async function request<T>(
  path: string,
  memberId: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const { timeoutMs = 20000, ...fetchOptions } = options;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      ...fetchOptions,
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(memberId ? { "X-Demo-Member-Id": memberId } : {}),
        ...options.headers,
      },
    });
    const body = (await response.json()) as ApiSuccess<T> & ApiError;
    if (!response.ok)
      throw new RequestError(
        response.status,
        body.error?.code ?? "UNKNOWN",
        body.error?.message ?? "请求失败，请重试",
      );
    return body.data;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(
      0,
      "NETWORK_ERROR",
      "连接中断或请求超时，请检查网络后重试。",
    );
  } finally {
    clearTimeout(timer);
  }
}
