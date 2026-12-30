export type OtaDataConfidence = "live" | "estimated" | "mock";

export type OtaDeepLinks = {
  ctrip?: string;
  fliggy?: string;
  meituan?: string;
  railway12306?: string;
  amap?: string;
  baidu?: string;
};

export type OtaHotelOffer = {
  id: string;
  name: string;
  address: string | null;
  rating: string | null;
  nightlyCents: number;
  priceEstimated: boolean;
  availableRooms: number | null;
  cancelPolicy: string;
  provider: string;
  confidence: OtaDataConfidence;
  deepLinks: OtaDeepLinks;
};

export type OtaHotelSearchResult = {
  source: "ota_live" | "poi_estimate_with_links";
  provider: string;
  hotels: OtaHotelOffer[];
  disclaimer: string;
};

export type OtaTransportQuote = {
  offerId: string;
  mode: "rail" | "flight" | "drive";
  carrier: string;
  serviceNumber: string;
  originName: string;
  destinationName: string;
  departAt: string;
  arriveAt: string;
  durationMinutes: number;
  priceCents: number;
  availability: "available" | "few" | "sold_out" | "unknown";
  provider: string;
  confidence: OtaDataConfidence;
  deepLinks: OtaDeepLinks;
};

export type OtaTransportSearchResult = {
  source: "ota_live" | "route_estimate_with_links";
  provider: string;
  offers: OtaTransportQuote[];
  disclaimer: string;
};

export type OtaRideQuoteItem = {
  quoteId: string;
  vehicleType: string;
  maxPassengers: number;
  estimatedPriceCents: number;
  estimatedDurationMinutes: number;
  provider: string;
  confidence: OtaDataConfidence;
  deepLinks: OtaDeepLinks;
};

export type OtaRideSearchResult = {
  source: "ota_live" | "baidu_estimate_with_links";
  provider: string;
  quotes: OtaRideQuoteItem[];
  disclaimer: string;
};
