import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { signCollabToken, verifyCollabToken } from "@/lib/collab/collab-token";
import {
  applyTripPlanToYDoc,
  colorForMember,
  readTripPlanFromYDoc,
} from "@/lib/collab/yjs-trip-doc";
import type { TripPlan } from "@/types/editorial-trip";

function makeTrip(): TripPlan {
  return {
    id: "trip-collab-test",
    title: "青岛周末海风行",
    destination: {
      name: "青岛",
      themeAccent: "cobalt",
      center: [120.3826, 36.0671],
    },
    dateRange: { start: "2026-12-12", end: "2026-12-13" },
    pace: "relaxed",
    days: [
      {
        dayIndex: 1,
        date: "2026-12-12",
        summary: "老城与海岸",
        items: [
          {
            id: "i1",
            name: "栈桥",
            category: "sight",
            coordinates: [120.3189, 36.0604],
            coverUrl: "/images/qingdao.jpg",
            durationMin: 60,
            tags: ["海边"],
          },
        ],
      },
      {
        dayIndex: 2,
        date: "2026-12-13",
        summary: "八大关漫步",
        items: [
          {
            id: "i2",
            name: "八大关",
            category: "sight",
            coordinates: [120.3489, 36.0554],
            coverUrl: "/images/qingdao.jpg",
            durationMin: 90,
            tags: ["建筑"],
          },
        ],
      },
    ],
  };
}

function setupPair(clientIdA: number, clientIdB: number, base: TripPlan) {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  docA.clientID = clientIdA;
  docB.clientID = clientIdB;

  applyTripPlanToYDoc(docA, base, "init");
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
  return { docA, docB };
}

function exchangeUpdates(docA: Y.Doc, docB: Y.Doc) {
  const updateA = Y.encodeStateAsUpdate(docA);
  const updateB = Y.encodeStateAsUpdate(docB);
  Y.applyUpdate(docA, updateB);
  Y.applyUpdate(docB, updateA);
}

