export type PlaceIdentity = {
  id?: string;
  name: string;
  latitude: number;
  longitude: number;
};

export function placeIdentityKey(place: PlaceIdentity): string {
  return place.id
    ? `id:${place.id}`
    : `geo:${place.name.trim().toLowerCase()}:${place.latitude.toFixed(5)}:${place.longitude.toFixed(5)}`;
}

export function dedupePlaces<T extends PlaceIdentity>(
  candidates: T[],
  excluded: PlaceIdentity[] = [],
): T[] {
  const seen = new Set(excluded.map(placeIdentityKey));
  return candidates.filter((place) => {
    const key = placeIdentityKey(place);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
