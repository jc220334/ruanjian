export default function TripWorkbenchLoading() {
  return (
    <div className="workbench-skeleton" role="status" aria-label="工作台加载中">
      <div className="workbench-skeleton-left">
        <div className="skeleton-stack">
          <div className="skeleton-line title" style={{ height: 20 }} />
          <div className="itinerary-skeleton-card">
            <div className="skeleton-thumb" />
            <div className="skeleton-body">
              <div className="skeleton-line short" />
              <div className="skeleton-line title" />
              <div className="skeleton-line long" />
            </div>
          </div>
          <div className="itinerary-skeleton-card">
            <div className="skeleton-thumb" />
            <div className="skeleton-body">
              <div className="skeleton-line short" />
              <div className="skeleton-line title" />
              <div className="skeleton-line long" />
            </div>
          </div>
          <div className="itinerary-skeleton-card">
            <div className="skeleton-thumb" />
            <div className="skeleton-body">
              <div className="skeleton-line short" />
              <div className="skeleton-line title" />
              <div className="skeleton-line long" />
            </div>
          </div>
        </div>
      </div>
      <div className="workbench-skeleton-map" />
    </div>
  );
}
