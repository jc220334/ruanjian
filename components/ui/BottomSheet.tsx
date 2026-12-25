"use client";

import { useRef, type ReactNode } from "react";
import {
  tripCanvasActions,
  useTripCanvasStore,
  type DrawerSnapPoint,
} from "@/stores/useTripCanvasStore";

const SNAP_POINTS: DrawerSnapPoint[] = [15, 50, 90];

export function BottomSheet({
  header,
  children,
}: {
  header?: ReactNode;
  children: ReactNode;
}) {
  const snapPoint = useTripCanvasStore((s) => s.drawerSnapPoint);
  const startYRef = useRef<number | null>(null);
  const startSnapRef = useRef<DrawerSnapPoint>(50);

  const snapToNearest = (targetPercent: number) => {
    let best: DrawerSnapPoint = 50;
    let minDiff = Infinity;
    for (const candidate of SNAP_POINTS) {
      const diff = Math.abs(candidate - targetPercent);
      if (diff < minDiff) {
        minDiff = diff;
        best = candidate;
      }
    }
    tripCanvasActions.setDrawerSnapPoint(best);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) {
      return;
    }
    startYRef.current = e.clientY;
    startSnapRef.current = snapPoint;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    const dy = startYRef.current - e.clientY;
    startYRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const deltaPercent = (dy / vh) * 100;
    snapToNearest(startSnapRef.current + deltaPercent);
  };

  const translateY = 100 - snapPoint;

  return (
    <section
      className="mobile-bottom-sheet glass-panel"
      style={{ transform: `translate3d(0, ${translateY}%, 0)` }}
      aria-label="行程卡片抽屉"
    >
      <div
        className="bottom-sheet-handle-area"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        <div className="bottom-sheet-pill" aria-hidden="true" />
        <div className="bottom-sheet-snap-tabs" role="group" aria-label="抽屉高度档位">
          {SNAP_POINTS.map((pt) => (
            <button
              key={pt}
              type="button"
              className={snapPoint === pt ? "snap-btn active" : "snap-btn"}
              onClick={(e) => {
                e.stopPropagation();
                tripCanvasActions.setDrawerSnapPoint(pt);
              }}
            >
              {pt === 15 ? "看地图" : pt === 50 ? "半屏" : "全览"}
            </button>
          ))}
        </div>
      </div>
      {header && <div className="bottom-sheet-sticky-head">{header}</div>}
      <div className="bottom-sheet-scroll">{children}</div>
    </section>
  );
}
