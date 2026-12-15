"use client";

import Image from "next/image";
import React, { memo } from "react";
import {
  IconBed,
  IconCamera,
  IconClock,
  IconCoffee,
  IconGitBranch,
  IconGrip,
  IconMapPin,
  IconTrain,
  IconTrash,
  IconUtensils,
} from "@/components/ui-icons";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type { ItineraryCategory, ItineraryItem } from "@/types/editorial-trip";

function CategoryBadge({ category }: { category: ItineraryCategory }) {
  const map: Record<ItineraryCategory, { label: string; icon: React.ReactNode }> = {
    sight: { label: "风景", icon: <IconCamera size={12} /> },
    food: { label: "餐饮", icon: <IconUtensils size={12} /> },
    cafe: { label: "咖啡茶室", icon: <IconCoffee size={12} /> },
    hotel: { label: "住宿", icon: <IconBed size={12} /> },
    transit: { label: "交通", icon: <IconTrain size={12} /> },
  };
  const info = map[category] ?? map.sight;
  return (
    <span className="card-category-pill">
      {info.icon}
      <span>{info.label}</span>
    </span>
  );
}

interface ItineraryCardProps {
  item: ItineraryItem;
  dayIndex: number;
  index: number;
  totalInDay: number;
  totalDays: number;
  onDragStart: (e: React.DragEvent, dayIndex: number, itemId: string) => void;
  onMoveStep: (dayIndex: number, itemId: string, delta: -1 | 1) => void;
  onMoveToDay: (fromDay: number, itemId: string, toDay: number) => void;
  onRemove: (dayIndex: number, itemId: string) => void;
}

function ItineraryCardInner({
  item,
  dayIndex,
  index,
  totalInDay,
  totalDays,
  onDragStart,
  onMoveStep,
  onMoveToDay,
  onRemove,
}: ItineraryCardProps) {
  const isHovered = useTripCanvasStore((s) => s.hoveredItemId === item.id);
  const isSelected = useTripCanvasStore((s) => s.selectedItemId === item.id);

  return (
    <article
      draggable
      onDragStart={(e) => onDragStart(e, dayIndex, item.id)}
      onMouseEnter={() => {
        tripCanvasActions.setHoveredItem(item.id);
        tripCanvasActions.flyTo(item.coordinates);
      }}
      onMouseLeave={() => tripCanvasActions.setHoveredItem(null)}
      onClick={() => {
        tripCanvasActions.setActiveDay(dayIndex);
        tripCanvasActions.selectItem(item.id);
        tripCanvasActions.flyTo(item.coordinates);
      }}
      className={`itinerary-card ${isHovered ? "is-hovered" : ""} ${isSelected ? "is-selected" : ""} ${item.isBranch ? "is-branch" : ""} ${item.category === "transit" ? "is-ticket" : ""}`}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          tripCanvasActions.setActiveDay(dayIndex);
          tripCanvasActions.selectItem(item.id);
          tripCanvasActions.flyTo(item.coordinates);
        }
      }}
    >
      <div
        className="itinerary-card-drag"
        title="拖拽调整顺序或跨天移动"
        aria-hidden="true"
      >
        <IconGrip size={15} />
      </div>

      <div
        className="itinerary-card-thumb"
        style={{ background: item.blurhash ?? "var(--bg-subtle)" }}
      >
        <Image
          src={item.coverUrl}
          alt={item.name}
          fill
          sizes="(max-width: 640px) 100px, 128px"
          className="object-cover"
        />
        <span className="itinerary-card-seq">{index + 1}</span>
      </div>

      <div className="itinerary-card-body">
        <div className="itinerary-card-meta-row">
          <span className="itinerary-card-time tabular-nums">
            <IconClock size={12} />
            {item.startTime ?? "弹性时间"} · {item.durationMin}m
          </span>
          <CategoryBadge category={item.category} />
          {item.isBranch && (
            <span className="card-branch-pill">
              <IconGitBranch size={11} />
              个人分支
            </span>
          )}
        </div>

        <h3 className="itinerary-card-title">{item.name}</h3>

        {item.aiNote && (
          <p className="itinerary-card-note">{item.aiNote}</p>
        )}

        <div className="itinerary-card-foot">
          <div className="itinerary-card-tags">
            {item.tags.slice(0, 3).map((tag) => (
              <span className="card-mini-tag" key={tag}>
                {tag}
              </span>
            ))}
            {typeof item.estimatedCostYuan === "number" && (
              <span className="card-cost-tag tabular-nums">
                {item.estimatedCostYuan === 0
                  ? "免费"
                  : `¥${item.estimatedCostYuan}`}
              </span>
            )}
          </div>

          <div
            className="itinerary-card-controls"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="mini-ctrl-btn"
              disabled={index === 0}
              onClick={() => onMoveStep(dayIndex, item.id, -1)}
              aria-label={`上移 ${item.name}`}
              title="上移"
            >
              ↑
            </button>
            <button
              type="button"
              className="mini-ctrl-btn"
              disabled={index === totalInDay - 1}
              onClick={() => onMoveStep(dayIndex, item.id, 1)}
              aria-label={`下移 ${item.name}`}
              title="下移"
            >
              ↓
            </button>
            {totalDays > 1 && (
              <button
                type="button"
                className="mini-ctrl-btn"
                onClick={() =>
                  onMoveToDay(
                    dayIndex,
                    item.id,
                    dayIndex === totalDays ? 1 : dayIndex + 1,
                  )
                }
                aria-label={`移动到 Day ${dayIndex === totalDays ? 1 : dayIndex + 1}`}
                title={`移至 Day ${dayIndex === totalDays ? 1 : dayIndex + 1}`}
              >
                <IconMapPin size={12} />
                D{dayIndex === totalDays ? 1 : dayIndex + 1}
              </button>
            )}
            <button
              type="button"
              className="mini-ctrl-btn danger"
              onClick={() => onRemove(dayIndex, item.id)}
              aria-label={`移除 ${item.name}`}
              title="移除节点"
            >
              <IconTrash size={12} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export const ItineraryCard = memo(ItineraryCardInner);
