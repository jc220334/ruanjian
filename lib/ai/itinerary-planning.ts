export type ItineraryProfile = "safe" | "experience" | "budget";

export type ItineraryPlace = {
  id?: string | null;
  name: string;
  address?: string | null;
  city?: string | null;
  category?: string | null;
  latitude: number;
  longitude: number;
  openingHours?: string | null;
  ticketPriceCents?: number | null;
};

export type ItineraryStop = {
  place: ItineraryPlace;
  startAt: string;
  endAt: string;
  travelFromPreviousMinutes: number;
  estimatedTravelCostCents: number;
  reason: string;
};

export type UnscheduledPlace = {
  place: ItineraryPlace;
  reason: string;
};

export type ItinerarySchedule = {
  stops: ItineraryStop[];
  unscheduled: UnscheduledPlace[];
  visitOrder: string[];
};

type TimeWindow = {
  startMinute: number;
  endMinute: number;
};

type OpeningRule = {
  known: boolean;
  raw: string | null;
  windows: TimeWindow[];
  allowedWeekdays: Set<number> | null;
  closedWeekdays: Set<number>;
};

type DayWindow = {
  dayMidnightMs: number;
  startMs: number;
  endMs: number;
  weekday: number;
};

const SHANGHAI_OFFSET_MINUTES = 8 * 60;
const MINUTE_MS = 60_000;

function localDateParts(epochMs: number) {
  const shifted = new Date(
    epochMs + SHANGHAI_OFFSET_MINUTES * MINUTE_MS,
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday: shifted.getUTCDay(),
  };
}

function localMidnightMs(epochMs: number): number {
  const shifted = new Date(
    epochMs + SHANGHAI_OFFSET_MINUTES * MINUTE_MS,
  );
  return (
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) -
    SHANGHAI_OFFSET_MINUTES * MINUTE_MS
  );
}

function formatShanghai(epochMs: number): string {
  const shifted = new Date(
    epochMs + SHANGHAI_OFFSET_MINUTES * MINUTE_MS,
  );
  const date = [
    String(shifted.getUTCFullYear()).padStart(4, "0"),
    String(shifted.getUTCMonth() + 1).padStart(2, "0"),
    String(shifted.getUTCDate()).padStart(2, "0"),
  ].join("-");
  const time = [
    String(shifted.getUTCHours()).padStart(2, "0"),
    String(shifted.getUTCMinutes()).padStart(2, "0"),
    String(shifted.getUTCSeconds()).padStart(2, "0"),
  ].join(":");
  return `${date}T${time}+08:00`;
}

function weekdayFromChinese(value: string): number {
  if (value === "日" || value === "天") return 0;
  return ["一", "二", "三", "四", "五", "六"].indexOf(value) + 1;
}

function parseClock(hour: string, minute: string): number | null {
  const h = Number(hour);
  const m = Number(minute);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 24 || m > 59) {
    return null;
  }
  if (h === 24 && m !== 0) return null;
  return Math.min(24 * 60 - 1, h * 60 + m);
}

/**
 * Parses the common opening-hours formats returned by Baidu POI data.
 * Unknown formats stay unknown instead of being treated as all-day open.
 */
export function parseOpeningHours(raw: string | null | undefined): OpeningRule {
  const normalized = (raw ?? "")
    .trim()
    .replaceAll("：", ":")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replaceAll("～", "-");

  if (!normalized) {
    return {
      known: false,
      raw: null,
      windows: [],
      allowedWeekdays: null,
      closedWeekdays: new Set<number>(),
    };
  }

  const windows: TimeWindow[] = [];
  if (/全天开放|24\s*小时|全日开放/.test(normalized)) {
    windows.push({ startMinute: 0, endMinute: 24 * 60 - 1 });
  }

  const clockPattern =
    /(?:^|[^\d])(\d{1,2}):(\d{2})\s*(?:-|至)\s*(\d{1,2}):(\d{2})/g;
  for (const match of normalized.matchAll(clockPattern)) {
    const startMinute = parseClock(match[1], match[2]);
    const endMinute = parseClock(match[3], match[4]);
    if (startMinute === null || endMinute === null) continue;
    if (endMinute > startMinute) {
      windows.push({ startMinute, endMinute });
    } else if (endMinute < startMinute) {
      // Overnight venues are represented as two local-day windows.
      windows.push({
        startMinute,
        endMinute: 24 * 60 - 1,
      });
      windows.push({
        startMinute: 0,
        endMinute,
      });
    }
  }

  const closedWeekdays = new Set<number>();
  for (const match of normalized.matchAll(
    /周([一二三四五六日天])[^，。,；;\d]{0,8}(?:闭馆|闭园|休息|不开放)/g,
  )) {
    closedWeekdays.add(weekdayFromChinese(match[1]));
  }

  let allowedWeekdays: Set<number> | null = null;
  const rangeMatch = /周([一二三四五六日天])\s*(?:至|-)\s*周([一二三四五六日天])/.exec(
    normalized,
  );
  if (rangeMatch) {
    const start = weekdayFromChinese(rangeMatch[1]);
    const end = weekdayFromChinese(rangeMatch[2]);
    allowedWeekdays = new Set<number>();
    let day = start;
    for (let i = 0; i < 7; i += 1) {
      allowedWeekdays.add(day);
      if (day === end) break;
      day = (day + 1) % 7;
    }
  }

  const known =
    windows.length > 0 ||
    closedWeekdays.size > 0 ||
    allowedWeekdays !== null;
  return {
    known,
    raw: normalized,
    windows:
      windows.length > 0
        ? windows
        : known
          ? [{ startMinute: 9 * 60, endMinute: 18 * 60 }]
          : [],
    allowedWeekdays,
    closedWeekdays,
  };
}

