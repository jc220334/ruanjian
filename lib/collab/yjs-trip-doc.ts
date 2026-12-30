import * as Y from "yjs";

import type { DaySchedule, ItineraryItem, TripPlan } from "@/types/editorial-trip";

export type CollaboratorAwareness = {
  memberId: string;
  name: string;
  color: string;
  activeDayIndex: number;
  selectedItemId: string | null;
  hoveredItemId: string | null;
  updatedAt: number;
};

const COLLAB_COLORS = [
  "#2563eb",
  "#dc2626",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#db2777",
  "#0891b2",
  "#4f46e5",
];

export function colorForMember(memberId: string): string {
  let hash = 0;
  for (let i = 0; i < memberId.length; i += 1) {
    hash = (hash * 31 + memberId.charCodeAt(i)) >>> 0;
  }
  return COLLAB_COLORS[hash % COLLAB_COLORS.length]!;
}

function writeItemToYMap(map: Y.Map<unknown>, item: ItineraryItem): void {
  map.set("id", item.id);
  map.set("name", item.name);
  map.set("category", item.category);
  map.set("coordinates", JSON.stringify(item.coordinates));
  map.set("coordSystem", item.coordSystem ?? "gcj02");
  map.set("coverUrl", item.coverUrl);
  if (item.blurhash !== undefined) map.set("blurhash", item.blurhash);
  if (item.startTime !== undefined) map.set("startTime", item.startTime);
  map.set("durationMin", item.durationMin);
  map.set("tags", JSON.stringify(item.tags ?? []));
  if (item.aiNote !== undefined) map.set("aiNote", item.aiNote);
  if (item.address !== undefined) map.set("address", item.address);
  if (item.openHours !== undefined) map.set("openHours", item.openHours);
  if (item.openAlert !== undefined) map.set("openAlert", item.openAlert);
  if (item.tips !== undefined) map.set("tips", JSON.stringify(item.tips));
  if (item.estimatedCostYuan !== undefined) {
    map.set("estimatedCostYuan", item.estimatedCostYuan);
  }
  if (item.isBranch !== undefined) map.set("isBranch", item.isBranch);
  if (item.participants !== undefined) {
    map.set("participants", JSON.stringify(item.participants));
  }
}

function readItemFromYMap(map: Y.Map<unknown>): ItineraryItem | null {
  const id = map.get("id");
  const name = map.get("name");
  if (typeof id !== "string" || typeof name !== "string") return null;

  let coordinates: [number, number] = [116.4074, 39.9042];
  const rawCoords = map.get("coordinates");
  if (typeof rawCoords === "string") {
    try {
      const parsed = JSON.parse(rawCoords) as [number, number];
      if (Array.isArray(parsed) && parsed.length === 2) {
        coordinates = [Number(parsed[0]), Number(parsed[1])];
      }
    } catch {
      // keep default
    }
  }

  let tags: string[] = [];
  const rawTags = map.get("tags");
  if (typeof rawTags === "string") {
    try {
      const parsed = JSON.parse(rawTags);
      if (Array.isArray(parsed)) tags = parsed.map(String);
    } catch {
      tags = [];
    }
  }

  let tips: string[] | undefined;
  const rawTips = map.get("tips");
  if (typeof rawTips === "string") {
    try {
      const parsed = JSON.parse(rawTips);
      if (Array.isArray(parsed)) tips = parsed.map(String);
    } catch {
      tips = undefined;
    }
  }

  let participants: string[] | undefined;
  const rawParticipants = map.get("participants");
  if (typeof rawParticipants === "string") {
    try {
      const parsed = JSON.parse(rawParticipants);
      if (Array.isArray(parsed)) participants = parsed.map(String);
    } catch {
      participants = undefined;
    }
  }

  const categoryRaw = map.get("category");
  const category: ItineraryItem["category"] =
    categoryRaw === "food" ||
    categoryRaw === "hotel" ||
    categoryRaw === "cafe" ||
    categoryRaw === "transit"
      ? categoryRaw
      : "sight";

  const coordSysRaw = map.get("coordSystem");

  return {
    id,
    name,
    category,
    coordinates,
    coordSystem: coordSysRaw === "bd09" ? "bd09" : "gcj02",
    coverUrl: typeof map.get("coverUrl") === "string" ? (map.get("coverUrl") as string) : "",
    ...(typeof map.get("blurhash") === "string" ? { blurhash: map.get("blurhash") as string } : {}),
    ...(typeof map.get("startTime") === "string" ? { startTime: map.get("startTime") as string } : {}),
    durationMin: typeof map.get("durationMin") === "number" ? (map.get("durationMin") as number) : 60,
    tags,
    ...(typeof map.get("aiNote") === "string" ? { aiNote: map.get("aiNote") as string } : {}),
    ...(typeof map.get("address") === "string" ? { address: map.get("address") as string } : {}),
    ...(typeof map.get("openHours") === "string" ? { openHours: map.get("openHours") as string } : {}),
    ...(typeof map.get("openAlert") === "string" ? { openAlert: map.get("openAlert") as string } : {}),
    ...(tips ? { tips } : {}),
    ...(typeof map.get("estimatedCostYuan") === "number"
      ? { estimatedCostYuan: map.get("estimatedCostYuan") as number }
      : {}),
    ...(typeof map.get("isBranch") === "boolean"
      ? { isBranch: map.get("isBranch") as boolean }
      : {}),
    ...(participants ? { participants } : {}),
  };
}

