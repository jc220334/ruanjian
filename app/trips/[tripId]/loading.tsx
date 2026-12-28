export default function TripWorkspaceLoading() {
  return (
    <div
      className="coastal-shell"
      role="status"
      aria-live="polite"
      aria-label="协作工作区加载中"
    >
      <div
        className="coastal-stage"
        style={{
          maxWidth: 1120,
          margin: "0 auto",
          padding: "92px 20px 40px",
          width: "100%",
        }}
      >
        <div className="skeleton-stack">
          <div className="skeleton-line title" style={{ maxWidth: 320, height: 22 }} />
          <div className="skeleton-line long" style={{ maxWidth: 460 }} />
          <div className="itinerary-skeleton-card" style={{ marginTop: 12 }}>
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
    </div>
  );
}
