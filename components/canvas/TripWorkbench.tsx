"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AiCanvasDock } from "@/components/ai-dock/AiCanvasDock";
import { UndoChangeBanner } from "@/components/ai-dock/UndoChangeBanner";
import { CollabInviteModal } from "@/components/canvas/CollabInviteModal";
import { DaySection } from "@/components/canvas/DaySection";
import { SpotDetailDrawer } from "@/components/detail/SpotDetailDrawer";
import { EditorialMap } from "@/components/map/DynamicEditorialMap";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { BottomSheet } from "@/components/ui/BottomSheet";
import {
  IconMap,
  IconPlus,
  IconRoute,
  IconSearch,
  IconSparkles,
  IconUsers,
  IconX,
} from "@/components/ui-icons";
import type { WeatherResult } from "@/lib/providers";
import { analyzeWeatherRisks } from "@/lib/weather-risk";
import {
  loadLocalTripDraft,
  saveLocalTripDraft,
} from "@/lib/editorial-trips";
import {
  detectDayDetour,
  recalculateDayTransits,
} from "@/lib/geo-utils";
import type { ResolvedDayRouteLeg } from "@/lib/maps/day-route-types";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import { useYjsTripCollab } from "@/lib/collab/useYjsTripCollab";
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
  const searchParams = useSearchParams();
  const [trip, setTrip] = useState<TripPlan>(initialTrip);

  useEffect(() => {
    const cached = loadLocalTripDraft(initialTrip.id);
    if (!cached) return;
    const rafId = requestAnimationFrame(() => {
      setTrip(cached);
    });
    return () => cancelAnimationFrame(rafId);
  }, [initialTrip.id]);

  const storeTripId = useTripCanvasStore((s) => s.activeTripId);
  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);
  const selectedItemId = useTripCanvasStore((s) => s.selectedItemId);
  const hoveredItemId = useTripCanvasStore((s) => s.hoveredItemId);
  const mapDegraded = useTripCanvasStore((s) => s.mapDegraded);
  const detourBanner = useTripCanvasStore((s) => s.detourBanner);
  const drawerSnapPoint = useTripCanvasStore((s) => s.drawerSnapPoint);

  const collabTripIdForYjs = initialTrip.sourceTripId ?? null;
  const {
    status: collabStatus,
    collaborators: activeCollaborators,
    broadcastTripChange,
  } = useYjsTripCollab({
    tripId: collabTripIdForYjs ?? initialTrip.id,
    enabled: Boolean(collabTripIdForYjs),
    trip,
    activeDayIndex,
    selectedItemId,
    hoveredItemId,
    onRemoteTripUpdate: (remoteTrip) => {
      setTrip(remoteTrip);
      saveLocalTripDraft(remoteTrip);
    },
  });

  const [activeIntent, setActiveIntent] = useState<QuickIntentKey | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<BaiduPlaceSearchItem[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");
  const [weatherHint, setWeatherHint] = useState<string | null>(null);
  const [weatherData, setWeatherData] = useState<WeatherResult | null>(null);
  const [collabModalOpen, setCollabModalOpen] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{
    message: string;
    href?: string;
    linkLabel?: string;
  } | null>(null);

  const dragItemRef = useRef<{ dayIndex: number; itemId: string } | null>(null);
  const daySectionRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    const urlDay = Number(searchParams.get("day"));
    const urlMode = searchParams.get("mode");
    const focus = searchParams.get("focus");
    tripCanvasActions.reset(
      Number.isFinite(urlDay) && urlDay >= 1 ? urlDay : 1,
      initialTrip.id,
    );
    if (urlMode === "editorial") {
      tripCanvasActions.setMapDegraded(true);
    } else if (urlMode === "map" || focus === "map") {
      tripCanvasActions.setDrawerSnapPoint(15);
    }
    return () => {
      tripCanvasActions.reset(1, null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTrip.id]);

  // 静默加载目的地当日天气参考用于 Day 吸顶概览条与户外风险提示
  useEffect(() => {
    let active = true;
    const isLinkedCollab =
      Boolean(trip.sourceTripId) && !trip.isDemo && !trip.id.startsWith("local-");
    const targetTripId = isLinkedCollab
      ? trip.sourceTripId!
      : "public-editorial";
    const startDate = trip.dateRange.start;
    const endDate = trip.dateRange.end;
    fetch(
      `/api/weather?tripId=${encodeURIComponent(targetTripId)}&location=${encodeURIComponent(trip.destination.name)}&startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        if (!active || !payload?.data) return;
        const w = payload.data as WeatherResult;
        setWeatherData(w);
        if (w.now) {
          setWeatherHint(
            `${w.now.text ?? ""} ${w.now.temperatureC ?? ""}℃`.trim(),
          );
        }
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      active = false;
    };
  }, [trip.destination.name, trip.sourceTripId, trip.isDemo, trip.id, trip.dateRange.start, trip.dateRange.end]);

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
      broadcastTripChange(nextTrip);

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
    [activeDayIndex, broadcastTripChange],
  );

  const handleSelectDay = useCallback(
    (dayIndex: number) => {
      tripCanvasActions.setActiveDay(dayIndex);
      syncUrlParams(dayIndex, mapDegraded);
      const targetEl = daySectionRefs.current[dayIndex];
      targetEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [mapDegraded, syncUrlParams],
  );

  const handleDragStart = useCallback(
    (e: React.DragEvent, dayIndex: number, itemId: string) => {
      dragItemRef.current = { dayIndex, itemId };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", `${dayIndex}:${itemId}`);
    },
    [],
  );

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
          ? `已调整「${movingItem.name}」顺序并更新路线`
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
      commitTripUpdate(nextTrip, dayIndex, `重排「${moved.name}」`, trip);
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
        `把「${targetItem.name}」移到 Day ${toDay}`,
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
      `已按顺路重排 Day ${detourBanner.dayIndex}，少走约 ${detourBanner.savedKm} km`,
    );
    tripCanvasActions.fitBounds(
      detourBanner.optimizedItems.map((i) => i.coordinates),
    );
  }, [detourBanner, trip, commitTripUpdate]);

  const handleAddNearbyPoi = useCallback(
    (poi: NearbyPoi, targetDayIndex: number) => {
      const newItem: ItineraryItem = {
        id: `${poi.id}-${Date.now().toString(36).slice(-4)}`,
        name: poi.name,
        category: poi.category,
        coordinates: poi.coordinates,
        coordSystem: poi.coordSystem,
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
        `已将「${poi.name}」加入 Day ${targetDayIndex}`,
      );
    },
    [trip, commitTripUpdate],
  );

  const handleDayRoutesResolved = useCallback(
    (dayIndex: number, legs: ResolvedDayRouteLeg[]) => {
      if (legs.length === 0) return;
      setTrip((prevTrip) => {
        const targetDay = prevTrip.days.find((d) => d.dayIndex === dayIndex);
        if (!targetDay || targetDay.items.length < 2) return prevTrip;
        const legById = new Map(legs.map((l) => [l.id, l]));
        let changed = false;
        const nextItems = targetDay.items.map((item, idx) => {
          const next = targetDay.items[idx + 1];
          if (!next) return item;
          const leg = legById.get(`${item.id}__${next.id}`) ?? legs[idx];
          if (!leg || leg.source !== "baidu") return item;
          const distanceKm = Number((leg.distanceMeters / 1000).toFixed(2));
          const cur = item.transitToNext;
          if (
            cur?.routeSource === "baidu" &&
            cur.mode === leg.transitMode &&
            cur.durationMin === leg.durationMinutes &&
            cur.distanceKm === distanceKm &&
            cur.summary === leg.summary
          ) {
            return item;
          }
          changed = true;
          return {
            ...item,
            transitToNext: {
              mode: leg.transitMode,
              durationMin: leg.durationMinutes,
              distanceKm,
              summary: leg.summary,
              routeSource: "baidu" as const,
              baiduMode: leg.baiduMode,
            },
          };
        });
        if (!changed) return prevTrip;
        return {
          ...prevTrip,
          days: prevTrip.days.map((d) =>
            d.dayIndex === dayIndex ? { ...d, items: nextItems } : d,
          ),
        };
      });
    },
    [],
  );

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

  const runStreamUpdate = useCallback(
    async (prompt: string, quickIntent?: QuickIntentKey) => {
      const snapshotBefore = trip;
      tripCanvasActions.pushUndo(
        quickIntent ? `快捷调整：${prompt.slice(0, 12)}` : `AI 调整：${prompt.slice(0, 14)}`,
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
          throw new Error(`行程助手暂不可用（HTTP ${res.status}）`);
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
            ? `调整中断：${err.message}`
            : "调整意外中断，已保留当前行程卡片",
        );
      } finally {
        tripCanvasActions.setGenerating(false, null, 0);
        setActiveIntent(null);
      }
    },
    [trip, activeDayIndex],
  );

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
          "当前未配置地图查询服务，可直接点击地图上的「+」推荐地点加入行程。",
        );
      }

      if (weatherRes.status === "fulfilled" && weatherRes.value?.data?.now) {
        const w = weatherRes.value.data;
        setWeatherHint(
          `${w.now.text ?? ""} ${w.now.temperatureC ?? ""}℃`.trim(),
        );
      }
    } catch {
      setSearchMessage("地点检索暂不可用，请稍后再试。");
    } finally {
      setSearchBusy(false);
    }
  };

  const collaborativeTripId =
    trip.sourceTripId ??
    (trip.collaborativeUrl
      ? trip.collaborativeUrl.split("/")[2]
      : undefined);

  const weatherRiskByDay = useMemo(() => {
    const map: Record<number, string | null> = {};
    for (const day of trip.days) {
      const analysis = analyzeWeatherRisks({
        weather: weatherData,
        stops: day.items.map((item) => ({
          id: item.id,
          title: item.name,
          location: item.address,
          tags: item.tags,
          date: day.date,
        })),
      });
      map[day.dayIndex] = analysis.hasRisk ? analysis.summary : null;
    }
    return map;
  }, [trip.days, weatherData]);

  async function handleCanvasSync(mode: "save_draft" | "propose_change") {
    if (!collaborativeTripId || syncBusy) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const res = await fetch(
        `/api/trips/${encodeURIComponent(collaborativeTripId)}/canvas-sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            mode,
            title:
              mode === "propose_change"
                ? `画布调整：${trip.destination.name}行程微调`
                : undefined,
            summary: `工作台同步了 ${trip.days.reduce((s, d) => s + d.items.length, 0)} 个站点安排。`,
            days: trip.days.map((d) => ({
              dayIndex: d.dayIndex,
              date: d.date,
              summary: d.summary,
              items: d.items.map((item) => ({
                id: item.id,
                name: item.name,
                category: item.category,
                startTime: item.startTime,
                durationMin: item.durationMin,
                address: item.address,
                estimatedCostYuan: item.estimatedCostYuan,
                tags: item.tags,
              })),
            })),
          }),
        },
      );
      const payload = (await res.json()) as {
        data?: { nextPage?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(payload.error?.message ?? "同步协作区失败");
      }
      setSyncNotice({
        message:
          mode === "save_draft"
            ? "已将画布微调保存至协作方案草稿。"
            : "已向同行队友发起「画布行程微调」变更提案！",
        href: payload.data?.nextPage,
        linkLabel: mode === "save_draft" ? "去方案页查看 →" : "去行中变更确认 →",
      });
    } catch (err) {
      setSyncNotice({
        message: err instanceof Error ? err.message : "同步失败，请稍后重试。",
      });
    } finally {
      setSyncBusy(false);
    }
  }

  const canvasBody = (
    <>
      <UndoChangeBanner onUndo={handleUndo} />

      {syncNotice && (
        <div className="detour-optimize-bar" role="status">
          <span>{syncNotice.message}</span>
          {syncNotice.href && (
            <Link className="mini-action-btn primary" href={syncNotice.href}>
              {syncNotice.linkLabel ?? "查看详情 →"}
            </Link>
          )}
        </div>
      )}

      {detourBanner && (
        <div className="detour-optimize-bar" role="status">
          <div className="detour-info">
            <IconRoute size={16} />
            <span>
              Day {detourBanner.dayIndex} 当前路线共 {detourBanner.currentKm} km，
              顺路调整可省约 <strong>{detourBanner.savedKm} km</strong>
            </span>
          </div>
          <button
            type="button"
            className="primary detour-btn"
            onClick={handleApplyDetourOptimization}
          >
            <IconSparkles size={14} />
            一键顺路
          </button>
        </div>
      )}

      <div className="canvas-days-stack">
        {trip.days.map((day) => (
          <DaySection
            key={day.dayIndex}
            day={day}
            totalDays={trip.days.length}
            weatherText={weatherHint}
            weatherRiskText={weatherRiskByDay[day.dayIndex]}
            onTriggerRainRescue={(dayIndex) => {
              tripCanvasActions.setActiveDay(dayIndex);
              void runStreamUpdate(
                `Day ${dayIndex} 有降水风险，请保留室内并切换户外站点为美术馆或咖啡歇脚备选`,
                "indoor_rain",
              );
            }}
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
        <section className="nearby-pois-strip" aria-label="周边顺路推荐">
          <div className="nearby-strip-head">
            <IconSparkles size={14} />
            <span>周边顺路推荐（点击看详情或加入行程）</span>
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

  const focusMapMode = searchParams.get("focus") === "map";

  return (
    <div
      className={`workbench-root ${mapDegraded ? "is-degraded-editorial" : ""} snap-${drawerSnapPoint}`}
    >
      <SiteHeader
        tripNav={{
          tripId: trip.id,
          tripTitle: trip.title,
          destinationName: trip.destination.name,
          collaborativeTripId,
          activeTab: focusMapMode ? "map" : "itinerary",
          actions: (
            <>
              <nav className="wb-day-tabs" aria-label="切换行程天数">
                {trip.days.map((d) => (
                  <button
                    key={d.dayIndex}
                    type="button"
                    className={
                      activeDayIndex === d.dayIndex
                        ? "wb-day-tab active"
                        : "wb-day-tab"
                    }
                    onClick={() => handleSelectDay(d.dayIndex)}
                  >
                    Day {d.dayIndex}
                  </button>
                ))}
              </nav>
              <button
                type="button"
                className="glass-pill-btn"
                onClick={() => setSearchOpen((v) => !v)}
                title="搜索城市景点与餐厅"
              >
                <IconSearch size={14} />
                <span className="hide-sm">搜地点</span>
              </button>
              {collaborativeTripId ? (
                <>
                  <button
                    type="button"
                    className="glass-pill-btn"
                    disabled={syncBusy}
                    onClick={() => void handleCanvasSync("save_draft")}
                    title="将画布最新顺序保存回协作草稿"
                  >
                    <span className="hide-sm">保存草稿</span>
                  </button>
                  <button
                    type="button"
                    className="glass-pill-btn accent"
                    disabled={syncBusy}
                    onClick={() => void handleCanvasSync("propose_change")}
                    title="将画布微调作为变更提案发给队友确认"
                  >
                    <IconUsers size={14} />
                    <span className="hide-sm">提议变更</span>
                  </button>
                  {collabStatus !== "local" && (
                    <span
                      className="glass-pill-btn"
                      title={`实时共编状态：${collabStatus === "connected" ? "已连接" : collabStatus === "reconnecting" ? "重连中" : "连接中"}，当前在线 ${activeCollaborators.length + 1} 人`}
                      style={{ cursor: "default", gap: "0.35rem" }}
                    >
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: "999px",
                          background:
                            collabStatus === "connected" ? "#10b981" : "#f59e0b",
                        }}
                      />
                      <span className="hide-sm">
                        {collabStatus === "connected"
                          ? `共编 ${activeCollaborators.length + 1} 人`
                          : "重连中"}
                      </span>
                    </span>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="glass-pill-btn accent"
                  onClick={() => setCollabModalOpen(true)}
                  title="转为真实协作旅行并生成邀请链接"
                >
                  <IconUsers size={14} />
                  <span className="hide-sm">拉朋友共创</span>
                </button>
              )}
            </>
          ),
        }}
      />

      {searchOpen && (
        <div
          className="wb-search-popover glass-panel"
          role="dialog"
          aria-label="搜索城市地点"
        >
          <div className="wb-search-head">
            <strong>
              在「{trip.destination.name}」搜地点并加入 Day {activeDayIndex}
            </strong>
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
              {searchBusy ? "搜索中…" : "搜索"}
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
                          id: p.id ?? `place-${idx}`,
                          name: p.name,
                          category: "sight",
                          coordinates: [p.longitude, p.latitude],
                          coordSystem: "bd09",
                          coverUrl:
                            trip.coverUrl ?? "/images/china/qingdao-zhanqiao.jpg",
                          durationMin: 75,
                          tags: ["地图新增", trip.destination.name],
                          aiNote: p.address ?? "通过地点搜索加入行程。",
                          openHours: "以现场营业时间为准",
                          tips: ["可拖拽调整到最顺路的位置"],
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

      {mapDegraded && (
        <div className="degraded-mode-banner glass-panel">
          <span>当前为纯列表阅读模式，所有行程调整与 AI 助手均正常可用。</span>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => {
              tripCanvasActions.setMapDegraded(false);
              syncUrlParams(activeDayIndex, false);
            }}
          >
            <IconMap size={14} />
            显示地图
          </button>
        </div>
      )}

      <div className="workbench-split-stage">
        <section className="workbench-canvas-pane" aria-label="行程规划列表">
          <div className="canvas-scroll-area">{canvasBody}</div>

          <AiCanvasDock
            activeDayIndex={activeDayIndex}
            activeIntent={activeIntent}
            onTriggerIntent={(key, prompt) => void runStreamUpdate(prompt, key)}
            onSubmitPrompt={(prompt) => void runStreamUpdate(prompt)}
            lastFailedPrompt={lastFailedPrompt}
            onRetryFailed={() => {
              if (lastFailedPrompt) void runStreamUpdate(lastFailedPrompt);
            }}
          />
        </section>

        {!mapDegraded && (
          <section className="workbench-map-pane" aria-label="路线地图">
            {storeTripId === initialTrip.id ? (
              <EditorialMap
                key={trip.id}
                center={trip.destination.center}
                centerCoordSystem={trip.destination.coordSystem}
                destinationName={trip.destination.name}
                tripId={trip.isDemo ? undefined : collaborativeTripId}
                days={trip.days}
                nearbyPois={trip.nearbyPois}
                isCoastal={trip.isCoastal}
                onDayRoutesResolved={handleDayRoutesResolved}
              />
            ) : (
              <div
                className="workbench-skeleton-map"
                style={{ minHeight: 360 }}
                role="status"
                aria-label="地图加载中"
              />
            )}
          </section>
        )}

        {!mapDegraded && (
          <div className="workbench-mobile-sheet-host">
            <BottomSheet>
              <div className="mobile-sheet-body">{canvasBody}</div>
              <AiCanvasDock
                activeDayIndex={activeDayIndex}
                activeIntent={activeIntent}
                onTriggerIntent={(key, prompt) =>
                  void runStreamUpdate(prompt, key)
                }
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

      {mapDegraded && <SiteFooter />}

      <SpotDetailDrawer
        days={trip.days}
        nearbyPois={trip.nearbyPois}
        onAddNearbyPoi={handleAddNearbyPoi}
      />

      <CollabInviteModal
        trip={trip}
        open={collabModalOpen}
        onClose={() => setCollabModalOpen(false)}
      />
    </div>
  );
}
