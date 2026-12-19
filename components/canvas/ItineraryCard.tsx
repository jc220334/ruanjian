"use client";

import Image from "next/image";
import React, { memo, useEffect, useRef, useState } from "react";
import {
  IconArrowDown,
  IconArrowUp,
  IconBed,
  IconCamera,
  IconClock,
  IconCoffee,
  IconGitBranch,
  IconGrip,
  IconMapPin,
  IconMoreHorizontal,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const nextDayTarget = dayIndex === totalDays ? 1 : dayIndex + 1;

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
        title="拖拽调整顺序或换到另一天"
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
        <div className="itinerary-card-top-row">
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

          <div
            ref={menuRef}
            className="card-menu-anchor"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="card-menu-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`${item.name} 更多操作`}
              title="调整或移除"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <IconMoreHorizontal size={15} />
            </button>

            {menuOpen && (
              <div className="card-overflow-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="card-overflow-item"
                  disabled={index === 0}
                  onClick={() => {
                    onMoveStep(dayIndex, item.id, -1);
                    setMenuOpen(false);
                  }}
                >
                  <IconArrowUp size={13} />
                  <span>上移一位</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="card-overflow-item"
                  disabled={index === totalInDay - 1}
                  onClick={() => {
                    onMoveStep(dayIndex, item.id, 1);
                    setMenuOpen(false);
                  }}
                >
                  <IconArrowDown size={13} />
                  <span>下移一位</span>
                </button>
                {totalDays > 1 && (
                  <button
                    type="button"
                    role="menuitem"
                    className="card-overflow-item"
                    onClick={() => {
                      onMoveToDay(dayIndex, item.id, nextDayTarget);
                      setMenuOpen(false);
                    }}
                  >
                    <IconMapPin size={13} />
                    <span>移至 Day {nextDayTarget}</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="card-overflow-item danger"
                  onClick={() => {
                    onRemove(dayIndex, item.id);
                    setMenuOpen(false);
                  }}
                >
                  <IconTrash size={13} />
                  <span>从行程移除</span>
                </button>
              </div>
            )}
          </div>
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
          </div>
          {typeof item.estimatedCostYuan === "number" && (
            <span className="card-cost-tag tabular-nums">
              {item.estimatedCostYuan === 0
                ? "免费"
                : `¥${item.estimatedCostYuan}`}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export const ItineraryCard = memo(ItineraryCardInner);