function openingWindowsForWeekday(
  rule: OpeningRule,
  weekday: number,
): TimeWindow[] {
  if (!rule.known) return [];
  if (rule.closedWeekdays.has(weekday)) return [];
  if (rule.allowedWeekdays && !rule.allowedWeekdays.has(weekday)) return [];
  return rule.windows;
}

export function isPlaceOpenOnDate(
  openingHours: string | null | undefined,
  date: string,
): boolean | null {
  const rule = parseOpeningHours(openingHours);
  if (!rule.known) return null;
  const parsed = Date.parse(
    /T\d{2}:\d{2}/.test(date) ? date : `${date}T12:00:00+08:00`,
  );
  if (!Number.isFinite(parsed)) return null;
  return openingWindowsForWeekday(rule, localDateParts(parsed).weekday).length > 0;
}

function haversineKm(a: ItineraryPlace, b: ItineraryPlace): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function estimateTravel(
  from: ItineraryPlace | null,
  to: ItineraryPlace,
  profile: ItineraryProfile,
  travelerCount: number,
): { minutes: number; costCents: number; distanceKm: number } {
  if (!from) return { minutes: 0, costCents: 0, distanceKm: 0 };
  const distanceKm = haversineKm(from, to);

  if (profile === "budget" && distanceKm <= 1.5) {
    return {
      distanceKm,
      minutes: Math.max(8, Math.round(distanceKm * 15)),
      costCents: 0,
    };
  }
  if (profile === "budget") {
    return {
      distanceKm,
      minutes: Math.max(15, Math.round(distanceKm * 4.5 + 10)),
      costCents: Math.round(Math.max(1, travelerCount) * 200),
    };
  }

  const minutesPerKm = profile === "safe" ? 3 : 2.8;
  const pricePerKmCents = profile === "safe" ? 280 : 320;
  return {
    distanceKm,
    minutes: Math.max(10, Math.round(distanceKm * minutesPerKm + 8)),
    costCents: Math.round(800 + distanceKm * pricePerKmCents),
  };
}

function buildDayWindows(
  startMs: number,
  endMs: number,
  profile: ItineraryProfile,
): DayWindow[] {
  const transferBufferMinutes =
    profile === "safe" ? 90 : profile === "experience" ? 60 : 30;
  const firstDay = localMidnightMs(startMs);
  const lastDay = localMidnightMs(endMs);
  const windows: DayWindow[] = [];

  for (
    let dayStart = firstDay;
    dayStart <= lastDay;
    dayStart += 24 * 60 * MINUTE_MS
  ) {
    const parts = localDateParts(dayStart + 12 * 60 * MINUTE_MS);
    const daytimeStart = dayStart + 8.5 * 60 * MINUTE_MS;
    const daytimeEnd = dayStart + 18.5 * 60 * MINUTE_MS;
    const earliest =
      dayStart === firstDay
        ? Math.max(
            startMs + transferBufferMinutes * MINUTE_MS,
            daytimeStart,
          )
        : daytimeStart;
    const latest =
      dayStart === lastDay
        ? Math.min(
            endMs - transferBufferMinutes * MINUTE_MS,
            daytimeEnd,
          )
        : daytimeEnd;

    if (latest - earliest >= 30 * MINUTE_MS) {
      windows.push({
        dayMidnightMs: dayStart,
        startMs: earliest,
        endMs: latest,
        weekday: parts.weekday,
      });
    }
  }

  if (windows.length === 0 && endMs > startMs) {
    return [
      {
        dayMidnightMs: localMidnightMs(startMs),
        startMs,
        endMs,
        weekday: localDateParts(startMs).weekday,
      },
    ];
  }
  return windows;
}

