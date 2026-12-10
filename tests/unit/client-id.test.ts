import { afterEach, describe, expect, it, vi } from "vitest";

import { createClientId } from "@/lib/client-id";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("client-side identifiers", () => {
  it("supports plain HTTP LAN browsers without crypto.randomUUID", () => {
    vi.stubGlobal("crypto", {
      getRandomValues(bytes: Uint8Array) {
        bytes.fill(7);
        return bytes;
      },
    });
    const id = createClientId();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
