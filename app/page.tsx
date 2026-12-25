import { InspirationHome } from "@/components/home/InspirationHome";

export const dynamic = "force-dynamic";

export default function Home() {
  const databaseMode = process.env.TRIP_DATA_MODE === "db";
  return <InspirationHome databaseMode={databaseMode} />;
}
