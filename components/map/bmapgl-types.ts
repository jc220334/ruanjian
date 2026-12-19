export interface BMapGLPoint {
  lng: number;
  lat: number;
}

export interface BMapGLPixel {
  x: number;
  y: number;
}

export interface BMapGLPolylineOptions {
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
  strokeStyle?: "solid" | "dashed";
}

export interface BMapGLOverlay {
  _type?: string;
}

export interface BMapGLMapInstance {
  centerAndZoom(point: BMapGLPoint, zoom: number): void;
  enableScrollWheelZoom(enable?: boolean): void;
  setMapStyleV2(style: { styleJson?: unknown[]; styleId?: string }): void;
  setViewport(
    points: BMapGLPoint[],
    options?: {
      margins?: [number, number, number, number];
      enableAnimation?: boolean;
      zoomFactor?: number;
    },
  ): void;
  flyTo?(point: BMapGLPoint, zoom?: number): void;
  setTilt(tilt: number): void;
  zoomIn(): void;
  zoomOut(): void;
  getZoom(): number;
  getCenter(): BMapGLPoint;
  pointToPixel(point: BMapGLPoint): BMapGLPixel;
  addOverlay(overlay: BMapGLOverlay): void;
  removeOverlay(overlay: BMapGLOverlay): void;
  clearOverlays(): void;
  addEventListener(event: string, handler: () => void): void;
  removeEventListener(event: string, handler: () => void): void;
  destroy?(): void;
}

export interface BMapGLNamespace {
  Map: new (
    container: HTMLElement,
    options?: { enableRotate?: boolean; enableTilt?: boolean },
  ) => BMapGLMapInstance;
  Point: new (lng: number, lat: number) => BMapGLPoint;
  Polyline: new (
    points: BMapGLPoint[],
    options?: BMapGLPolylineOptions,
  ) => BMapGLOverlay;
}