function visitDurationMinutes(
  profile: ItineraryProfile,
  placeCount: number,
  dayWindows: DayWindow[],
): number {
  const preferred =
    profile === "safe" ? 90 : profile === "experience" ? 90 : 60;
  const maximum =
    profile === "safe" ? 135 : profile === "experience" ? 150 : 90;
  const totalMinutes = dayWindows.reduce(
    (sum, window) => sum + (window.endMs - window.startMs) / MINUTE_MS,
    0,
  );
  const roughTravelReserve = Math.max(15, placeCount > 1 ? 25 : 0);
  const fairShare = Math.floor(
    (totalMinutes / Math.max(1, placeCount + 1) - roughTravelReserve) * 0.85,
  );
  return Math.max(30, Math.min(maximum, preferred, fairShare || preferred));
}

function nextWeekday(weekday: number): number {
  return (weekday + 1) % 7;
}

function routeReason(params: {
  profile: ItineraryProfile;
  openingRule: OpeningRule;
  weekday: number;
  travelMinutes: number;
  ticketPriceCents: number | null;
}): string {
  const closedNextDay =
    params.openingRule.known &&
    openingWindowsForWeekday(
      params.openingRule,
      nextWeekday(params.weekday),
    ).length === 0;
  if (closedNextDay) return "避开次日闭馆，优先安排";
  if ((params.ticketPriceCents ?? 0) >= 10_000 && params.profile === "budget") {
    return "结合票价与开放时段安排";
  }
  if (params.travelMinutes >= 30) return "兼顾开放时间与路程";
  if (params.profile === "budget") return "优先步行或公共交通顺路安排";
  if (params.profile === "experience") return "优先保留完整体验时段";
  return "先排早闭馆与顺路景点";
}

/**
 * Converts an unordered attraction wishlist into a time-aware schedule.
 * Click order is deliberately ignored unless it is supplied as an AI preference.
 */
