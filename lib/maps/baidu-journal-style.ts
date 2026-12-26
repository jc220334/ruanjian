import type { TransitMode } from "@/types/editorial-trip";

export interface BaiduStyleRule {
  featureType: string;
  elementType?: string;
  stylers: {
    color?: string;
    visibility?: "on" | "off";
    weight?: number;
    lightness?: number;
    saturation?: number;
    fontsize?: number;
  };
}

/** 浅色低饱和“杂志手账风”百度矢量底图样式 */
export const BAIDU_JOURNAL_LIGHT_STYLE_JSON: BaiduStyleRule[] = [
  {
    featureType: "land",
    elementType: "geometry",
    stylers: { color: "#f4f1ea" },
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: { color: "#cde1e7" },
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: { color: "#5e8594" },
  },
  {
    featureType: "water",
    elementType: "labels.text.stroke",
    stylers: { color: "#eef6f8", weight: 2 },
  },
  {
    featureType: "green",
    elementType: "geometry",
    stylers: { color: "#dce6d9" },
  },
  {
    featureType: "building",
    elementType: "geometry",
    stylers: { color: "#ebe6dc", visibility: "on" },
  },
  {
    featureType: "manmade",
    elementType: "geometry",
    stylers: { color: "#eee9df" },
  },
  {
    featureType: "highway",
    elementType: "geometry.fill",
    stylers: { color: "#e8dfd0" },
  },
  {
    featureType: "highway",
    elementType: "geometry.stroke",
    stylers: { color: "#d5cab8", weight: 1 },
  },
  {
    featureType: "arterial",
    elementType: "geometry.fill",
    stylers: { color: "#ffffff" },
  },
  {
    featureType: "arterial",
    elementType: "geometry.stroke",
    stylers: { color: "#e2dbd0", weight: 1 },
  },
  {
    featureType: "local",
    elementType: "geometry",
    stylers: { color: "#faf8f3" },
  },
  {
    featureType: "railway",
    elementType: "geometry",
    stylers: { visibility: "off" },
  },
  {
    featureType: "subway",
    elementType: "geometry",
    stylers: { color: "#c9d4de", weight: 1 },
  },
  {
    featureType: "subway",
    elementType: "labels.icon",
    stylers: { visibility: "on" },
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: { color: "#687480" },
  },
  {
    featureType: "road",
    elementType: "labels.text.stroke",
    stylers: { color: "#f8f6f0", weight: 3 },
  },
  {
    featureType: "districtlabel",
    elementType: "labels.text.fill",
    stylers: { color: "#4e5b68" },
  },
  {
    featureType: "districtlabel",
    elementType: "labels.text.stroke",
    stylers: { color: "#f8f6f0", weight: 3 },
  },
  {
    featureType: "poilabel",
    elementType: "labels.icon",
    stylers: { visibility: "off" },
  },
  {
    featureType: "poilabel",
    elementType: "labels.text.fill",
    stylers: { color: "#76828e" },
  },
  {
    featureType: "poilabel",
    elementType: "labels.text.stroke",
    stylers: { color: "#f8f6f0", weight: 2 },
  },
  {
    featureType: "scenicspotslabel",
    elementType: "labels.text.fill",
    stylers: { color: "#2d6460" },
  },
  {
    featureType: "scenicspotslabel",
    elementType: "labels.icon",
    stylers: { visibility: "on" },
  },
  {
    featureType: "shoppinglabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "estatelabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "companylabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "carservicelabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
];

/** 深色低饱和“静夜手账风”百度矢量底图样式 */
export const BAIDU_JOURNAL_DARK_STYLE_JSON: BaiduStyleRule[] = [
  {
    featureType: "land",
    elementType: "geometry",
    stylers: { color: "#171f28" },
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: { color: "#102436" },
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: { color: "#688ca1" },
  },
  {
    featureType: "water",
    elementType: "labels.text.stroke",
    stylers: { color: "#0d1b28", weight: 2 },
  },
  {
    featureType: "green",
    elementType: "geometry",
    stylers: { color: "#1b2b25" },
  },
  {
    featureType: "building",
    elementType: "geometry",
    stylers: { color: "#1e2733" },
  },
  {
    featureType: "highway",
    elementType: "geometry.fill",
    stylers: { color: "#293645" },
  },
  {
    featureType: "highway",
    elementType: "geometry.stroke",
    stylers: { color: "#1d2632", weight: 1 },
  },
  {
    featureType: "arterial",
    elementType: "geometry.fill",
    stylers: { color: "#232f3d" },
  },
  {
    featureType: "local",
    elementType: "geometry",
    stylers: { color: "#1c2530" },
  },
  {
    featureType: "railway",
    elementType: "geometry",
    stylers: { visibility: "off" },
  },
  {
    featureType: "subway",
    elementType: "geometry",
    stylers: { color: "#2a4158", weight: 1 },
  },
  {
    featureType: "road",
    elementType: "labels.text.fill",
    stylers: { color: "#8c9bab" },
  },
  {
    featureType: "road",
    elementType: "labels.text.stroke",
    stylers: { color: "#141b23", weight: 3 },
  },
  {
    featureType: "districtlabel",
    elementType: "labels.text.fill",
    stylers: { color: "#a5b5c4" },
  },
  {
    featureType: "districtlabel",
    elementType: "labels.text.stroke",
    stylers: { color: "#141b23", weight: 3 },
  },
  {
    featureType: "poilabel",
    elementType: "labels.icon",
    stylers: { visibility: "off" },
  },
  {
    featureType: "poilabel",
    elementType: "labels.text.fill",
    stylers: { color: "#7f8f9e" },
  },
  {
    featureType: "poilabel",
    elementType: "labels.text.stroke",
    stylers: { color: "#141b23", weight: 2 },
  },
  {
    featureType: "shoppinglabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "estatelabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
  {
    featureType: "companylabel",
    elementType: "labels",
    stylers: { visibility: "off" },
  },
];

export const ROUTE_MODE_COLORS: Record<TransitMode, string> = {
  walk: "#0D9488",
  metro: "#2E7BFF",
  drive: "#00B578",
  ride: "#F97316",
};

export const ROUTE_MODE_CASING_COLORS: Record<TransitMode, string> = {
  walk: "#0F766E",
  metro: "#1A56C4",
  drive: "#007A52",
  ride: "#C2410C",
};

export const ROUTE_MODE_HIGHLIGHT_COLORS: Record<TransitMode, string> = {
  walk: "#5EEAD4",
  metro: "#93C5FD",
  drive: "#86EFAC",
  ride: "#FDBA74",
};

export const ROUTE_MODE_PULSE_COLORS: Record<TransitMode, string> = {
  walk: "#CCFBF1",
  metro: "#DBEAFE",
  drive: "#D1FAE5",
  ride: "#FFEDD5",
};

export const ROUTE_MODE_SHORT_LABELS: Record<TransitMode, string> = {
  walk: "步行",
  metro: "公交",
  drive: "驾车",
  ride: "骑行",
};

export const BAIDU_MODE_LABELS: Record<TransitMode, string> = {
  walk: "步行",
  metro: "地铁公交",
  drive: "驾车打车",
  ride: "骑行",
};
