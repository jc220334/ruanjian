import type { AccentKey } from "@/lib/theme-accents";

export type ItineraryCategory =
  | "sight"
  | "food"
  | "hotel"
  | "cafe"
  | "transit";

export type CoordSystem = "gcj02" | "bd09";

export type TransitMode = "walk" | "drive" | "metro" | "ride";

export interface ItineraryItem {
  id: string;
  name: string;
  category: ItineraryCategory;
  coordinates: [number, number]; // [lng, lat]
  coordSystem?: CoordSystem;
  coverUrl: string;
  blurhash?: string;
  startTime?: string;
  durationMin: number;
  transitToNext?: {
    mode: TransitMode;
    durationMin: number;
    distanceKm?: number;
    polyline?: [number, number][]; // BD-09 [lng, lat][]
    summary?: string;
    routeSource?: "baidu" | "estimated";
    baiduMode?: "driving" | "walking" | "riding" | "transit";
  };
  tags: string[];
  aiNote?: string;
  address?: string;
  openHours?: string;
  openAlert?: string;
  tips?: string[];
  estimatedCostYuan?: number;
  gallery?: string[];
  participants?: string[];
  isBranch?: boolean;
}

export interface DaySchedule {
  dayIndex: number;
  date: string;
  summary: string;
  items: ItineraryItem[];
}

export interface NearbyPoi {
  id: string;
  name: string;
  category: ItineraryCategory;
  coordinates: [number, number];
  coordSystem?: CoordSystem;
  coverUrl: string;
  durationMin: number;
  tags: string[];
  aiNote: string;
  openHours: string;
  openAlert?: string;
  tips: string[];
  estimatedCostYuan?: number;
  address?: string;
}

export type TripThemeKey = "coastal" | "ancient" | "food" | "indoor";

export interface RecommendedOrigin {
  city: string;
  travelHint: string;
}

export interface TripPlan {
  id: string;
  title: string;
  subtitle?: string;
  region?: string;
  coverUrl?: string;
  accentKey?: AccentKey;
  themes?: TripThemeKey[];
  recommendedOrigins?: RecommendedOrigin[];
  destination: {
    name: string;
    themeAccent: string;
    center: [number, number]; // [lng, lat]
    coordSystem?: CoordSystem;
  };
  dateRange: { start: string; end: string };
  pace: "relaxed" | "balanced" | "packed";
  days: DaySchedule[];
  nearbyPois?: NearbyPoi[];
  estimatedBudgetYuan?: number;
  likes?: number;
  sourceTripId?: string;
  collaborativeUrl?: string;
  isCoastal?: boolean;
  isDemo?: boolean;
}

export type QuickIntentKey =
  | "slower"
  | "indoor_rain"
  | "budget"
  | "food"
  | "photo";

export type CanvasStreamEvent =
  | {
      type: "start";
      targetDayIndex: number;
      prompt: string;
    }
  | {
      type: "skeleton";
      targetDayIndex: number;
      count: number;
      mode: "append" | "replace";
    }
  | {
      type: "item";
      targetDayIndex: number;
      item: ItineraryItem;
      replaceAll?: boolean;
      index: number;
    }
  | {
      type: "replace_day";
      targetDayIndex: number;
      summary: string;
      items: ItineraryItem[];
    }
  | {
      type: "summary";
      message: string;
      providerMode: "live" | "curated";
    }
  | {
      type: "done";
    }
  | {
      type: "error";
      message: string;
    };
