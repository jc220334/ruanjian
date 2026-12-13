import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as externalLinksRoute } from "@/app/api/trips/[tripId]/external-links/route";
import {
  isAllowedExternalQueryUrl,
  listExternalQueryLinks,
} from "@/lib/services/external-links";

function request(params?: {
  memberId?: string;
  category?: string;
}): Request {
  const query = new URLSearchParams({
    tripId: "demo-five-person",
    ...(params?.category ? { category: params.category } : {}),
  });
  return new Request(
    `http://localhost/api/trips/demo-five-person/external-links?${query}`,
    {
      headers: {
        "X-Demo-Member-Id": params?.memberId ?? "member-a",
      },
    },
  );
}

beforeEach(() => {
  vi.stubEnv("TRIP_DATA_MODE", "mock");
});

describe("B3 external query links", () => {
  it("returns official links without transaction capabilities", async () => {
    const response = await externalLinksRoute(request(), {
      params: Promise.resolve({ tripId: "demo-five-person" }),
    });
    const payload = (await response.json()) as {
      data: {
        links: Array<{ id: string; category: string; url: string }>;
        noTransactionBoundary: string;
      };
    };

    expect(response.status).toBe(200);
    expect(payload.data.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "rail-12306",
          category: "rail",
        }),
      ]),
    );
    expect(payload.data.links).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: "hotel" }),
      ]),
    );
    expect(payload.data.noTransactionBoundary).toContain("不购票");
  });

  it("filters categories and only allows registered HTTPS hosts", () => {
    const flights = listExternalQueryLinks("flight");
    expect(flights.length).toBeGreaterThan(0);
    expect(flights.every((link) => link.category === "flight")).toBe(true);
    expect(isAllowedExternalQueryUrl("https://www.ceair.com/")).toBe(true);
    expect(isAllowedExternalQueryUrl("https://example.com/phish")).toBe(
      false,
    );
    expect(isAllowedExternalQueryUrl("http://www.ceair.com/")).toBe(false);
  });

  it("rejects malformed categories", async () => {
    const response = await externalLinksRoute(
      request({ category: "hotel" }),
      {
        params: Promise.resolve({ tripId: "demo-five-person" }),
      },
    );
    expect(response.status).toBe(400);
  });
});
