import { MapPlaces } from "@/components/map-places";
export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return <MapPlaces tripId={tripId} />;
}
