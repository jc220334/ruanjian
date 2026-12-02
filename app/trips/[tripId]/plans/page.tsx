import { TravelApp } from "@/components/travel-app";
export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return <TravelApp view="plans" tripId={tripId} />;
}
