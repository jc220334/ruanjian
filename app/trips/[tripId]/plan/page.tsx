import { MemberWorkspace } from "@/components/member-workspace";
import { TravelApp } from "@/components/travel-app";
export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return process.env.TRIP_DATA_MODE === "db" ? (
    <MemberWorkspace view="plan" tripId={tripId} />
  ) : (
    <TravelApp view="plan" tripId={tripId} />
  );
}
