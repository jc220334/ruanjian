import type { AccentKey } from "@/lib/theme-accents";

export type ItineraryCategory =
  | "sight"
  | "food"
  | "hotel"
  | "cafe"
  | "transit";

export type TransitMode = "walk" | "drive" | "metro";

export interface ItineraryItem {
  id: string;
  name: string;
  category: ItineraryCategory;
  coordinates: [number, number]; // [lng, lat]
  coverUrl: string;
  blurhash?: string;
  startTime?: string;
  durationMin: number;
  transitToNext?: {
    mode: TransitMode;
    durationMin: number;
    distanceKm?: number;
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

export interface TripPlan {
  id: string;
  title: string;
  subtitle?: string;
  region?: string;
  coverUrl?: string;
  accentKey?: AccentKey;
  destination: {
    name: string;
    themeAccent: string;
    center: [number, number]; // [lng, lat]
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