export function buildItinerarySchedule(params: {
  places: readonly ItineraryPlace[];
  startAt: string;
  endAt: string;
  profile: ItineraryProfile;
  preferredOrder?: readonly string[];
  travelerCount?: number;
  lodging?: ItineraryPlace | null;
}): ItinerarySchedule {
  const startMs = Date.parse(params.startAt);
  const endMs = Date.parse(params.endAt);
  const validPlaces = params.places.filter(
    (place) =>
      place.name.trim().length > 0 &&
      Number.isFinite(place.latitude) &&
      Number.isFinite(place.longitude),
  );
  if (
    validPlaces.length === 0 ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    endMs <= startMs
  ) {
    return {
      stops: [],
      unscheduled: validPlaces.map((place) => ({
        place,
        reason: "旅行时间窗口无效，无法生成游览时段",
      })),
      visitOrder: [],
    };
  }

  const dayWindows = buildDayWindows(startMs, endMs, params.profile);
  const durationMinutes = visitDurationMinutes(
    params.profile,
    validPlaces.length,
    dayWindows,
  );
  const preferredIndex = new Map(
    (params.preferredOrder ?? []).map((name, index) => [
      name.trim().toLocaleLowerCase("zh-CN"),
      index,
    ]),
  );
  const preferredCount = preferredIndex.size;
  let remaining = validPlaces.map((place) => ({
    place,
    openingRule: parseOpeningHours(place.openingHours),
  }));
  const stops: ItineraryStop[] = [];

  for (const day of dayWindows) {
    let cursorMs = day.startMs;
    let previousPlace: ItineraryPlace | null = params.lodging ?? null;

    while (remaining.length > 0 && cursorMs < day.endMs) {
      const options = remaining
        .map((item) => {
          const openingWindows = item.openingRule.known
            ? openingWindowsForWeekday(item.openingRule, day.weekday)
            : null;
          if (openingWindows && openingWindows.length === 0) return null;

          const travel = estimateTravel(
            previousPlace,
            item.place,
            params.profile,
            params.travelerCount ?? 1,
          );
          const returnTravel = params.lodging
            ? estimateTravel(
                item.place,
                params.lodging,
                params.profile,
                params.travelerCount ?? 1,
              )
            : { minutes: 0, distanceKm: 0, costCents: 0 };
          const returnMs = returnTravel.minutes * MINUTE_MS;
          const arrivalMs =
            cursorMs + travel.minutes * MINUTE_MS;
          const durationMs = durationMinutes * MINUTE_MS;
          let startCandidate = arrivalMs;
          let endCandidate = startCandidate + durationMs;

          if (openingWindows) {
            let matched = false;
            for (const openingWindow of openingWindows) {
              const opensAt =
                day.dayMidnightMs +
                openingWindow.startMinute * MINUTE_MS;
              const closesAt =
                day.dayMidnightMs +
                openingWindow.endMinute * MINUTE_MS;
              const start = Math.max(arrivalMs, opensAt);
              if (
                start + durationMs <= closesAt &&
                start + durationMs + returnMs <= day.endMs
              ) {
                startCandidate = start;
                endCandidate = start + durationMs;
                matched = true;
                break;
              }
            }
            if (!matched) return null;
          } else if (endCandidate + returnMs > day.endMs) {
            return null;
          }

          const preference = preferredIndex.get(
            item.place.name.trim().toLocaleLowerCase("zh-CN"),
          );
          const waitingMinutes = Math.max(
            0,
            Math.round((startCandidate - arrivalMs) / MINUTE_MS),
          );
          const ticketYuan = (item.place.ticketPriceCents ?? 0) / 100;
          const closedNextDay =
            item.openingRule.known &&
            openingWindowsForWeekday(
              item.openingRule,
              nextWeekday(day.weekday),
            ).length === 0
              ? 1
              : 0;
          const scarcityPenalty = closedNextDay * 90;
          const unknownPenalty = item.openingRule.known ? 0 : 18;
          // An explicit AI order is the primary preference; distance and
          // opening-hours scoring still repair it when that order is infeasible.
          const orderPenalty =
            preferredCount === 0
              ? 0
              : preference === undefined || waitingMinutes > 120
                ? 1000 + preferredCount * 10_000
                : preference * 10_000;
          const base =
            waitingMinutes * 0.35 +
            travel.distanceKm * 28 +
            returnTravel.distanceKm * 28 +
            scarcityPenalty +
            unknownPenalty +
            orderPenalty;

          const score =
            params.profile === "budget"
              ? base +
                (travel.costCents + returnTravel.costCents) / 100 * 0.45 +
                ticketYuan * 0.65
              : params.profile === "experience"
                ? base * 0.72 +
                  (travel.costCents + returnTravel.costCents) / 100 * 0.12 +
                  ticketYuan * 0.06
                : base +
                  (travel.costCents + returnTravel.costCents) / 100 * 0.22 +
                  ticketYuan * 0.14;

          return {
            ...item,
            travel,
            startMs: startCandidate,
            endMs: endCandidate,
            score,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((left, right) => left.score - right.score);

      const chosen = options[0];
      if (!chosen) break;

      stops.push({
        place: chosen.place,
        startAt: formatShanghai(chosen.startMs),
        endAt: formatShanghai(chosen.endMs),
        travelFromPreviousMinutes: chosen.travel.minutes,
        estimatedTravelCostCents: chosen.travel.costCents,
        reason: routeReason({
          profile: params.profile,
          openingRule: chosen.openingRule,
          weekday: day.weekday,
          travelMinutes: chosen.travel.minutes,
          ticketPriceCents: chosen.place.ticketPriceCents ?? null,
        }),
      });
      cursorMs = chosen.endMs;
      previousPlace = chosen.place;
      remaining = remaining.filter(
        (item) => item.place !== chosen.place,
      );
    }
  }

  return {
    stops,
    unscheduled: remaining.map((item) => ({
      place: item.place,
      reason: item.openingRule.known
        ? "开放时段与旅行时间不足，需要改期、延长时间或替换"
        : "缺少开放时间且行程余量不足，请核对后调整",
    })),
    visitOrder: stops.map((stop) => stop.place.name),
  };
}

/**
 * Lightweight order used only for the map's route preview. It follows the
 * same opening-hours and distance priorities without pretending to know the
 * selected candidate plan's final visit time.
 */
export function sortPlacesForVisitPreview(
  places: readonly ItineraryPlace[],
  profile: ItineraryProfile = "safe",
): ItineraryPlace[] {
  const remaining = [...places];
  const ordered: ItineraryPlace[] = [];
  let previous: ItineraryPlace | null = null;

  while (remaining.length > 0) {
    const ranked = remaining
      .map((place, inputIndex) => {
        const rule = parseOpeningHours(place.openingHours);
        const openingWindows = rule.known ? rule.windows : [];
        const openingMinute =
          openingWindows.length > 0
            ? Math.min(...openingWindows.map((window) => window.startMinute))
            : 9 * 60;
        const closingMinute =
          openingWindows.length > 0
            ? Math.min(...openingWindows.map((window) => window.endMinute))
            : 18 * 60;
        const travel = estimateTravel(previous, place, profile, 1);
        const ticketYuan = (place.ticketPriceCents ?? 0) / 100;
        const score =
          closingMinute * 0.3 +
          Math.max(0, openingMinute - 9 * 60) * 0.18 +
          travel.distanceKm * (profile === "budget" ? 65 : 35) +
          (profile === "budget" ? ticketYuan * 1.2 : ticketYuan * 0.12) +
          (rule.known ? 0 : 45) +
          inputIndex * 0.001;
        return { place, score };
      })
      .sort((left, right) => left.score - right.score);
    const next = ranked[0].place;
    ordered.push(next);
    previous = next;
    remaining.splice(remaining.indexOf(next), 1);
  }

  return ordered;
}
