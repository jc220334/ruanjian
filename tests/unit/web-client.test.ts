import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dateTime,
  identityKey,
  money,
  request,
  RequestError,
} from "@/lib/web-client";

afterEach(() => vi.unstubAllGlobals());
describe("C web client", () => {
  it("uses Cookie credentials without a demo header for member sessions", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ data: { memberId: "real" } })),
      );
    vi.stubGlobal("fetch", fetcher);
    await request("/api/session?tripId=real", "");
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      credentials: "same-origin",
    });
    expect(fetcher.mock.calls[0][1].headers).not.toHaveProperty(
      "X-Demo-Member-Id",
    );
  });
  it("isolates demo identities by trip and preserves cents", () => {
    expect(identityKey("one")).not.toBe(identityKey("two"));
    expect(money(10001)).toContain("100.01");
    expect(dateTime("2026-12-06T14:44:00Z")).toContain("22:44");
  });
  it("sends the current demo identity and disables caching", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ data: { ok: true } })));
    vi.stubGlobal("fetch", fetcher);
    expect(await request("/api/example", "member-b")).toEqual({ ok: true });
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      cache: "no-store",
      headers: { "X-Demo-Member-Id": "member-b" },
    });
  });
  it("keeps version and business conflicts distinguishable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: "VERSION_CONFLICT", message: "新版本" },
          }),
          { status: 409 },
        ),
      ),
    );
    await expect(request("/api/example", "member-a")).rejects.toMatchObject({
      status: 409,
      code: "VERSION_CONFLICT",
    });
  });
  it("does not retry potentially mutating requests automatically", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("network"));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      request("/api/example", "member-a", { method: "POST" }),
    ).rejects.toBeInstanceOf(RequestError);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
