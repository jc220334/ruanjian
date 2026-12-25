import { searchBaiduPlaces } from "@/lib/providers";
import type { ItineraryItem } from "@/types/editorial-trip";

export async function groundItineraryItemWithBaidu(params: {
  item: ItineraryItem;
  city: string;
  searchQuery?: string;
  excludeNames?: string[];
  fetchFn?: typeof fetch;
}): Promise<ItineraryItem> {
  const query = (params.searchQuery || params.item.name).trim();
  const region = params.city.trim();
  if (!query || !region) return params.item;
  if (!params.fetchFn && !process.env.MAP_API_KEY?.trim()) {
    return params.item;
  }

  try {
    const result = await Promise.race([
      searchBaiduPlaces(
        {
          query,
          region,
          page: 0,
          pageSize: 5,
        },
        params.fetchFn ? { fetchFn: params.fetchFn } : {},
      ),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("POI_GROUNDING_TIMEOUT")), 4500),
      ),
    ]);

    const excluded = (params.excludeNames ?? []).map((n) =>
      n.trim().toLowerCase(),
    );
    const picked =
      result.places.find((place) => {
        const nameLower = place.name.trim().toLowerCase();
        return !excluded.some(
          (ex) => ex && (nameLower.includes(ex) || ex.includes(nameLower)),
        );
      }) ?? result.places[0];

    if (!picked) return params.item;

    const ticketYuan =
      picked.ticketPriceCents != null
        ? Math.round(picked.ticketPriceCents / 100)
        : undefined;

    return {
      ...params.item,
      name: picked.name || params.item.name,
      coordinates: [picked.longitude, picked.latitude],
      coordSystem: "bd09",
      address: picked.address ?? params.item.address,
      openHours: picked.openingHours ?? params.item.openHours,
      estimatedCostYuan:
        params.item.estimatedCostYuan && params.item.estimatedCostYuan > 0
          ? params.item.estimatedCostYuan
          : (ticketYuan ?? params.item.estimatedCostYuan),
    };
  } catch {
    return params.item;
  }
}
