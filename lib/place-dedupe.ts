export type PlaceIdentity = {
  id?: string;
  name: string;
  latitude: number;
  longitude: number;
};

function normalizePlaceName(name: string): string {
  return name
    .trim()
    .toLocaleLowerCase("zh-CN")
    .replace(/[\s·•（）()\-—_]/g, "");
}

export function placeIdentityKey(place: PlaceIdentity): string {
  return place.id
    ? `id:${place.id}`
    : `geo:${place.name.trim().toLowerCase()}:${place.latitude.toFixed(5)}:${place.longitude.toFixed(5)}`;
}

function distanceMeters(a: PlaceIdentity, b: PlaceIdentity): number {
  const radius = 6_371_000;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return (
    radius *
    2 *
    Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
  );
}

function isSamePlace(a: PlaceIdentity, b: PlaceIdentity): boolean {
  if (a.id && b.id && a.id === b.id) return true;

  const nameA = normalizePlaceName(a.name);
  const nameB = normalizePlaceName(b.name);
  const distance = distanceMeters(a, b);
  if (nameA === nameB && distance <= 250) return true;

  const relatedName =
    nameA.length >= 3 &&
    nameB.length >= 3 &&
    (nameA.includes(nameB) || nameB.includes(nameA));
  return relatedName && distance <= 1_000;
}

export function dedupePlaces<T extends PlaceIdentity>(
  candidates: T[],
  excluded: PlaceIdentity[] = [],
): T[] {
  const seen: PlaceIdentity[] = [...excluded];
  return candidates.filter((place) => {
    if (seen.some((existing) => isSamePlace(existing, place))) {
      return false;
    }
    seen.push(place);
    return true;
  });
}
