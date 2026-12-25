"use client";

export function ItinerarySkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="skeleton-stack" aria-live="polite" aria-label="正在流式生成行程节点">
      {Array.from({ length: count }).map((_, idx) => (
        <div className="itinerary-skeleton-card" key={idx}>
          <div className="skeleton-thumb" />
          <div className="skeleton-body">
            <div className="skeleton-line short" />
            <div className="skeleton-line title" />
            <div className="skeleton-line long" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function WorkbenchHydrationSkeleton() {
  return (
    <div className="workbench-skeleton" role="status" aria-label="工作台加载中">
      <div className="workbench-skeleton-left">
        <div className="skeleton-pill-row" />
        <ItinerarySkeleton count={3} />
      </div>
      <div className="workbench-skeleton-map" />
    </div>
  );
}
