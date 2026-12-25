import { describe, expect, it } from "vitest";

import { dedupePlaces, placeIdentityKey } from "@/lib/place-dedupe";

describe("place refresh de-duplication", () => {
  it("deduplicates by Baidu UID and excludes already shown or selected places", () => {
    const shown = [
      {
        id: "place-1",
        name: "成都武侯祠博物馆",
        latitude: 30.65,
        longitude: 104.05,
      },
    ];
    const selected = [
      {
        id: "place-2",
        name: "成都博物馆",
        latitude: 30.657,
        longitude: 104.06,
      },
    ];
    const incoming = [
      shown[0]!,
      selected[0]!,
      {
        id: "place-3",
        name: "杜甫草堂",
        latitude: 30.66,
        longitude: 104.03,
      },
      {
        id: "place-3",
        name: "杜甫草堂重复结果",
        latitude: 30.66,
        longitude: 104.03,
      },
    ];

    expect(dedupePlaces(incoming, [...shown, ...selected])).toEqual([
      {
        id: "place-3",
        name: "杜甫草堂",
        latitude: 30.66,
        longitude: 104.03,
      },
    ]);
  });

  it("falls back to normalized name and coordinates without UID", () => {
    const first = {
      name: " 文殊院 ",
      latitude: 30.68135,
      longitude: 104.07915,
    };
    expect(placeIdentityKey(first)).toBe(
      placeIdentityKey({
        name: "文殊院",
        latitude: 30.681351,
        longitude: 104.079149,
      }),
    );
  });

  it("deduplicates the same attraction even when Baidu returns different UIDs", () => {
    const existing = [
      {
        id: "uid-page-1",
        name: "成都武侯祠博物馆",
        latitude: 30.65,
        longitude: 104.05,
      },
    ];
    const incoming = [
      {
        id: "uid-page-2",
        name: "武侯祠",
        latitude: 30.6503,
        longitude: 104.0502,
      },
      {
        id: "uid-page-3",
        name: "成都武侯祠博物馆",
        latitude: 30.6501,
        longitude: 104.0501,
      },
    ];

    expect(dedupePlaces(incoming, existing)).toEqual([]);
  });
});
