import { MemberWorkspace } from "@/components/member-workspace";
import { TravelApp } from "@/components/travel-app";
export const dynamic = "force-dynamic";
export default function Page() {
  return process.env.TRIP_DATA_MODE === "db" ? (
    <MemberWorkspace view="new" />
  ) : (
    <TravelApp view="new" />
  );
}
