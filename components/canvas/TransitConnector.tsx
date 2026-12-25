"use client";

import { IconCar, IconRoute, IconTrain, IconWalk } from "@/components/ui-icons";
import type { TransitMode } from "@/types/editorial-trip";

const MODE_LABEL: Record<TransitMode, string> = {
  walk: "步行",
  metro: "地铁公交",
  drive: "打车驾车",
  ride: "骑行",
};

export function TransitConnector({
  mode,
  durationMin,
  distanceKm,
  summary,
  routeSource,
}: {
  mode: TransitMode;
  durationMin: number;
  distanceKm?: number;
  summary?: string;
  routeSource?: "baidu" | "estimated";
}) {
  return (
    <div
      className="transit-connector"
      title={summary || undefined}
      aria-label={`下一站通勤：${MODE_LABEL[mode]}约 ${durationMin} 分钟`}
    >
      <span className="transit-line" aria-hidden="true" />
      <span className="transit-chip">
        {mode === "walk" ? (
          <IconWalk size={13} />
        ) : mode === "metro" ? (
          <IconTrain size={13} />
        ) : mode === "ride" ? (
          <IconRoute size={13} />
        ) : (
          <IconCar size={13} />
        )}
        <span>
          {MODE_LABEL[mode]} {durationMin} 分钟
          {typeof distanceKm === "number" ? ` · ${distanceKm} km` : ""}
          {routeSource === "baidu" ? " · 实景" : ""}
        </span>
      </span>
    </div>
  );
}
