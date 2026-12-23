import { describe, expect, it } from "vitest";

import {
  buildItinerarySchedule,
  isPlaceOpenOnDate,
  parseOpeningHours,
  sortPlacesForVisitPreview,
} from "@/lib/ai/itinerary-planning";

const places = [
  {
    name: "周一闭馆博物馆",
    address: "成都市武侯区",
    latitude: 30.645,
    longitude: 104.043,
    openingHours: "周二至周日 09:00-17:00（周一闭馆）",
    ticketPriceCents: 0,
  },
  {
    name: "晚场街区",
    address: "成都市锦江区",
    latitude: 30.657,
    longitude: 104.081,
    openingHours: "17:00-22:00",
    ticketPriceCents: 0,
  },
  {
    name: "早闭园景区",
    address: "成都市青羊区",
    latitude: 30.665,
    longitude: 104.056,
    openingHours: "09:00-15:00",
    ticketPriceCents: 6000,
  },
];

describe("AI itinerary planning", () => {
  it("ignores click order and schedules around opening hours and closure days", () => {
    const result = buildItinerarySchedule({
      places,
      startAt: "2026-12-21T09:00:00+08:00",
      endAt: "2026-12-22T20:00:00+08:00",
      profile: "experience",
      travelerCount: 2,
    });

    expect(result.stops.map((stop) => stop.place.name)).toEqual([
      "早闭园景区",
      "晚场街区",
      "周一闭馆博物馆",
    ]);
    expect(result.unscheduled).toEqual([]);
    expect(
      result.stops.find((stop) => stop.place.name === "周一闭馆博物馆")
        ?.startAt,
    ).toContain("2026-12-22T");
    for (let index = 1; index < result.stops.length; index += 1) {
      expect(Date.parse(result.stops[index].startAt)).toBeGreaterThanOrEqual(
        Date.parse(result.stops[index - 1].endAt),
      );
    }
  });

  it("repairs an AI order when it would waste time waiting for a late venue", () => {
    const result = buildItinerarySchedule({
      places,
      startAt: "2026-12-21T09:00:00+08:00",
      endAt: "2026-12-22T20:00:00+08:00",
      profile: "safe",
      preferredOrder: ["晚场街区", "周一闭馆博物馆", "早闭园景区"],
      travelerCount: 2,
    });

    expect(result.visitOrder).toEqual([
      "早闭园景区",
      "晚场街区",
      "周一闭馆博物馆",
    ]);
    expect(result.unscheduled).toEqual([]);
  });

  it("parses common opening-hour formats and keeps unknown data unknown", () => {
    expect(parseOpeningHours("09:00-17:00（周一闭馆）")).toMatchObject({
      known: true,
    });
    expect(isPlaceOpenOnDate("周一闭馆，09:00-17:00", "2026-12-21")).toBe(
      false,
    );
    expect(isPlaceOpenOnDate("全天开放", "2026-12-21")).toBe(true);
    expect(isPlaceOpenOnDate(null, "2026-12-21")).toBeNull();
  });

  it("builds a route preview from opening pressure rather than selection order", () => {
    expect(
      sortPlacesForVisitPreview(places).map((place) => place.name),
    ).toEqual([
      "早闭园景区",
      "周一闭馆博物馆",
      "晚场街区",
    ]);
  });

  it("uses the lodging as each day's origin and return point", () => {
    const lodging = {
      name: "春熙路酒店",
      address: "成都春熙路",
      latitude: 30.655,
      longitude: 104.08,
    };
    const result = buildItinerarySchedule({
      places: [
        {
          name: "城西远景点",
          latitude: 30.67,
          longitude: 103.92,
          openingHours: "09:00-18:00",
        },
        {
          name: "酒店附近景点",
          latitude: 30.656,
          longitude: 104.082,
          openingHours: "09:00-18:00",
        },
      ],
      startAt: "2026-12-21T09:00:00+08:00",
      endAt: "2026-12-21T19:00:00+08:00",
      profile: "safe",
      lodging,
    });

    expect(result.stops[0]?.place.name).toBe("酒店附近景点");
    expect(result.stops[0]?.travelFromPreviousMinutes).toBeGreaterThan(0);
    expect(result.unscheduled).toEqual([]);
  });
});
