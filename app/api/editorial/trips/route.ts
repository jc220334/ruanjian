import { apiSuccess } from "@/lib/api-response";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { CURATED_TRIP_PLANS } from "@/lib/editorial-trips";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const theme = url.searchParams.get("theme")?.trim().toLowerCase() || "all";
  const days = url.searchParams.get("days")?.trim() || "all";
  const budget = url.searchParams.get("budget")?.trim().toLowerCase() || "all";
  const origin = url.searchParams.get("origin")?.trim() || "all";
  const q = url.searchParams.get("q")?.trim().toLowerCase() || "";

  const trips = CURATED_TRIP_PLANS.filter((item) => {
    if (theme !== "all" && !(item.themes ?? []).includes(theme as never)) {
      return false;
    }
    if (days === "2" && item.days.length !== 2) {
      return false;
    }
    if (days === "3" && item.days.length < 3) {
      return false;
    }
    const estBudget = item.estimatedBudgetYuan ?? 800;
    if (budget === "low" && estBudget > 800) return false;
    if (budget === "mid" && (estBudget <= 800 || estBudget > 1500)) {
      return false;
    }
    if (budget === "high" && estBudget <= 1500) return false;

    if (
      origin !== "all" &&
      !(item.recommendedOrigins ?? []).some((o) => o.city === origin)
    ) {
      return false;
    }

    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.destination.name.toLowerCase().includes(q) ||
      (item.region ?? "").toLowerCase().includes(q) ||
      (item.subtitle ?? "").toLowerCase().includes(q) ||
      item.days.some((d) =>
        d.items.some(
          (spot) =>
            spot.name.toLowerCase().includes(q) ||
            spot.tags.some((t) => t.toLowerCase().includes(q)),
        ),
      )
    );
  });

  return apiSuccess({
    trips,
    total: trips.length,
    demoTripId: DEMO_TRIP_ID,
    databaseMode: isDatabaseMode(),
  });
}