describe("Yjs CRDT collaborative trip document & token", () => {
  it.each([
    [999999, 1],
    [1, 999999],
  ])(
    "merges concurrent edits on different days without clobbering (clientID %i vs %i)",
    (clientIdA, clientIdB) => {
      const base = makeTrip();
      const { docA, docB } = setupPair(clientIdA, clientIdB, base);

      const tripA = structuredClone(base);
      tripA.days[0]!.items.push({
        id: "i-a",
        name: "大学路咖啡",
        category: "cafe",
        coordinates: [120.33, 36.06],
        coverUrl: "/images/qingdao.jpg",
        durationMin: 45,
        tags: ["咖啡"],
      });
      applyTripPlanToYDoc(docA, tripA, "local-a");

      const tripB = structuredClone(base);
      tripB.days[1]!.items[0]!.durationMin = 120;
      tripB.days[1]!.summary = "八大关慢逛与咖啡";
      applyTripPlanToYDoc(docB, tripB, "local-b");

      exchangeUpdates(docA, docB);

      const mergedA = readTripPlanFromYDoc(docA, base);
      const mergedB = readTripPlanFromYDoc(docB, base);

      expect(mergedA.days[0]!.items.map((i) => i.id)).toEqual(["i1", "i-a"]);
      expect(mergedB.days[0]!.items.map((i) => i.id)).toEqual(["i1", "i-a"]);
      expect(mergedA.days[1]!.items[0]!.durationMin).toBe(120);
      expect(mergedB.days[1]!.items[0]!.durationMin).toBe(120);
      expect(mergedA.days[1]!.summary).toBe("八大关慢逛与咖啡");
      expect(mergedB.days[1]!.summary).toBe("八大关慢逛与咖啡");
    },
  );

  it.each([
    [999999, 1],
    [1, 999999],
  ])(
    "merges concurrent edits to different fields of the same item (clientID %i vs %i)",
    (clientIdA, clientIdB) => {
      const base = makeTrip();
      const { docA, docB } = setupPair(clientIdA, clientIdB, base);

      const tripA = structuredClone(base);
      tripA.days[0]!.items[0]!.name = "栈桥日落";
      tripA.days[0]!.items[0]!.tips = ["傍晚人少"];
      applyTripPlanToYDoc(docA, tripA, "local-a");

      const tripB = structuredClone(base);
      tripB.days[0]!.items[0]!.durationMin = 105;
      tripB.days[0]!.items[0]!.aiNote = "建议带外套";
      applyTripPlanToYDoc(docB, tripB, "local-b");

      exchangeUpdates(docA, docB);

      const mergedA = readTripPlanFromYDoc(docA, base);
      const mergedB = readTripPlanFromYDoc(docB, base);

      for (const merged of [mergedA, mergedB]) {
        const item = merged.days[0]!.items[0]!;
        expect(item.name).toBe("栈桥日落");
        expect(item.tips).toEqual(["傍晚人少"]);
        expect(item.durationMin).toBe(105);
        expect(item.aiNote).toBe("建议带外套");
      }
    },
  );

  it.each([
    [999999, 1],
    [1, 999999],
  ])(
    "preserves edits to an existing item when another client appends on the same day (clientID %i vs %i)",
    (clientIdA, clientIdB) => {
      const base = makeTrip();
      const { docA, docB } = setupPair(clientIdA, clientIdB, base);

      const tripA = structuredClone(base);
      tripA.days[0]!.items.push({
        id: "i-same-day",
        name: "琴屿路",
        category: "sight",
        coordinates: [120.325, 36.058],
        coverUrl: "/images/qingdao.jpg",
        durationMin: 40,
        tags: ["日落"],
      });
      applyTripPlanToYDoc(docA, tripA, "local-a");

      const tripB = structuredClone(base);
      tripB.days[0]!.items[0]!.durationMin = 110;
      tripB.days[0]!.items[0]!.name = "栈桥清晨";
      applyTripPlanToYDoc(docB, tripB, "local-b");

      exchangeUpdates(docA, docB);

      const mergedA = readTripPlanFromYDoc(docA, base);
      const mergedB = readTripPlanFromYDoc(docB, base);

      for (const merged of [mergedA, mergedB]) {
        expect(merged.days[0]!.items.map((i) => i.id)).toEqual(["i1", "i-same-day"]);
        expect(merged.days[0]!.items[0]!.durationMin).toBe(110);
        expect(merged.days[0]!.items[0]!.name).toBe("栈桥清晨");
        expect(merged.days[0]!.items[1]!.name).toBe("琴屿路");
      }
    },
  );

  it("emits no spurious updates when applying an unchanged trip plan and deletes cleared optional fields", () => {
    const base = makeTrip();
    base.days[0]!.items[0]!.tips = ["带上相机"];
    const doc = new Y.Doc();
    applyTripPlanToYDoc(doc, base, "init");

    let updates = 0;
    doc.on("update", () => {
      updates += 1;
    });

    applyTripPlanToYDoc(doc, structuredClone(base), "noop");
    expect(updates).toBe(0);

    const cleared = structuredClone(base);
    delete cleared.days[0]!.items[0]!.tips;
    applyTripPlanToYDoc(doc, cleared, "clear-tips");
    expect(updates).toBe(1);
    expect(readTripPlanFromYDoc(doc, base).days[0]!.items[0]!.tips).toBeUndefined();
  });

  it("signs and verifies short-lived collab tokens scoped to tripId", () => {
    const token = signCollabToken(
      {
        tripId: "trip-123",
        memberId: "mem-1",
        memberName: "林远",
        role: "organizer",
      },
      120,
    );
    const valid = verifyCollabToken(token, "trip-123");
    expect(valid).toMatchObject({
      tripId: "trip-123",
      memberId: "mem-1",
      role: "organizer",
    });
    expect(verifyCollabToken(token, "trip-other")).toBeNull();
    expect(verifyCollabToken(`${token}tamper`, "trip-123")).toBeNull();
    expect(colorForMember("mem-1")).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
