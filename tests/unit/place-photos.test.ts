import { beforeEach, describe, expect, it, vi } from "vitest";

import { inferCityProfile } from "@/lib/editorial-trips";
import {
  classifyPlaceVisual,
  matchLocalPlacePhoto,
  splitScheduleTitle,
} from "@/lib/place-photos";
import {
  resetPlacePhotoCacheForTests,
  resolvePlacePhoto,
} from "@/lib/services/place-photo-service";

describe("place photo catalog, title cleaning & Wikimedia resolver", () => {
  beforeEach(() => {
    resetPlacePhotoCacheForTests();
  });

  it("strips repetitive generic schedule suffixes while keeping specific tags", () => {
    expect(
      splitScheduleTitle("栈桥景区 · 先排早闭馆与顺路景点"),
    ).toEqual({
      displayName: "栈桥景区",
      scheduleTag: null,
      isGenericReason: true,
    });
    expect(
      splitScheduleTitle("白沙河运动公园 · 兼顾开放时间与路程"),
    ).toEqual({
      displayName: "白沙河运动公园",
      scheduleTag: null,
      isGenericReason: true,
    });
    expect(
      splitScheduleTitle("青岛啤酒博物馆 · 避开周一闭馆"),
    ).toEqual({
      displayName: "青岛啤酒博物馆",
      scheduleTag: "避开周一闭馆",
      isGenericReason: false,
    });
    expect(splitScheduleTitle("第一天人民公园")).toEqual({
      displayName: "第一天人民公园",
      scheduleTag: null,
      isGenericReason: false,
    });
  });

  it("matches unique local photos per Qingdao spot without repeating or mis-matching across cities", () => {
    const used = new Set<string>();
    const zhanqiao = matchLocalPlacePhoto({
      name: "栈桥景区 · 先排早闭馆与顺路景点",
      city: "青岛",
      usedUrls: used,
    });
    const badaguan = matchLocalPlacePhoto({
      name: "八大关风景区 · 先排早闭馆与顺路景点",
      city: "青岛",
      usedUrls: used,
    });
    const coastal = matchLocalPlacePhoto({
      name: "海滨风景区 · 先排早闭馆与顺路景点",
      city: "青岛",
      usedUrls: used,
    });
    const beach = matchLocalPlacePhoto({
      name: "青岛第三海水浴场 · 先排早闭馆与顺路景点",
      city: "青岛",
      usedUrls: used,
    });
    const jimo = matchLocalPlacePhoto({
      name: "即墨古城",
      city: "青岛",
      usedUrls: used,
    });
    const baisha = matchLocalPlacePhoto({
      name: "白沙河运动公园",
      city: "青岛",
      usedUrls: used,
    });
    const beer = matchLocalPlacePhoto({
      name: "青岛啤酒博物馆",
      city: "青岛",
      usedUrls: used,
    });

    expect(zhanqiao?.url).toBe("/images/china/qingdao-zhanqiao.jpg");
    expect(badaguan?.url).toBe("/images/china/qingdao-badaguan.jpg");
    expect(coastal?.url).toBe("/images/china/qingdao-xiaomaidao.jpg");
    // Same photo already used by coastal -> dedupe skips it instead of repeating
    expect(beach).toBeNull();
    expect(jimo).toBeNull();
    expect(baisha).toBeNull();
    expect(beer?.url).toBe("/images/china/qingdao-beer-museum.jpg");

    // Cross-city safety: Qingdao photo should never match in Hangzhou
    expect(
      matchLocalPlacePhoto({
        name: "栈桥",
        city: "杭州",
      }),
    ).toBeNull();
  });

  it("classifies place visuals into accurate journal seal categories", () => {
    expect(classifyPlaceVisual("即墨古城").kind).toBe("heritage");
    expect(classifyPlaceVisual("白沙河运动公园").kind).toBe("park");
    expect(classifyPlaceVisual("青岛啤酒博物馆").kind).toBe("museum");
    expect(classifyPlaceVisual("青岛第三海水浴场").kind).toBe("coastal");
    expect(classifyPlaceVisual("船歌鱼水饺").kind).toBe("dining");
    expect(classifyPlaceVisual("春熙路亚朵酒店").kind).toBe("lodging");
  });

  it("resolves Wikimedia thumbnails, filters svg/maps, and caches misses", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          query: {
            pages: {
              "1": {
                index: 1,
                title: "即墨古城map",
                thumbnail: {
                  source:
                    "https://upload.wikimedia.org/wikipedia/commons/jimo_map.svg",
                },
              },
              "2": {
                index: 2,
                title: "即墨古城",
                thumbnail: {
                  source:
                    "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Jimo_Ancient_City.jpg/480px-Jimo_Ancient_City.jpg",
                },
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const first = await resolvePlacePhoto({
      name: "即墨古城",
      city: "青岛",
      mode: "live",
      fetchImpl: fetchMock,
    });
    expect(first.status).toBe("found");
    expect(first.source).toBe("wikimedia");
    expect(first.url).toContain("Jimo_Ancient_City.jpg");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await resolvePlacePhoto({
      name: "即墨古城",
      city: "青岛",
      mode: "live",
      fetchImpl: fetchMock,
    });
    expect(second.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("assigns distinct cover images for ancient town vs Qingdao and falls back by theme", () => {
    const qingdao = inferCityProfile("青岛");
    const ancientTown = inferCityProfile("近郊古镇");
    expect(ancientTown.coverUrl).toBe("/images/china/suzhou-water-town.jpg");
    expect(ancientTown.coverUrl).not.toBe(qingdao.coverUrl);
    expect(inferCityProfile("未知海岛").coverUrl).toBe(
      "/images/china/qingdao-xiaomaidao.jpg",
    );
  });
});
