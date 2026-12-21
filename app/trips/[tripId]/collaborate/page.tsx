import { MemberWorkspace } from "@/components/member-workspace";
import { TravelApp } from "@/components/travel-app";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";

export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const useDb = process.env.TRIP_DATA_MODE === "db" && tripId !== DEMO_TRIP_ID;
  return useDb ? (
    <MemberWorkspace view="collaborate" tripId={tripId} />
  ) : (
    <TravelApp view="collaborate" tripId={tripId} />
  );
}
