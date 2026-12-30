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

function setIfChanged(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (map.doc === null || map.get(key) !== value) {
    map.set(key, value);
  }
}

function setOptionalIfChanged(
  map: Y.Map<unknown>,
  key: string,
  value: unknown,
): void {
  if (value === undefined) {
    if (map.doc !== null && map.has(key)) {
      map.delete(key);
    }
    return;
  }
  if (map.doc === null || map.get(key) !== value) {
    map.set(key, value);
  }
}

function writeItemToYMap(map: Y.Map<unknown>, item: ItineraryItem): void {
  setIfChanged(map, "id", item.id);
  setIfChanged(map, "name", item.name);
  setIfChanged(map, "category", item.category);
  setIfChanged(map, "coordinates", JSON.stringify(item.coordinates));
  setIfChanged(map, "coordSystem", item.coordSystem ?? "gcj02");
  setIfChanged(map, "coverUrl", item.coverUrl);
  setOptionalIfChanged(map, "blurhash", item.blurhash);
  setOptionalIfChanged(map, "startTime", item.startTime);
  setIfChanged(map, "durationMin", item.durationMin);
  setIfChanged(map, "tags", JSON.stringify(item.tags ?? []));
  setOptionalIfChanged(map, "aiNote", item.aiNote);
  setOptionalIfChanged(map, "address", item.address);
  setOptionalIfChanged(map, "openHours", item.openHours);
  setOptionalIfChanged(map, "openAlert", item.openAlert);
  setOptionalIfChanged(
    map,
    "tips",
    item.tips !== undefined ? JSON.stringify(item.tips) : undefined,
  );
  setOptionalIfChanged(map, "estimatedCostYuan", item.estimatedCostYuan);
  setOptionalIfChanged(map, "isBranch", item.isBranch);
  setOptionalIfChanged(
    map,
    "participants",
    item.participants !== undefined ? JSON.stringify(item.participants) : undefined,
  );
}

/**
 * Compute matched index pairs (oldIdx, newIdx) forming a longest common
 * subsequence of item IDs so existing Y.Map instances stay in place.
 */
function computeLcsPairs(
  existingIds: Array<string | null>,
  nextIds: string[],
): Array<[number, number]> {
  const m = existingIds.length;
  const n = nextIds.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = m - 1; i >= 0; i -= 1) {
    const oldId = existingIds[i];
    for (let j = n - 1; j >= 0; j -= 1) {
      if (oldId !== null && oldId === nextIds[j]) {
        dp[i]![j] = dp[i + 1]![j + 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const oldId = existingIds[i];
    if (oldId !== null && oldId === nextIds[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

function reconcileYItems(
  yItems: Y.Array<Y.Map<unknown>>,
  targetItems: ItineraryItem[],
): void {
  const existingIds: Array<string | null> = yItems.toArray().map((m) => {
    const id = m.get("id");
    return typeof id === "string" ? id : null;
  });
  const nextIds = targetItems.map((item) => item.id);
  const sameOrder =
    existingIds.length === nextIds.length &&
    existingIds.every((id, i) => id !== null && id === nextIds[i]);

  if (sameOrder) {
    for (let i = 0; i < targetItems.length; i += 1) {
      writeItemToYMap(yItems.get(i), targetItems[i]!);
    }
    return;
  }

  const pairs = computeLcsPairs(existingIds, nextIds);
  const matchedOld = new Set<number>();
  const matchedNew = new Set<number>();

  // 1. Update matched Y.Map instances in place (preserves concurrent field edits)
  for (const [oldIdx, newIdx] of pairs) {
    matchedOld.add(oldIdx);
    matchedNew.add(newIdx);
    writeItemToYMap(yItems.get(oldIdx), targetItems[newIdx]!);
  }

  // 2. Delete unmatched old entries in descending runs
  for (let i = existingIds.length - 1; i >= 0; i -= 1) {
    if (matchedOld.has(i)) continue;
    const end = i + 1;
    while (i > 0 && !matchedOld.has(i - 1)) {
      i -= 1;
    }
    yItems.delete(i, end - i);
  }

  // 3. Insert unmatched new items in ascending runs
  for (let j = 0; j < targetItems.length; j += 1) {
    if (matchedNew.has(j)) continue;
    const start = j;
    const batch: Y.Map<unknown>[] = [];
    while (j < targetItems.length && !matchedNew.has(j)) {
      const created = new Y.Map<unknown>();
      writeItemToYMap(created, targetItems[j]!);
      batch.push(created);
      j += 1;
    }
    yItems.insert(start, batch);
    j -= 1;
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
    setIfChanged(meta, "id", trip.id);
    setIfChanged(meta, "title", trip.title);
    setIfChanged(meta, "subtitle", trip.subtitle ?? "");
    setIfChanged(meta, "destination", JSON.stringify(trip.destination));
    setIfChanged(meta, "dateRange", JSON.stringify(trip.dateRange));
    setIfChanged(meta, "pace", trip.pace);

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

      setIfChanged(yDay, "dayIndex", day.dayIndex);
      setIfChanged(yDay, "date", day.date);
      setIfChanged(yDay, "summary", day.summary);

      let yItems = yDay.get("items") as Y.Array<Y.Map<unknown>> | undefined;
      if (!(yItems instanceof Y.Array)) {
        yItems = new Y.Array<Y.Map<unknown>>();
        yDay.set("items", yItems);
      }

      reconcileYItems(yItems, day.items);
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
