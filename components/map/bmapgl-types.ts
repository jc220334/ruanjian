export interface BMapGLPoint {
  lng: number;
  lat: number;
}

export interface BMapGLSize {
  width: number;
  height: number;
}

export interface BMapGLPixel {
  x: number;
  y: number;
}

export interface BMapGLStrokeTexture {
  url: string;
  width: number;
  height: number;
}

export interface BMapGLDisplayOptions {
  poi?: boolean;
  poiText?: boolean;
  poiIcon?: boolean;
  overlay?: boolean;
  building?: boolean;
  skyColors?: [string, string];
}

export interface BMapGLPolylineOptions {
  strokeColor?: string;
  strokeWeight?: number;
  strokeOpacity?: number;
  strokeStyle?: "solid" | "dashed";
  strokeTexture?: BMapGLStrokeTexture;
  enableClicking?: boolean;
}

export interface BMapGLOverlay {
  _type?: string;
}

export interface BMapGLLabel extends BMapGLOverlay {
  setStyle(styles: Record<string, string | number>): void;
  setContent(content: string): void;
  setZIndex(zIndex: number): void;
  setPosition?(point: BMapGLPoint): void;
  hide?(): void;
  show?(): void;
  domElement?: HTMLElement;
  addEventListener(event: string, handler: () => void): void;
  removeEventListener?(event: string, handler: () => void): void;
}

export interface BMapGLMapInstance {
  centerAndZoom(point: BMapGLPoint, zoom: number): void;
  enableScrollWheelZoom(enable?: boolean): void;
  disableDoubleClickZoom?(): void;
  disablePinchToZoom?(): void;
  setMapStyleV2(style: { styleJson?: unknown[]; styleId?: string }): void;
  setMapType?(mapType: unknown): void;
  setDisplayOptions?(options: BMapGLDisplayOptions): void;
  getPanes?(): Record<string, HTMLElement>;
  setViewport(
    points: BMapGLPoint[],
    options?: {
      margins?: [number, number, number, number];
      enableAnimation?: boolean;
      noAnimation?: boolean;
      zoomFactor?: number;
      delay?: number;
    },
  ): void;
  getViewport?(
    points: BMapGLPoint[],
    options?: {
      margins?: [number, number, number, number];
      zoomFactor?: number;
    },
  ): { center: BMapGLPoint; zoom: number };
  setCenter?(
    point: BMapGLPoint,
    options?: { noAnimation?: boolean; callback?: () => void },
  ): void;
  panTo?(point: BMapGLPoint): void;
  setZoom?(
    zoom: number,
    options?: {
      noAnimation?: boolean;
      zoomCenter?: BMapGLPoint;
      callback?: () => void;
    },
  ): void;
  flyTo?(point: BMapGLPoint, zoom?: number): void;
  setTilt(tilt: number): void;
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
    options?: {
      enableRotate?: boolean;
      enableTilt?: boolean;
      displayOptions?: BMapGLDisplayOptions;
    },
  ) => BMapGLMapInstance;
  Point: new (lng: number, lat: number) => BMapGLPoint;
  Size?: new (width: number, height: number) => BMapGLSize;
  Label?: new (
    content: string,
    options?: { position?: BMapGLPoint; offset?: BMapGLSize },
  ) => BMapGLLabel;
  Polyline: new (
    points: BMapGLPoint[],
    options?: BMapGLPolylineOptions,
  ) => BMapGLOverlay;
}
