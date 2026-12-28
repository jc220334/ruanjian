import { describe, expect, it } from "vitest";

import {
  buildItinerarySchedule,
  estimateVisitDurationMinutes,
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

    expect(
      result.stops
        .filter((stop) => stop.kind === "place")
        .map((stop) => stop.place.name),
    ).toEqual(["早闭园景区", "晚场街区", "周一闭馆博物馆"]);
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

    const firstPlace = result.stops.find((stop) => stop.kind === "place");
    expect(firstPlace?.place.name).toBe("酒店附近景点");
    expect(firstPlace?.travelFromPreviousMinutes).toBeGreaterThan(0);
    expect(result.unscheduled).toEqual([]);
  });

  it("reserves breakfast, lunch and dinner every day without overlapping attractions", () => {
    const result = buildItinerarySchedule({
      places: [
        {
          name: "成都博物馆",
          latitude: 30.657,
          longitude: 104.063,
          openingHours: "09:00-18:00",
        },
      ],
      startAt: "2026-12-21T07:00:00+08:00",
      endAt: "2026-12-23T20:00:00+08:00",
      profile: "experience",
      travelerCount: 2,
    });

    const meals = result.stops.filter((stop) => stop.kind === "meal");
    const mealTitlesByDate = new Map<string, string[]>();
    for (const meal of meals) {
      const date = meal.startAt.slice(0, 10);
      mealTitlesByDate.set(date, [
        ...(mealTitlesByDate.get(date) ?? []),
        meal.place.name,
      ]);
    }
    expect(mealTitlesByDate.get("2026-12-21")).toEqual([
      "早餐时间",
      "午餐时间",
      "晚餐时间",
    ]);
    expect(mealTitlesByDate.get("2026-12-22")).toEqual([
      "早餐时间",
      "午餐时间",
      "晚餐时间",
    ]);
    expect(mealTitlesByDate.get("2026-12-23")).toEqual([
      "早餐时间",
      "午餐时间",
      "晚餐时间",
    ]);

    const places = result.stops.filter((stop) => stop.kind === "place");
    for (const place of places) {
      for (const meal of meals) {
        expect(
          Date.parse(place.endAt) <= Date.parse(meal.startAt) ||
            Date.parse(place.startAt) >= Date.parse(meal.endAt),
        ).toBe(true);
      }
    }
  });

  it("estimates different visit durations from attraction type and profile", () => {
    const place = (name: string) => ({
      name,
      latitude: 30.65,
      longitude: 104.06,
    });
    expect(
      estimateVisitDurationMinutes(
        place("城市主题乐园"),
        "experience",
        240,
      ),
    ).toBe(220);
    expect(
      estimateVisitDurationMinutes(
        place("成都博物馆"),
        "experience",
        240,
      ),
    ).toBe(95);
    expect(
      estimateVisitDurationMinutes(
        place("成都博物馆"),
        "budget",
        240,
      ),
    ).toBe(75);
    expect(
      estimateVisitDurationMinutes(place("人民公园"), "experience", 240),
    ).toBe(65);
    expect(
      estimateVisitDurationMinutes(place("宽窄巷子"), "experience", 240),
    ).toBe(45);
    expect(
      estimateVisitDurationMinutes(place("武侯祠"), "experience", 240),
    ).toBe(45);
  });

  it("records walking and paid taxi transport modes for itinerary legs", () => {
    const result = buildItinerarySchedule({
      places: [
        {
          name: "酒店旁公园",
          latitude: 30.652,
          longitude: 104.053,
          openingHours: "全天开放",
        },
        {
          name: "远郊景区",
          latitude: 30.4,
          longitude: 103.8,
          openingHours: "08:00-18:00",
        },
      ],
      startAt: "2027-01-10T07:00:00+08:00",
      endAt: "2027-01-10T22:00:00+08:00",
      profile: "safe",
      travelerCount: 2,
      lodging: {
        name: "春熙路酒店",
        latitude: 30.65,
        longitude: 104.05,
      },
    });
    const placeStops = result.stops.filter((stop) => stop.kind === "place");
    expect(placeStops.some((stop) => stop.travelMode === "walking")).toBe(true);
    const paidTaxi = placeStops.find(
      (stop) =>
        stop.travelMode === "driving" && stop.estimatedTravelCostCents > 0,
    );
    expect(paidTaxi).toBeDefined();
    expect(paidTaxi?.travelModeLabel).toBe("打车");
    expect(paidTaxi?.travelStartAt).toBeDefined();
    expect(paidTaxi?.travelEndAt).toBeDefined();
    expect(Date.parse(paidTaxi!.travelEndAt!)).toBeGreaterThan(
      Date.parse(paidTaxi!.travelStartAt!),
    );
  });

  it("distributes attractions across all travel days instead of packing early days", () => {
    const result = buildItinerarySchedule({
      places: ["第一站", "第二站", "第三站", "第四站"].map((name, index) => ({
        name,
        latitude: 30.65 + index * 0.002,
        longitude: 104.05 + index * 0.002,
        openingHours: "全天开放",
      })),
      startAt: "2027-01-01T08:00:00+08:00",
      endAt: "2027-01-04T20:00:00+08:00",
      profile: "safe",
      travelerCount: 2,
    });
    const placeDates = result.stops
      .filter((stop) => stop.kind === "place")
      .map((stop) => stop.startAt.slice(0, 10));
    expect(new Set(placeDates).size).toBe(4);
    expect(result.unscheduled).toEqual([]);
  });

  it("uses the morning gap for long-distance transport before lunch", () => {
    const result = buildItinerarySchedule({
      places: [
        {
          name: "任意远郊景区",
          latitude: 31.0,
          longitude: 103.62,
          openingHours: "08:00-17:30",
        },
      ],
      startAt: "2027-01-04T07:00:00+08:00",
      endAt: "2027-01-04T22:00:00+08:00",
      profile: "safe",
      travelerCount: 2,
      lodging: {
        name: "任意城市酒店",
        latitude: 30.65,
        longitude: 104.05,
      },
    });
    const visit = result.stops.find((stop) => stop.kind === "place");
    expect(visit?.travelMode).toBe("driving");
    expect(visit?.roundTrip).toBe(true);
    expect(visit?.includedMealLabels).toContain("午餐时间");
    expect(visit?.travelStartAt).toContain("T09:00:00");
    expect(Date.parse(visit!.travelEndAt!)).toBeLessThanOrEqual(
      Date.parse("2027-01-04T12:00:00+08:00"),
    );
    expect(visit?.startAt).toContain("T09:00:00");
    expect(Date.parse(visit!.endAt)).toBeGreaterThanOrEqual(
      Date.parse("2027-01-04T15:00:00+08:00"),
    );
    expect(
      result.stops.some(
        (stop) => stop.kind === "meal" && stop.mealType === "lunch",
      ),
    ).toBe(false);
  });
});
