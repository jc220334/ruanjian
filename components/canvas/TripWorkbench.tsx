"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AiCanvasDock } from "@/components/ai-dock/AiCanvasDock";
import { UndoChangeBanner } from "@/components/ai-dock/UndoChangeBanner";
import { BrandMark } from "@/components/brand-mark";
import { DaySection } from "@/components/canvas/DaySection";
import { IntentCapsules } from "@/components/canvas/IntentCapsules";
import { SpotDetailDrawer } from "@/components/detail/SpotDetailDrawer";
import { EditorialMap } from "@/components/map/EditorialMap";
import { useTheme } from "@/components/theme-provider";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { ThemeToggle } from "@/components/ui/ThemeControls";
import {
  IconArrowRight,
  IconChevronLeft,
  IconCloudSun,
  IconMap,
  IconPlus,
  IconRoute,
  IconSearch,
  IconShare,
  IconSparkles,
  IconUsers,
  IconX,
} from "@/components/ui-icons";
import {
  loadLocalTripDraft,
  saveLocalTripDraft,
} from "@/lib/editorial-trips";
import {
  detectDayDetour,
  recalculateDayTransits,
} from "@/lib/geo-utils";
import { resolveDestinationAccent } from "@/lib/theme-accents";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type {
  CanvasStreamEvent,
  DaySchedule,
  ItineraryItem,
  NearbyPoi,
  QuickIntentKey,
  TripPlan,
} from "@/types/editorial-trip";

interface BaiduPlaceSearchItem {
  id?: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
}

