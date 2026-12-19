import type { TransitMode } from "@/types/editorial-trip";

export type BaiduRouteMode = "driving" | "walking" | "riding" | "transit";

export interface ResolvedDayRouteLeg {
  id: string;
  ok: boolean;
  source: "baidu" | "fallback";
  baiduMode: BaiduRouteMode;
  transitMode: TransitMode;
  distanceMeters: number;
  durationMinutes: number;
  summary?: string;
  polyline: [number, number][]; // BD-09 [lng, lat]
  cached?: boolean;
  stale?: boolean;
}