export function applyTripPlanToYDoc(
  doc: Y.Doc,
  trip: TripPlan,
  origin: string = "local",
): void {
  doc.transact(() => {
    const meta = doc.getMap<unknown>("meta");
    meta.set("id", trip.id);
    if (meta.get("title") !== trip.title) meta.set("title", trip.title);
    if (meta.get("subtitle") !== trip.subtitle) meta.set("subtitle", trip.subtitle ?? "");
    meta.set("destination", JSON.stringify(trip.destination));
    meta.set("dateRange", JSON.stringify(trip.dateRange));
    meta.set("pace", trip.pace);

    const yDays = doc.getArray<Y.Map<unknown>>("days");

    // Synchronize days array structurally by index while preserving concurrent item edits
    for (let dIdx = 0; dIdx < trip.days.length; dIdx += 1) {
      const day = trip.days[dIdx]!;
      let yDay: Y.Map<unknown>;
      if (dIdx < yDays.length) {
        yDay = yDays.get(dIdx);
      } else {
        yDay = new Y.Map<unknown>();
        yDay.set("items", new Y.Array<Y.Map<unknown>>());
        yDays.push([yDay]);
      }

      if (yDay.get("dayIndex") !== day.dayIndex) yDay.set("dayIndex", day.dayIndex);
      if (yDay.get("date") !== day.date) yDay.set("date", day.date);
      if (yDay.get("summary") !== day.summary) yDay.set("summary", day.summary);

      let yItems = yDay.get("items") as Y.Array<Y.Map<unknown>> | undefined;
      if (!(yItems instanceof Y.Array)) {
        yItems = new Y.Array<Y.Map<unknown>>();
        yDay.set("items", yItems);
      }

      const existingIds = yItems.toArray().map((m) => String(m.get("id") ?? ""));
      const nextIds = day.items.map((item) => item.id);
      const sameOrder =
        existingIds.length === nextIds.length &&
        existingIds.every((id, i) => id === nextIds[i]);

      if (sameOrder) {
        for (let i = 0; i < day.items.length; i += 1) {
          const currentMap = yItems.get(i);
          const current = readItemFromYMap(currentMap);
          const target = day.items[i]!;
          if (JSON.stringify(current) !== JSON.stringify(target)) {
            writeItemToYMap(currentMap, target);
          }
        }
      } else {
        // Reconcile items keeping existing Y.Map instances where ids match
        const byId = new Map<string, Y.Map<unknown>>();
        for (let i = 0; i < yItems.length; i += 1) {
          const m = yItems.get(i);
          const id = m.get("id");
          if (typeof id === "string") byId.set(id, m);
        }
        const replacement: Y.Map<unknown>[] = day.items.map((item) => {
          const reused = byId.get(item.id);
          if (reused) {
            const clone = new Y.Map<unknown>();
            writeItemToYMap(clone, item);
            return clone;
          }
          const created = new Y.Map<unknown>();
          writeItemToYMap(created, item);
          return created;
        });
        yItems.delete(0, yItems.length);
        if (replacement.length > 0) {
          yItems.push(replacement);
        }
      }
    }

    if (yDays.length > trip.days.length) {
      yDays.delete(trip.days.length, yDays.length - trip.days.length);
    }
  }, origin);
}

export function readTripPlanFromYDoc(doc: Y.Doc, fallbackTrip: TripPlan): TripPlan {
  const meta = doc.getMap<unknown>("meta");
  const yDays = doc.getArray<Y.Map<unknown>>("days");

  if (yDays.length === 0) {
    return fallbackTrip;
  }

  let destination = fallbackTrip.destination;
  const rawDest = meta.get("destination");
  if (typeof rawDest === "string") {
    try {
      destination = JSON.parse(rawDest) as TripPlan["destination"];
    } catch {
      destination = fallbackTrip.destination;
    }
  }

  const days: DaySchedule[] = [];
  for (let i = 0; i < yDays.length; i += 1) {
    const yDay = yDays.get(i);
    const yItems = yDay.get("items");
    const items: ItineraryItem[] = [];
    if (yItems instanceof Y.Array) {
      for (let j = 0; j < yItems.length; j += 1) {
        const parsed = readItemFromYMap(yItems.get(j) as Y.Map<unknown>);
        if (parsed) items.push(parsed);
      }
    }
    days.push({
      dayIndex: typeof yDay.get("dayIndex") === "number" ? (yDay.get("dayIndex") as number) : i + 1,
      date: typeof yDay.get("date") === "string" ? (yDay.get("date") as string) : fallbackTrip.days[i]?.date ?? "",
      summary: typeof yDay.get("summary") === "string" ? (yDay.get("summary") as string) : "",
      items,
    });
  }

  return {
    ...fallbackTrip,
    title: typeof meta.get("title") === "string" ? (meta.get("title") as string) : fallbackTrip.title,
    subtitle:
      typeof meta.get("subtitle") === "string"
        ? (meta.get("subtitle") as string) || fallbackTrip.subtitle
        : fallbackTrip.subtitle,
    destination,
    days,
  };
}