export function TripWorkbench({
  initialTrip,
}: {
  initialTrip: TripPlan;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAccent } = useTheme();

  const [trip, setTrip] = useState<TripPlan>(initialTrip);

  useEffect(() => {
    const cached = loadLocalTripDraft(initialTrip.id);
    if (!cached) return;
    const rafId = requestAnimationFrame(() => {
      setTrip(cached);
    });
    return () => cancelAnimationFrame(rafId);
  }, [initialTrip.id]);

  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);
  const mapDegraded = useTripCanvasStore((s) => s.mapDegraded);
  const detourBanner = useTripCanvasStore((s) => s.detourBanner);
  const drawerSnapPoint = useTripCanvasStore((s) => s.drawerSnapPoint);

  const [activeIntent, setActiveIntent] = useState<QuickIntentKey | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<BaiduPlaceSearchItem[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");
  const [weatherHint, setWeatherHint] = useState<string | null>(null);

  const dragItemRef = useRef<{ dayIndex: number; itemId: string } | null>(null);
  const daySectionRefs = useRef<Record<number, HTMLElement | null>>({});

  // 初始化目的地动态主题色 & URL 查询参数（?day=2&mode=map|editorial）
  useEffect(() => {
    const accentKey =
      trip.accentKey ?? resolveDestinationAccent(trip.destination.name);
    setAccent(accentKey, false);
  }, [trip.accentKey, trip.destination.name, setAccent]);

  useEffect(() => {
    const urlDay = Number(searchParams.get("day"));
    const urlMode = searchParams.get("mode");
    tripCanvasActions.reset(
      Number.isFinite(urlDay) && urlDay >= 1 ? urlDay : 1,
    );
    if (urlMode === "editorial") {
      tripCanvasActions.setMapDegraded(true);
    } else if (urlMode === "map") {
      tripCanvasActions.setDrawerSnapPoint(15);
    }
    // 仅在路由 ID 或初始参数进入时运行
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTrip.id]);

  // 同步 URL 状态（不刷新页面，保证分享直链和刷新保留视图）
  const syncUrlParams = useCallback(
    (nextDay: number, degraded: boolean) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      url.searchParams.set("day", String(nextDay));
      if (degraded) {
        url.searchParams.set("mode", "editorial");
      } else {
        url.searchParams.delete("mode");
      }
      window.history.replaceState({}, "", url.toString());
    },
    [],
  );

  // 保存本地离线草稿并检测当前天绕路情况
  const commitTripUpdate = useCallback(
    (
      nextTrip: TripPlan,
      focusDayIndex?: number,
      undoLabel?: string,
      previousSnapshot?: TripPlan,
    ) => {
      if (undoLabel && previousSnapshot) {
        tripCanvasActions.pushUndo(undoLabel, previousSnapshot);
      }
      setTrip(nextTrip);
      saveLocalTripDraft(nextTrip);

      const checkDayIdx = focusDayIndex ?? activeDayIndex;
      const targetDay = nextTrip.days.find((d) => d.dayIndex === checkDayIdx);
      if (targetDay) {
        const analysis = detectDayDetour(targetDay.items);
        if (analysis.isDetour) {
          tripCanvasActions.setDetourBanner({
            ...analysis,
            dayIndex: checkDayIdx,
          });
        } else {
          tripCanvasActions.setDetourBanner(null);
        }
      }
    },
    [activeDayIndex],
  );

  const handleSelectDay = useCallback(
    (dayIndex: number) => {
      tripCanvasActions.setActiveDay(dayIndex);
      syncUrlParams(dayIndex, mapDegraded);
      const targetEl = daySectionRefs.current[dayIndex];
      targetEl?.scrollIntoView({ behavior: "smooth", block: "start" });
      const day = trip.days.find((d) => d.dayIndex === dayIndex);
      if (day && day.items.length > 0) {
        tripCanvasActions.fitBounds(day.items.map((i) => i.coordinates));
      }
    },
    [mapDegraded, syncUrlParams, trip.days],
  );

  // 拖拽开始
  const handleDragStart = useCallback(
    (e: React.DragEvent, dayIndex: number, itemId: string) => {
      dragItemRef.current = { dayIndex, itemId };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", `${dayIndex}:${itemId}`);
    },
    [],
  );

  // 拖拽放下（支持同日重排与跨天移动）
  const handleDropOnItem = useCallback(
    (targetDayIndex: number, targetIndex: number) => {
      const dragged = dragItemRef.current;
      dragItemRef.current = null;
      if (!dragged) return;

      const sourceDay = trip.days.find((d) => d.dayIndex === dragged.dayIndex);
      const movingItem = sourceDay?.items.find((i) => i.id === dragged.itemId);
      if (!movingItem) return;

      const nextDays = trip.days.map((day) => {
        if (
          day.dayIndex !== dragged.dayIndex &&
          day.dayIndex !== targetDayIndex
        ) {
          return day;
        }
        const filtered = day.items.filter((i) => i.id !== dragged.itemId);
        if (day.dayIndex !== targetDayIndex) {
          return { ...day, items: recalculateDayTransits(filtered) };
        }
        const sourceIdx = day.items.findIndex((i) => i.id === dragged.itemId);
        let insertAt = targetIndex;
        if (
          dragged.dayIndex === targetDayIndex &&
          sourceIdx !== -1 &&
          sourceIdx < targetIndex
        ) {
          insertAt = Math.max(0, targetIndex - 1);
        }
        const inserted = [
          ...filtered.slice(0, insertAt),
          movingItem,
          ...filtered.slice(insertAt),
        ];
        return { ...day, items: recalculateDayTransits(inserted) };
      });

      const nextTrip: TripPlan = { ...trip, days: nextDays };
      commitTripUpdate(
        nextTrip,
        targetDayIndex,
        `调整「${movingItem.name}」顺序`,
        trip,
      );
      tripCanvasActions.setActiveDay(targetDayIndex);
      tripCanvasActions.setLastChangeSummary(
        dragged.dayIndex === targetDayIndex
          ? `已调整「${movingItem.name}」游览顺序并刷新地图路线`
          : `已将「${movingItem.name}」移至 Day ${targetDayIndex}`,
      );
    },
    [trip, commitTripUpdate],
  );

  const handleMoveStep = useCallback(
    (dayIndex: number, itemId: string, delta: -1 | 1) => {
      const day = trip.days.find((d) => d.dayIndex === dayIndex);
      if (!day) return;
      const idx = day.items.findIndex((i) => i.id === itemId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= day.items.length) return;

      const reordered = [...day.items];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(nextIdx, 0, moved);

      const nextTrip: TripPlan = {
        ...trip,
        days: trip.days.map((d) =>
          d.dayIndex === dayIndex
            ? { ...d, items: recalculateDayTransits(reordered) }
            : d,
        ),
      };
      commitTripUpdate(
        nextTrip,
        dayIndex,
        `重排「${moved.name}」`,
        trip,
      );
    },
    [trip, commitTripUpdate],
  );

  const handleMoveToDay = useCallback(
    (fromDay: number, itemId: string, toDay: number) => {
      const source = trip.days.find((d) => d.dayIndex === fromDay);
      const targetItem = source?.items.find((i) => i.id === itemId);
      if (!targetItem) return;

      const nextDays = trip.days.map((d) => {
        if (d.dayIndex === fromDay) {
          return {
            ...d,
            items: recalculateDayTransits(
              d.items.filter((i) => i.id !== itemId),
            ),
          };
        }
        if (d.dayIndex === toDay) {
          return {
            ...d,
            items: recalculateDayTransits([...d.items, targetItem]),
          };
        }
        return d;
      });

      const nextTrip: TripPlan = { ...trip, days: nextDays };
      commitTripUpdate(
        nextTrip,
        toDay,
        `跨天移动「${targetItem.name}」`,
        trip,
      );
      tripCanvasActions.setActiveDay(toDay);
      tripCanvasActions.setLastChangeSummary(
        `已将「${targetItem.name}」从 Day ${fromDay} 移至 Day ${toDay}`,
      );
    },
    [trip, commitTripUpdate],
  );

  const handleRemoveItem = useCallback(
    (dayIndex: number, itemId: string) => {
      const day = trip.days.find((d) => d.dayIndex === dayIndex);
      const target = day?.items.find((i) => i.id === itemId);
      if (!target) return;

      const nextTrip: TripPlan = {
        ...trip,
        days: trip.days.map((d) =>
          d.dayIndex === dayIndex
            ? {
                ...d,
                items: recalculateDayTransits(
                  d.items.filter((i) => i.id !== itemId),
                ),
              }
            : d,
        ),
      };
      commitTripUpdate(nextTrip, dayIndex, `移除「${target.name}」`, trip);
      tripCanvasActions.setLastChangeSummary(`已从 Day ${dayIndex} 移除「${target.name}」`);
    },
    [trip, commitTripUpdate],
  );

  // 一键顺路优化
  const handleApplyDetourOptimization = useCallback(() => {
    if (!detourBanner) return;
    const nextTrip: TripPlan = {
      ...trip,
      days: trip.days.map((d) =>
        d.dayIndex === detourBanner.dayIndex
          ? { ...d, items: detourBanner.optimizedItems }
          : d,
      ),
    };
    commitTripUpdate(
      nextTrip,
      detourBanner.dayIndex,
      `Day ${detourBanner.dayIndex} 一键顺路优化`,
      trip,
    );
    tripCanvasActions.setDetourBanner(null);
    tripCanvasActions.setLastChangeSummary(
      `已按顺路原则重排 Day ${detourBanner.dayIndex}，节省约 ${detourBanner.savedKm} km 绕行路程`,
    );
    tripCanvasActions.fitBounds(
      detourBanner.optimizedItems.map((i) => i.coordinates),
    );
  }, [detourBanner, trip, commitTripUpdate]);

  // 周边推荐 POI 一键加入 Day X
  const handleAddNearbyPoi = useCallback(
    (poi: NearbyPoi, targetDayIndex: number) => {
      const newItem: ItineraryItem = {
        id: `${poi.id}-${Date.now().toString(36).slice(-4)}`,
        name: poi.name,
        category: poi.category,
        coordinates: poi.coordinates,
        coverUrl: poi.coverUrl,
        startTime: "16:00",
        durationMin: poi.durationMin,
        tags: poi.tags,
        aiNote: poi.aiNote,
        address: poi.address,
        openHours: poi.openHours,
        openAlert: poi.openAlert,
        tips: poi.tips,
        estimatedCostYuan: poi.estimatedCostYuan,
      };
      const nextDays: DaySchedule[] = trip.days.map((d) =>
        d.dayIndex === targetDayIndex
          ? { ...d, items: recalculateDayTransits([...d.items, newItem]) }
          : d,
      );
      const nextTrip: TripPlan = { ...trip, days: nextDays };
      commitTripUpdate(
        nextTrip,
        targetDayIndex,
        `加入「${poi.name}」`,
        trip,
      );
      tripCanvasActions.setActiveDay(targetDayIndex);
      tripCanvasActions.flyTo(poi.coordinates, 13.8);
      tripCanvasActions.setLastChangeSummary(
        `已将周边推荐「${poi.name}」加入 Day ${targetDayIndex}`,
      );
    },
    [trip, commitTripUpdate],
  );

  // 一键撤销
  const handleUndo = useCallback(() => {
    const snap = tripCanvasActions.popUndo<TripPlan>();
    if (!snap) return;
    setTrip(snap.payload);
    saveLocalTripDraft(snap.payload);
    tripCanvasActions.setDetourBanner(null);
    tripCanvasActions.setLastChangeSummary(`已撤销：${snap.label}`);
    const day = snap.payload.days.find((d) => d.dayIndex === activeDayIndex);
    if (day && day.items.length > 0) {
      tripCanvasActions.fitBounds(day.items.map((i) => i.coordinates));
    }
  }, [activeDayIndex]);

  // 消费 SSE 流式生成式 UI
  const runStreamUpdate = useCallback(
    async (prompt: string, quickIntent?: QuickIntentKey) => {
      const snapshotBefore = trip;
      tripCanvasActions.pushUndo(
        quickIntent ? `快捷微调：${prompt.slice(0, 12)}` : `AI 编排：${prompt.slice(0, 14)}`,
        snapshotBefore,
      );
      setLastFailedPrompt(null);
      setActiveIntent(quickIntent ?? null);
      tripCanvasActions.setGenerating(true, activeDayIndex, 2);

      let workingTrip: TripPlan = snapshotBefore;

      try {
        const res = await fetch("/api/canvas/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            trip: snapshotBefore,
            prompt,
            quickIntent,
            targetDayIndex: activeDayIndex,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`流式服务暂不可用（HTTP ${res.status}）`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            const line = frame
              .split("\n")
              .find((l) => l.startsWith("data: "));
            if (!line) continue;
            const event = JSON.parse(line.slice(6)) as CanvasStreamEvent;

            if (event.type === "skeleton") {
              tripCanvasActions.setGenerating(
                true,
                event.targetDayIndex,
                event.count,
              );
            } else if (event.type === "replace_day") {
              const nextDays = workingTrip.days.map((d) =>
                d.dayIndex === event.targetDayIndex
                  ? {
                      ...d,
                      summary: event.summary,
                      items: recalculateDayTransits(event.items),
                    }
                  : d,
              );
              workingTrip = { ...workingTrip, days: nextDays };
              setTrip(workingTrip);
              saveLocalTripDraft(workingTrip);
              if (event.items.length > 0) {
                tripCanvasActions.fitBounds(
                  event.items.map((i) => i.coordinates),
                );
              }
            } else if (event.type === "item") {
              const nextDays = workingTrip.days.map((d) =>
                d.dayIndex === event.targetDayIndex
                  ? {
                      ...d,
                      items: recalculateDayTransits([...d.items, event.item]),
                    }
                  : d,
              );
              workingTrip = { ...workingTrip, days: nextDays };
              setTrip(workingTrip);
              saveLocalTripDraft(workingTrip);
              tripCanvasActions.flyTo(event.item.coordinates, 13.6);
            } else if (event.type === "summary") {
              tripCanvasActions.setLastChangeSummary(event.message);
            } else if (event.type === "error") {
              throw new Error(event.message);
            }
          }
        }
      } catch (err) {
        setLastFailedPrompt(prompt);
        tripCanvasActions.setLastChangeSummary(
          err instanceof Error
            ? `编排中断：${err.message}`
            : "编排意外中断，已保留当前已生成卡片",
        );
      } finally {
        tripCanvasActions.setGenerating(false, null, 0);
        setActiveIntent(null);
      }
    },
    [trip, activeDayIndex],
  );

  // 调用现有百度地图与天气接口检索真实地点并加入画布
  const handleBaiduPlaceSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q || searchBusy) return;
    setSearchBusy(true);
    setSearchMessage("");
    try {
      const targetTripId = trip.sourceTripId ?? "demo-five-person";
      const [placesRes, weatherRes] = await Promise.allSettled([
        fetch(
          `/api/maps/places?tripId=${encodeURIComponent(targetTripId)}&query=${encodeURIComponent(q)}&region=${encodeURIComponent(trip.destination.name)}`,
        ).then((r) => r.json()),
        fetch(
          `/api/weather?tripId=${encodeURIComponent(targetTripId)}&location=${encodeURIComponent(trip.destination.name)}`,
        ).then((r) => r.json()),
      ]);

      if (placesRes.status === "fulfilled" && placesRes.value?.data?.places) {
        setSearchResults(placesRes.value.data.places);
        if (placesRes.value.data.places.length === 0) {
          setSearchMessage("未查到相关地点，可尝试更简洁的关键词。");
        }
      } else {
        setSearchMessage(
          "当前未配置百度地图服务端密钥或已达限额，可直接使用地图上的「+ 周边推荐」加入景点。",
        );
      }

      if (weatherRes.status === "fulfilled" && weatherRes.value?.data?.now) {
        const w = weatherRes.value.data;
        setWeatherHint(
          `${w.location?.name ?? trip.destination.name}实况：${w.now.text ?? ""} ${w.now.temperatureC ?? ""}℃`,
        );
      }
    } catch {
      setSearchMessage("地点检索暂不可用，请稍后再试。");
    } finally {
      setSearchBusy(false);
    }
  };

  const canvasBody = (
    <>
      <UndoChangeBanner onUndo={handleUndo} />

      {detourBanner && (
        <div className="detour-optimize-bar" role="status">
          <div className="detour-info">
            <IconRoute size={16} />
            <span>
              Day {detourBanner.dayIndex} 当前路线共 {detourBanner.currentKm} km，
              顺路重排可省约 <strong>{detourBanner.savedKm} km</strong>
            </span>
          </div>
          <button
            type="button"
            className="primary detour-btn"
            onClick={handleApplyDetourOptimization}
          >
            <IconSparkles size={14} />
            一键顺路优化
          </button>
        </div>
      )}

      {weatherHint && (
        <div className="weather-micro-pill">
          <IconCloudSun size={14} />
          <span>{weatherHint}</span>
        </div>
      )}

      <div className="canvas-days-stack">
        {trip.days.map((day) => (
          <DaySection
            key={day.dayIndex}
            day={day}
            totalDays={trip.days.length}
            sectionRef={(el) => {
              daySectionRefs.current[day.dayIndex] = el;
            }}
            onDragStart={handleDragStart}
            onDropOnItem={handleDropOnItem}
            onMoveStep={handleMoveStep}
            onMoveToDay={handleMoveToDay}
            onRemove={handleRemoveItem}
          />
        ))}
      </div>

      {trip.nearbyPois && trip.nearbyPois.length > 0 && (
        <section className="nearby-pois-strip" aria-label="周边推荐灵感点位">
          <div className="nearby-strip-head">
            <IconSparkles size={14} />
            <span>周边顺路灵感（点击详情或一键加入）</span>
          </div>
          <div className="nearby-strip-pills">
            {trip.nearbyPois.map((poi) => (
              <button
                key={poi.id}
                type="button"
                className="nearby-poi-chip"
                onClick={() => {
                  tripCanvasActions.selectNearbyPoi(poi.id);
                  tripCanvasActions.flyTo(poi.coordinates, 13.8);
                }}
              >
                <IconPlus size={12} />
                <span>{poi.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );

  return (
    <div
      className={`workbench-root ${mapDegraded ? "is-degraded-editorial" : ""} snap-${drawerSnapPoint}`}
    >
      {/* 悬浮毛玻璃顶栏 */}
      <header className="workbench-floating-header glass-panel">
        <div className="wb-head-left">
          <Link href="/" className="wb-back-link" aria-label="返回灵感探索首页">
            <IconChevronLeft size={17} />
            <BrandMark />
          </Link>
          <div className="wb-title-block">
            <h1>{trip.title}</h1>
            <p className="tabular-nums">
              {trip.destination.name} · {trip.dateRange.start} — {trip.dateRange.end}
            </p>
          </div>
        </div>

        {/* Day 切换胶囊 */}
        <nav className="wb-day-tabs" aria-label="切换行程天数">
          {trip.days.map((d) => (
            <button
              key={d.dayIndex}
              type="button"
              className={
                activeDayIndex === d.dayIndex ? "wb-day-tab active" : "wb-day-tab"
              }
              onClick={() => handleSelectDay(d.dayIndex)}
            >
              Day {d.dayIndex}
            </button>
          ))}
        </nav>

        <div className="wb-head-actions">
          <button
            type="button"
            className="glass-pill-btn"
            onClick={() => setSearchOpen((v) => !v)}
            title="搜索城市真实 POI 与天气"
          >
            <IconSearch size={15} />
            <span className="hide-sm">搜地点</span>
          </button>

          {trip.collaborativeUrl && (
            <Link href={trip.collaborativeUrl} className="glass-pill-btn">
              <IconUsers size={15} />
              <span className="hide-sm">多人协作板</span>
            </Link>
          )}

          <Link
            href={`/share/${encodeURIComponent(trip.id)}`}
            className="glass-pill-btn accent"
          >
            <IconShare size={15} />
            <span>杂志分享</span>
          </Link>

          <ThemeToggle compact />
        </div>
      </header>

      {/* 百度地点快捷检索弹层 */}
      {searchOpen && (
        <div className="wb-search-popover glass-panel" role="dialog" aria-label="搜索城市地点">
          <div className="wb-search-head">
            <strong>在「{trip.destination.name}」搜索真实地点并加入 Day {activeDayIndex}</strong>
            <button
              type="button"
              className="glass-icon-btn"
              onClick={() => setSearchOpen(false)}
              aria-label="关闭地点搜索"
            >
              <IconX size={15} />
            </button>
          </div>
          <form className="wb-search-form" onSubmit={handleBaiduPlaceSearch}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="输入景点、餐厅或咖啡馆，如：博物馆 / 海边"
            />
            <button type="submit" className="primary" disabled={searchBusy}>
              {searchBusy ? "检索中…" : "搜索"}
            </button>
          </form>
          {searchMessage && <p className="wb-search-msg">{searchMessage}</p>}
          {searchResults.length > 0 && (
            <ul className="wb-search-results">
              {searchResults.slice(0, 5).map((p, idx) => (
                <li key={p.id ?? idx}>
                  <div>
                    <strong>{p.name}</strong>
                    <small>{p.address ?? trip.destination.name}</small>
                  </div>
                  <button
                    type="button"
                    className="mini-action-btn"
                    onClick={() => {
                      handleAddNearbyPoi(
                        {
                          id: p.id ?? `baidu-${idx}`,
                          name: p.name,
                          category: "sight",
                          coordinates: [p.longitude, p.latitude],
                          coverUrl:
                            trip.coverUrl ?? "/images/china/qingdao-zhanqiao.jpg",
                          durationMin: 75,
                          tags: ["地图新增", trip.destination.name],
                          aiNote: p.address ?? "通过城市空间检索加入行程。",
                          openHours: "以现场营业时间为准",
                          tips: ["可在画布拖拽调整到最顺路位置"],
                          address: p.address ?? undefined,
                        },
                        activeDayIndex,
                      );
                      setSearchOpen(false);
                    }}
                  >
                    <IconPlus size={13} />
                    加入 Day {activeDayIndex}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 降级提示条（当用户切换到单栏杂志视图或地图降级时出现） */}
      {mapDegraded && (
        <div className="degraded-mode-banner glass-panel">
          <span>当前为单栏居中杂志视图（弱网/纯阅读兼容模式），所有行程编辑与 AI 编排正常可用。</span>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => {
              tripCanvasActions.setMapDegraded(false);
              syncUrlParams(activeDayIndex, false);
            }}
          >
            <IconMap size={14} />
            恢复分屏交互地图
          </button>
        </div>
      )}

      {/* 主体空间画布：桌面端左栏行程 + 右栏地图；移动端全屏地图 + BottomSheet */}
      <div className="workbench-split-stage">
        {/* 桌面端左栏（降级模式下居中单栏） */}
        <section
          className="workbench-canvas-pane"
          aria-label="行程规划画布"
        >
          <div className="canvas-sticky-intent">
            <IntentCapsules
              activeIntent={activeIntent}
              onTrigger={(key, prompt) => void runStreamUpdate(prompt, key)}
            />
          </div>

          <div className="canvas-scroll-area">{canvasBody}</div>

          <AiCanvasDock
            activeDayIndex={activeDayIndex}
            onSubmitPrompt={(prompt) => void runStreamUpdate(prompt)}
            lastFailedPrompt={lastFailedPrompt}
            onRetryFailed={() => {
              if (lastFailedPrompt) void runStreamUpdate(lastFailedPrompt);
            }}
          />
        </section>

        {/* 全屏美学地理交互画布（弱网降级时隐藏） */}
        {!mapDegraded && (
          <section className="workbench-map-pane" aria-label="交互式美学地图">
            <EditorialMap
              center={trip.destination.center}
              days={trip.days}
              nearbyPois={trip.nearbyPois}
              isCoastal={trip.isCoastal}
            />
          </section>
        )}

        {/* 移动端三档 Bottom Sheet（仅 <1024px 且非单栏降级模式可见） */}
        {!mapDegraded && (
          <div className="workbench-mobile-sheet-host">
            <BottomSheet
              header={
                <IntentCapsules
                  activeIntent={activeIntent}
                  onTrigger={(key, prompt) => void runStreamUpdate(prompt, key)}
                />
              }
            >
              <div className="mobile-sheet-body">{canvasBody}</div>
              <AiCanvasDock
                activeDayIndex={activeDayIndex}
                onSubmitPrompt={(prompt) => void runStreamUpdate(prompt)}
                lastFailedPrompt={lastFailedPrompt}
                onRetryFailed={() => {
                  if (lastFailedPrompt) void runStreamUpdate(lastFailedPrompt);
                }}
              />
            </BottomSheet>
          </div>
        )}
      </div>

      {/* 非侵入式毛玻璃景点详情抽屉 */}
      <SpotDetailDrawer
        days={trip.days}
        nearbyPois={trip.nearbyPois}
        onAddNearbyPoi={handleAddNearbyPoi}
      />

      {/* 协作与创建捷径底浮标（桌面端右下角与地图分离） */}
      {!trip.collaborativeUrl && (
        <button
          type="button"
          className="wb-collab-fab glass-pill-btn"
          onClick={() =>
            router.push(
              `/trips/new?template=${encodeURIComponent(trip.id)}&destination=${encodeURIComponent(trip.destination.name)}`,
            )
          }
        >
          <IconUsers size={14} />
          <span>发起多人共创</span>
          <IconArrowRight size={14} />
        </button>
      )}
    </div>
  );
}
