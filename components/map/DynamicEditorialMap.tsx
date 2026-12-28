"use client";

import dynamic from "next/dynamic";

export const EditorialMap = dynamic(
  () => import("@/components/map/EditorialMap").then((mod) => mod.EditorialMap),
  {
    ssr: false,
    loading: () => (
      <div
        className="workbench-skeleton-map"
        style={{ minHeight: 360 }}
        role="status"
        aria-label="地图加载中"
      />
    ),
  },
);
