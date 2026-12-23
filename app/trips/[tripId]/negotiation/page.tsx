import { Negotiation } from "@/components/negotiation";
export default async function Page({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  return <Negotiation tripId={(await params).tripId} />;
}
