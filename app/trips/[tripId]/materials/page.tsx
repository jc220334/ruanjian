import { MaterialImport } from "@/components/material-import";
export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return (
    <MaterialImport
      tripId={tripId}
      formal={process.env.TRIP_DATA_MODE === "db"}
    />
  );
}
