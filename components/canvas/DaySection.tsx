"use client";

import React, { useState } from "react";
import { ItineraryCard } from "@/components/canvas/ItineraryCard";
import { TransitConnector } from "@/components/canvas/TransitConnector";
import { ItinerarySkeleton } from "@/components/ui/ItinerarySkeleton";
import {
  IconAlert,
  IconClock,
  IconCloudSun,
  IconSparkles,
  IconWalk,
  IconWallet,
} from "@/components/ui-icons";
import { haversineKm } from "@/lib/geo-utils";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type { DaySchedule } from "@/types/editorial-trip";

interface DaySectionProps {
  day: DaySchedule;
  totalDays: number;
  weatherText?: string | null;
  weatherRiskText?: string | null;
  onTriggerRainRescue?: (dayIndex: number) => void;
  sectionRef: (el: HTMLElement | null) => void;
  onDragStart: (e: React.DragEvent, dayIndex: number, itemId: string) => void;
  onDropOnItem: (
    targetDayIndex: number,
    targetIndex: number,
  ) => void;
  onMoveStep: (dayIndex: number, itemId: string, delta: -1 | 1) => void;
  onMoveToDay: (fromDay: number, itemId: string, toDay: number) => void;
  onRemove: (dayIndex: number, itemId: string) => void;
}

function addMinutesToHHMM(hhmm: string, addMin: number): string {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return hhmm;
  const total = Number(m[1]) * 60 + Number(m[2]) + addMin;
  const h = Math.floor((total % 1440) / 60);
  const min = total % 60;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function DaySection({
  day,
  totalDays,
  weatherText,
  weatherRiskText,
  onTriggerRainRescue,
  sectionRef,
  onDragStart,
  onDropOnItem,
  onMoveStep,
  onMoveToDay,
  onRemove,
}: DaySectionProps) {
  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);
  const isGenerating = useTripCanvasStore((s) => s.isGenerating);
  const generatingDayIndex = useTripCanvasStore((s) => s.generatingDayIndex);
  const skeletonCount = useTripCanvasStore((s) => s.generatingSkeletonCount);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const isActive = activeDayIndex === day.dayIndex;
  const showSkeleton =
    isGenerating && generatingDayIndex === day.dayIndex && skeletonCount > 0;

  const totalKm = Number(
    day.items
      .slice(0, -1)
      .reduce(
        (sum, item, idx) =>
          sum +
          (typeof item.transitToNext?.distanceKm === "number"
            ? item.transitToNext.distanceKm
            : haversineKm(item.coordinates, day.items[idx + 1].coordinates)),
        0,
      )
      .toFixed(2),
  );
  const walkKm = Number(
    day.items
      .reduce(
        (sum, item) =>
          item.transitToNext?.mode === "walk"
            ? sum + (item.transitToNext.distanceKm ?? 0)
            : sum,
        0,
      )
      .toFixed(1),
  );
  const totalCost = day.items.reduce(
    (sum, item) => sum + (item.estimatedCostYuan ?? 0),
    0,
  );
  const firstStart = day.items[0]?.startTime;
  const lastItem = day.items[day.items.length - 1];
  const lastEnd =
    lastItem?.startTime
      ? addMinutesToHHMM(lastItem.startTime, lastItem.durationMin)
      : null;
  const timeWindow =
    firstStart && lastEnd
      ? `${firstStart}–${lastEnd}`
      : firstStart
        ? `${firstStart} 起`
        : "全天";

  return (
    <section
      ref={sectionRef}
      className={`day-section ${isActive ? "is-active" : ""}`}
      aria-label={`Day ${day.dayIndex} ${day.date}`}
    >
      <header
        className="day-section-header"
        onClick={() => {
          tripCanvasActions.setActiveDay(day.dayIndex);
          if (day.items.length > 0) {
            tripCanvasActions.fitBounds(day.items.map((i) => i.coordinates));
          }
        }}
      >
        <div className="day-badge-row">
          <span className="day-pill">Day {day.dayIndex}</span>
          <span className="day-date tabular-nums">{day.date}</span>
          <span className="day-stats tabular-nums">{day.items.length} 站</span>
        </div>

        <div className="day-overview-metrics tabular-nums">
          <span className="day-overview-pill">
            <IconClock size={12} />
            {timeWindow}
          </span>
          <span className="day-overview-pill">
            <IconWalk size={12} />
            {walkKm > 0 ? `步行 ${walkKm} km · 全程 ${totalKm} km` : `全程 ${totalKm} km`}
          </span>
          <span className="day-overview-pill">
            <IconWallet size={12} />
            预计 ¥{totalCost}/人
          </span>
          <span className="day-overview-pill is-weather">
            <IconCloudSun size={12} />
            {weatherText || "查看实况天气"}
          </span>
        </div>

        <p className="day-summary">{day.summary}</p>
        {weatherRiskText && (
          <div className="day-weather-risk-banner" role="alert">
            <span className="inline-icon-heading">
              <IconAlert size={13} />
              {weatherRiskText}
            </span>
            {onTriggerRainRescue && (
              <button
                type="button"
                className="mini-action-btn primary"
                onClick={(e) => {
                  e.stopPropagation();
                  onTriggerRainRescue(day.dayIndex);
                }}
              >
                <IconSparkles size={12} />
                一键换室内避雨
              </button>
            )}
          </div>
        )}
      </header>

      <div
        className="day-items-list"
        onDragOver={(e) => {
          e.preventDefault();
          if (dragOverIdx === null) {
            setDragOverIdx(day.items.length);
          }
        }}
        onDragLeave={() => setDragOverIdx(null)}
        onDrop={(e) => {
          e.preventDefault();
          const idx = dragOverIdx ?? day.items.length;
          setDragOverIdx(null);
          onDropOnItem(day.dayIndex, idx);
        }}
      >
        {day.items.length === 0 && !showSkeleton && (
          <div className="day-empty-drop">
            拖拽其他天的卡片到这里，或点地图上的「+」推荐地点加入 Day{" "}
            {day.dayIndex}。
          </div>
        )}

        {day.items.map((item, idx) => (
          <div
            key={item.id}
            className="day-item-slot"
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOverIdx(idx);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOverIdx(null);
              onDropOnItem(day.dayIndex, idx);
            }}
          >
            {dragOverIdx === idx && (
              <div className="drop-indicator-line" aria-hidden="true" />
            )}
            <ItineraryCard
              item={item}
              dayIndex={day.dayIndex}
              index={idx}
              totalInDay={day.items.length}
              totalDays={totalDays}
              onDragStart={onDragStart}
              onMoveStep={onMoveStep}
              onMoveToDay={onMoveToDay}
              onRemove={onRemove}
            />
            {item.transitToNext && (
              <TransitConnector
                mode={item.transitToNext.mode}
                durationMin={item.transitToNext.durationMin}
                distanceKm={item.transitToNext.distanceKm}
                summary={item.transitToNext.summary}
                routeSource={item.transitToNext.routeSource}
              />
            )}
          </div>
        ))}

        {dragOverIdx === day.items.length && day.items.length > 0 && (
          <div className="drop-indicator-line" aria-hidden="true" />
        )}

        {showSkeleton && <ItinerarySkeleton count={skeletonCount} />}
      </div>
    </section>
  );
}
