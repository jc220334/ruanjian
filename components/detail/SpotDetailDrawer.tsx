"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import {
  IconAlert,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconCompass,
  IconMapPin,
  IconPlus,
  IconSparkles,
  IconX,
} from "@/components/ui-icons";
import { openNativeMapNavigation, triggerHaptic } from "@/lib/android/bridge";
import {
  tripCanvasActions,
  useTripCanvasStore,
} from "@/stores/useTripCanvasStore";
import type {
  DaySchedule,
  ItineraryItem,
  NearbyPoi,
} from "@/types/editorial-trip";

interface SpotDetailDrawerProps {
  days: DaySchedule[];
  nearbyPois?: NearbyPoi[];
  onAddNearbyPoi: (poi: NearbyPoi, targetDayIndex: number) => void;
}

export function SpotDetailDrawer({
  days,
  nearbyPois = [],
  onAddNearbyPoi,
}: SpotDetailDrawerProps) {
  const selectedItemId = useTripCanvasStore((s) => s.selectedItemId);
  const selectedNearbyPoiId = useTripCanvasStore((s) => s.selectedNearbyPoiId);
  const activeDayIndex = useTripCanvasStore((s) => s.activeDayIndex);

  const selectionKey = `${selectedItemId ?? ""}:${selectedNearbyPoiId ?? ""}:${activeDayIndex}`;
  const [photoState, setPhotoState] = useState<{ key: string; idx: number }>({
    key: selectionKey,
    idx: 0,
  });
  const [targetDayState, setTargetDayState] = useState<{
    key: string;
    day: number;
  }>({
    key: selectionKey,
    day: activeDayIndex,
  });

  const photoIdx = photoState.key === selectionKey ? photoState.idx : 0;
  const targetDay =
    targetDayState.key === selectionKey ? targetDayState.day : activeDayIndex;

  const matchedItem: { item: ItineraryItem; dayIndex: number } | null = (() => {
    if (!selectedItemId) return null;
    for (const day of days) {
      const found = day.items.find((i) => i.id === selectedItemId);
      if (found) return { item: found, dayIndex: day.dayIndex };
    }
    return null;
  })();

  const matchedPoi = selectedNearbyPoiId
    ? nearbyPois.find((p) => p.id === selectedNearbyPoiId) ?? null
    : null;

  const isOpen = Boolean(matchedItem || matchedPoi);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        tripCanvasActions.closeDetailDrawer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  if (!isOpen) return null;

  const subject = matchedItem?.item ?? matchedPoi!;
  const gallery =
    matchedItem?.item.gallery && matchedItem.item.gallery.length > 0
      ? matchedItem.item.gallery
      : [subject.coverUrl];
  const currentCover = gallery[photoIdx % gallery.length] ?? subject.coverUrl;

  return (
    <aside
      className="spot-detail-drawer glass-panel"
      role="dialog"
      aria-label={`${subject.name} 景点详情`}
    >
      <div className="detail-drawer-head">
        <span className="detail-kind-badge">
          {matchedItem ? `Day ${matchedItem.dayIndex} 已排入` : "周边推荐 POI"}
        </span>
        <button
          type="button"
          className="glass-icon-btn"
          onClick={() => tripCanvasActions.closeDetailDrawer()}
          aria-label="关闭详情抽屉"
        >
          <IconX size={16} />
        </button>
      </div>

      <div className="detail-media-box">
        <Image
          src={currentCover}
          alt={subject.name}
          fill
          sizes="(max-width: 768px) 100vw, 400px"
          className="object-cover"
        />
        {gallery.length > 1 && (
          <div className="detail-carousel-ctrl">
            <button
              type="button"
              className="glass-icon-btn"
              aria-label="上一张照片"
              onClick={() =>
                setPhotoState({
                  key: selectionKey,
                  idx: (photoIdx - 1 + gallery.length) % gallery.length,
                })
              }
            >
              <IconChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="glass-icon-btn"
              aria-label="下一张照片"
              onClick={() =>
                setPhotoState({
                  key: selectionKey,
                  idx: (photoIdx + 1) % gallery.length,
                })
              }
            >
              <IconChevronRight size={15} />
            </button>
          </div>
        )}
      </div>

      <div className="detail-drawer-body">
        <h2>{subject.name}</h2>

        <div className="detail-meta-strip tabular-nums">
          <span>
            <IconClock size={14} />
            建议停留 {subject.durationMin} 分钟
          </span>
          {typeof subject.estimatedCostYuan === "number" && (
            <span>
              {subject.estimatedCostYuan === 0
                ? "免费开放"
                : `参考花费 ¥${subject.estimatedCostYuan}`}
            </span>
          )}
        </div>

        {subject.openAlert && (
          <div className="detail-alert-box" role="note">
            <IconAlert size={15} />
            <span>{subject.openAlert}</span>
          </div>
        )}

        {subject.aiNote && (
          <div className="detail-ai-note">
            <IconSparkles size={14} />
            <p>{subject.aiNote}</p>
          </div>
        )}

        <dl className="detail-info-list">
          {subject.openHours && (
            <div>
              <dt>开放时间</dt>
              <dd className="tabular-nums">{subject.openHours}</dd>
            </div>
          )}
          {subject.address && (
            <div>
              <dt>所在位置</dt>
              <dd>{subject.address}</dd>
            </div>
          )}
          <div>
            <dt>地理坐标</dt>
            <dd className="tabular-nums">
              {subject.coordinates[0].toFixed(4)}, {subject.coordinates[1].toFixed(4)}
            </dd>
          </div>
        </dl>

        {subject.tips && subject.tips.length > 0 && (
          <div className="detail-tips-block">
            <h3>避坑贴士</h3>
            <ul>
              {subject.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="detail-tags-row">
          {subject.tags.map((tag) => (
            <span className="card-mini-tag" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      </div>

      <div className="detail-drawer-foot">
        {matchedPoi ? (
          <div className="detail-add-row">
            <select
              aria-label="选择要加入的天数"
              value={targetDay}
              onChange={(e) =>
                setTargetDayState({
                  key: selectionKey,
                  day: Number(e.target.value),
                })
              }
            >
              {days.map((d) => (
                <option key={d.dayIndex} value={d.dayIndex}>
                  加入 Day {d.dayIndex}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="primary detail-add-btn"
              onClick={() => {
                triggerHaptic("impact");
                onAddNearbyPoi(matchedPoi, targetDay);
                tripCanvasActions.closeDetailDrawer();
              }}
            >
              <IconPlus size={15} />
              加入 Day {targetDay}
            </button>
            <button
              type="button"
              className="detail-nav-btn"
              onClick={() => {
                triggerHaptic("impact");
                openNativeMapNavigation({
                  coordinates: subject.coordinates,
                  coordSystem: subject.coordSystem,
                  name: subject.name,
                });
              }}
              aria-label={`唤起地图导航至 ${subject.name}`}
            >
              <IconCompass size={15} />
              导航
            </button>
          </div>
        ) : (
          <div className="detail-add-row">
            <button
              type="button"
              className="detail-focus-btn"
              onClick={() => {
                triggerHaptic("tick");
                tripCanvasActions.flyTo(subject.coordinates, 14.2);
              }}
            >
              <IconMapPin size={15} />
              地图聚焦
            </button>
            <button
              type="button"
              className="primary detail-add-btn"
              onClick={() => {
                triggerHaptic("impact");
                openNativeMapNavigation({
                  coordinates: subject.coordinates,
                  coordSystem: subject.coordSystem,
                  name: subject.name,
                });
              }}
            >
              <IconCompass size={15} />
              唤起地图导航
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
