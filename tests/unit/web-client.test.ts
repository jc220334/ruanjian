import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RequestError,
  copyText,
  parseBudgetCents,
  request,
} from "@/lib/web-client";

async function captureRequestError(promise: Promise<unknown>): Promise<RequestError> {
  try {
    await promise;
    throw new Error("Expected request to reject");
  } catch (error) {
    expect(error).toBeInstanceOf(RequestError);
    return error as RequestError;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("web-client request()", () => {
  it("maps non-JSON HTTP 413 HTML response to PAYLOAD_TOO_LARGE", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<html><body>413 Request Entity Too Large</body></html>", {
          status: 413,
          headers: { "Content-Type": "text/html" },
        }),
      ),
    );

    await expect(request("/api/trips/t1/extract", "")).rejects.toMatchObject({
      name: "Error",
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("maps non-JSON HTTP 500 response to INTERNAL_ERROR", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("Internal Server Error", {
          status: 500,
          headers: { "Content-Type": "text/plain" },
        }),
      ),
    );

    const err = await captureRequestError(
      request("/api/trips/t1/workspace", ""),
    );
    expect(err.status).toBe(500);
    expect(err.code).toBe("INTERNAL_ERROR");
  });

  it("maps AbortError from timeoutMs to REQUEST_TIMEOUT", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: unknown, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }),
    );

    const pending = captureRequestError(
      request("/api/trips/t1/changes", "", {
        timeoutMs: 5000,
      }),
    );
    await vi.advanceTimersByTimeAsync(5001);
    const err = await pending;
    expect(err.status).toBe(0);
    expect(err.code).toBe("REQUEST_TIMEOUT");
  });

  it("maps unexpected network failure to NETWORK_ERROR", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    const err = await captureRequestError(request("/api/trips/t1/plans", ""));
    expect(err.status).toBe(0);
    expect(err.code).toBe("NETWORK_ERROR");
  });

  it("preserves backend JSON error code and message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: false,
            error: {
              code: "VERSION_CONFLICT",
              message: "方案已更新，请刷新后重试",
            },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const err = await captureRequestError(
      request("/api/trips/t1/plans/p1/select", ""),
    );
    expect(err.status).toBe(409);
    expect(err.code).toBe("VERSION_CONFLICT");
    expect(err.message).toBe("方案已更新，请刷新后重试");
  });
});

describe("web-client copyText()", () => {
  it("uses navigator.clipboard.writeText in secure context", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", { isSecureContext: true });
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    const copied = await copyText("http://localhost:3000/invite");
    expect(copied).toBe(true);
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/invite");
  });

  it("falls back safely in non-secure LAN HTTP context without throwing", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("window", { isSecureContext: false });
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    // node 环境无 document 时安全返回 false，不触发 navigator.clipboard。
    await expect(copyText("http://192.168.1.10:3000/invite")).resolves.toBe(
      false,
    );
    expect(writeText).not.toHaveBeenCalled();

    // 有 document 时降级走 execCommand("copy")。
    const textarea = {
      value: "",
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
    };
    const execCommand = vi.fn().mockReturnValue(true);
    vi.stubGlobal("document", {
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
      createElement: vi.fn().mockReturnValue(textarea),
      execCommand,
    });

    await expect(copyText("http://192.168.1.10:3000/invite")).resolves.toBe(
      true,
    );
    expect(execCommand).toHaveBeenCalledWith("copy");
  });
});

describe("web-client parseBudgetCents()", () => {
  it("extracts RMB amounts accurately without matching leading headcounts or times", () => {
    expect(parseBudgetCents("预算400元以内")).toBe(40000);
    expect(parseBudgetCents("5个人预算人均400元")).toBe(40000);
    expect(parseBudgetCents("周日20点前，预算不超过1.5k")).toBe(150000);
    expect(parseBudgetCents("¥800")).toBe(80000);
    expect(parseBudgetCents("预算控制在 600")).toBe(60000);
    expect(parseBudgetCents("上限1.2万")).toBe(1200000);
    expect(parseBudgetCents("不设预算")).toBeUndefined();
  });
});
