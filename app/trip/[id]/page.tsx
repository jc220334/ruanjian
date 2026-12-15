import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TripWorkbench } from "@/components/canvas/TripWorkbench";
import { WorkbenchHydrationSkeleton } from "@/components/ui/ItinerarySkeleton";
import { resolveEditorialTripServer } from "@/lib/editorial-trip-resolver";

export const dynamic = "force-dynamic";

export default async function TripWorkbenchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const trip = await resolveEditorialTripServer(id);

  if (!trip) {
    notFound();
  }

  return (
    <Suspense fallback={<WorkbenchHydrationSkeleton />}>
      <TripWorkbench initialTrip={trip} />
    </Suspense>
  );
}
