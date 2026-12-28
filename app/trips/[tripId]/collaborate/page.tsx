import { WorkspaceEntry } from "@/components/workspace/WorkspaceEntry";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";

export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const useDb = process.env.TRIP_DATA_MODE === "db" && tripId !== DEMO_TRIP_ID;
  return <WorkspaceEntry useDb={useDb} view="collaborate" tripId={tripId} />;
}
