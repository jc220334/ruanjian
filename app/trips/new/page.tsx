import { WorkspaceEntry } from "@/components/workspace/WorkspaceEntry";
export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <WorkspaceEntry
      useDb={process.env.TRIP_DATA_MODE === "db"}
      view="new"
    />
  );
}
