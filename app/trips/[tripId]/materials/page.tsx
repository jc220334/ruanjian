import { MaterialImport } from "@/components/material-import";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";

export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return (
    <MaterialImport
      tripId={tripId}
      formal={process.env.TRIP_DATA_MODE === "db" && tripId !== DEMO_TRIP_ID}
    />
  );
}
