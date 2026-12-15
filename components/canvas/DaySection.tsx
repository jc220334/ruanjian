"use client";

import React, { useState } from "react";
import { ItineraryCard } from "@/components/canvas/ItineraryCard";
import { TransitConnector } from "@/components/canvas/TransitConnector";
import { ItinerarySkeleton } from "@/components/ui/ItinerarySkeleton";
import { totalRouteDistanceKm } from "@/lib/geo-utils";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type { DaySchedule } from "@/types/editorial-trip";

interface DaySectionProps {
  day: DaySchedule;
  totalDays: number;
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

export function DaySection({
  day,
  totalDays,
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
  const totalKm = totalRouteDistanceKm(day.items);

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
          <span className="day-stats tabular-nums">
            {day.items.length} 站 · 约 {totalKm} km
          </span>
        </div>
        <p className="day-summary">{day.summary}</p>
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
            拖拽左侧/其他天的卡片到这里，或点击地图上的「+」推荐景点加入 Day{" "}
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
