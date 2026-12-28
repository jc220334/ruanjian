"use client";

import dynamic from "next/dynamic";

type WorkspaceView = "new" | "join" | "collaborate" | "plans" | "plan" | "live";

function WorkspaceLoadingFallback() {
  return (
    <div
      className="coastal-shell"
      role="status"
      aria-live="polite"
      aria-label="工作区加载中"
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
          <div className="skeleton-line title" style={{ maxWidth: 300, height: 22 }} />
          <div className="skeleton-line long" style={{ maxWidth: 440 }} />
          <div className="itinerary-skeleton-card" style={{ marginTop: 12 }}>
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

const MemberWorkspace = dynamic(
  () =>
    import("@/components/member-workspace").then((mod) => mod.MemberWorkspace),
  { loading: () => <WorkspaceLoadingFallback /> },
);

const TravelApp = dynamic(
  () => import("@/components/travel-app").then((mod) => mod.TravelApp),
  { loading: () => <WorkspaceLoadingFallback /> },
);

export function WorkspaceEntry({
  useDb,
  view,
  tripId,
}: {
  useDb: boolean;
  view: WorkspaceView;
  tripId?: string;
}) {
  return useDb ? (
    <MemberWorkspace view={view} tripId={tripId} />
  ) : (
    <TravelApp view={view} tripId={tripId} />
  );
}
