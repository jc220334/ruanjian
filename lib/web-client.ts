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
/** Live AI 请求（视觉提取、行中变更、方案生成）建议使用的超时时间。 */
export const LONG_REQUEST_TIMEOUT_MS = {
  extract: 150_000,
  changes: 90_000,
  plans: 120_000,
} as const;

function statusFallbackMessage(status: number): { code: string; message: string } {
  if (status === 413)
    return {
      code: "PAYLOAD_TOO_LARGE",
      message: "上传内容过大，请减少截图数量或压缩图片后重试。",
    };
  if (status === 429)
    return { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试。" };
  if (status === 502 || status === 503 || status === 504)
    return {
      code: "UPSTREAM_UNAVAILABLE",
      message: "服务暂时不可用或上游处理超时，请稍后重试。",
    };
  if (status >= 500)
    return { code: "INTERNAL_ERROR", message: `服务器错误（HTTP ${status}），请稍后重试。` };
  return { code: "UNKNOWN", message: `请求失败（HTTP ${status}），请重试。` };
}

export async function request<T>(
  path: string,
  memberId: string,
  options: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const { timeoutMs = 20000, ...fetchOptions } = options;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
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
    const text = await response.text();
    let body: (ApiSuccess<T> & ApiError) | undefined;
    if (text) {
      try {
        body = JSON.parse(text) as ApiSuccess<T> & ApiError;
      } catch {
        body = undefined;
      }
    }
    if (!response.ok) {
      const fallback = statusFallbackMessage(response.status);
      throw new RequestError(
        response.status,
        body?.error?.code ?? fallback.code,
        body?.error?.message ?? fallback.message,
      );
    }
    if (!body)
      throw new RequestError(
        response.status,
        "INVALID_RESPONSE",
        "服务器返回了无法识别的响应，请稍后重试。",
      );
    return body.data;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    if (timedOut)
      throw new RequestError(
        0,
        "REQUEST_TIMEOUT",
        `处理超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请稍后重试。`,
      );
    throw new RequestError(
      0,
      "NETWORK_ERROR",
      "连接中断，请检查网络后重试。",
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 复制文本到剪贴板。局域网 HTTP（非安全上下文）下 navigator.clipboard 不可用，
 * 自动降级为 execCommand("copy")。返回 false 表示需要用户手动复制。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function" &&
      (typeof window === "undefined" || window.isSecureContext !== false)
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-1000px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

/** 从“预算400元以内”“5个人预算人均400元”“¥800”“预算控制在 600”等原文中尝试解析金额（分）。 */
export function parseBudgetCents(text: string): number | undefined {
  const patterns = [
    /[¥￥]\s*(\d+(?:\.\d+)?)\s*(万|[kK千])?/,
    /(\d+(?:\.\d+)?)\s*(?:(万|[kK千])\s*(?:元|块|rmb|RMB)?|(元|块|rmb|RMB))/,
    /(?:预算|人均|花费|不超过|以内|上限|最多|控制在)[^0-9¥￥]{0,6}(\d+(?:\.\d+)?)\s*(万|[kK千])?/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    let value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (match[2] === "万") value *= 10000;
    else if (match[2]) value *= 1000;
    return Math.round(value * 100);
  }
  return undefined;
}
