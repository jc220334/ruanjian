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

describe("Yjs CRDT collaborative trip document & token", () => {
  it("merges concurrent edits from two collaborators on different days without conflict", () => {
    const base = makeTrip();
    const docA = new Y.Doc();
    const docB = new Y.Doc();

    applyTripPlanToYDoc(docA, base, "init");
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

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

    // Exchange Yjs updates bidirectionally
    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);
    Y.applyUpdate(docA, updateB);
    Y.applyUpdate(docB, updateA);

    const mergedA = readTripPlanFromYDoc(docA, base);
    const mergedB = readTripPlanFromYDoc(docB, base);

    expect(mergedA.days[0]!.items.map((i) => i.id)).toContain("i-a");
    expect(mergedB.days[0]!.items.map((i) => i.id)).toContain("i-a");
    expect(mergedA.days[1]!.items[0]!.durationMin).toBe(120);
    expect(mergedB.days[1]!.summary).toBe("八大关慢逛与咖啡");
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
