"use client";

import { useSyncExternalStore } from "react";
import type { DetourAnalysis } from "@/lib/geo-utils";

export type MapLayerMode = "baidu" | "satellite" | "editorial";
export type DrawerSnapPoint = 15 | 50 | 90;
const HAS_BAIDU_MAP_AK = Boolean(process.env.NEXT_PUBLIC_BAIDU_MAP_AK?.trim());

export interface FlyToRequest {
  coords: [number, number];
  zoom?: number;
  nonce: number;
}

export interface FitBoundsRequest {
  points: [number, number][];
  nonce: number;
}

export interface UndoSnapshot<T = unknown> {
  label: string;
  payload: T;
  timestamp: number;
}

export interface TripCanvasState {
  activeTripId: string | null;
  activeDayIndex: number;
  hoveredItemId: string | null;
  selectedItemId: string | null;
  selectedNearbyPoiId: string | null;
  drawerSnapPoint: DrawerSnapPoint;
  isGenerating: boolean;
  generatingDayIndex: number | null;
  generatingSkeletonCount: number;
  mapLayer: MapLayerMode;
  mapPitch3D: boolean;
  mapDegraded: boolean;
  flyToRequest: FlyToRequest | null;
  fitBoundsRequest: FitBoundsRequest | null;
  lastChangeSummary: string | null;
  detourBanner: (DetourAnalysis & { dayIndex: number }) | null;
  undoStack: UndoSnapshot[];
}

const initialState: TripCanvasState = {
  activeTripId: null,
  activeDayIndex: 1,
  hoveredItemId: null,
  selectedItemId: null,
  selectedNearbyPoiId: null,
  drawerSnapPoint: 50,
  isGenerating: false,
  generatingDayIndex: null,
  generatingSkeletonCount: 0,
  mapLayer: HAS_BAIDU_MAP_AK ? "baidu" : "editorial",
  mapPitch3D: false,
  mapDegraded: false,
  flyToRequest: null,
  fitBoundsRequest: null,
  lastChangeSummary: null,
  detourBanner: null,
  undoStack: [],
};

let state: TripCanvasState = initialState;
let requestNonce = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(
  updater:
    | Partial<TripCanvasState>
    | ((prev: TripCanvasState) => TripCanvasState),
) {
  state =
    typeof updater === "function" ? updater(state) : { ...state, ...updater };
  emit();
}

export function subscribeTripCanvas(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTripCanvasSnapshot(): TripCanvasState {
  return state;
}

/**
 * 原子化订阅画布与地图联动状态，避免悬停某卡片时引发整个列表重渲染。
 */
export function useTripCanvasStore<T>(
  selector: (snapshot: TripCanvasState) => T,
): T {
  return useSyncExternalStore(
    subscribeTripCanvas,
    () => selector(state),
    () => selector(initialState),
  );
}

export const tripCanvasActions = {
  reset(dayIndex = 1, tripId: string | null = null) {
    state = {
      ...initialState,
      activeTripId: tripId,
      activeDayIndex: dayIndex,
    };
    emit();
  },
  setActiveDay(dayIndex: number) {
    if (state.activeDayIndex === dayIndex) return;
    setState({ activeDayIndex: dayIndex });
  },
  setHoveredItem(itemId: string | null) {
    if (state.hoveredItemId === itemId) return;
    setState({ hoveredItemId: itemId });
  },
  selectItem(itemId: string | null) {
    setState({
      selectedItemId: itemId,
      selectedNearbyPoiId: null,
    });
  },
  selectNearbyPoi(poiId: string | null) {
    setState({
      selectedNearbyPoiId: poiId,
      selectedItemId: null,
    });
  },
  closeDetailDrawer() {
    setState({
      selectedItemId: null,
      selectedNearbyPoiId: null,
    });
  },
  setDrawerSnapPoint(point: DrawerSnapPoint) {
    setState({ drawerSnapPoint: point });
  },
  setGenerating(
    isGenerating: boolean,
    dayIndex: number | null = null,
    skeletonCount = 0,
  ) {
    setState({
      isGenerating,
      generatingDayIndex: dayIndex,
      generatingSkeletonCount: skeletonCount,
    });
  },
  setMapLayer(mapLayer: MapLayerMode) {
    setState({ mapLayer });
  },
  togglePitch3D() {
    setState((prev) => ({ ...prev, mapPitch3D: !prev.mapPitch3D }));
  },
  setMapDegraded(mapDegraded: boolean) {
    setState({ mapDegraded });
  },
  flyTo(coords: [number, number], zoom?: number) {
    requestNonce += 1;
    setState({
      flyToRequest: { coords, zoom, nonce: requestNonce },
    });
  },
  fitBounds(points: [number, number][]) {
    requestNonce += 1;
    setState({
      fitBoundsRequest: { points, nonce: requestNonce },
    });
  },
  setLastChangeSummary(summary: string | null) {
    setState({ lastChangeSummary: summary });
  },
  setDetourBanner(detourBanner: (DetourAnalysis & { dayIndex: number }) | null) {
    setState({ detourBanner });
  },
  pushUndo<T>(label: string, payload: T) {
    setState((prev) => ({
      ...prev,
      undoStack: [
        { label, payload, timestamp: Date.now() },
        ...prev.undoStack,
      ].slice(0, 12),
    }));
  },
  popUndo<T>(): UndoSnapshot<T> | null {
    const [top, ...rest] = state.undoStack;
    if (!top) return null;
    setState({ undoStack: rest });
    return top as UndoSnapshot<T>;
  },
};
