import { TransportEvidence } from "@/components/transport-evidence";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  return <TransportEvidence tripId={tripId} />;
}
