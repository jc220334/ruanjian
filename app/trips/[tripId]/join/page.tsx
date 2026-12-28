import { WorkspaceEntry } from "@/components/workspace/WorkspaceEntry";
export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return (
    <WorkspaceEntry
      useDb={process.env.TRIP_DATA_MODE === "db"}
      view="join"
      tripId={tripId}
    />
  );
}
