import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { listTripRecipes } from "@/lib/services/account-recipe-service";

export async function GET() {
  try {
    return apiSuccess({ recipes: await listTripRecipes() });
  } catch (error) {
    return handleRouteError(error);
  }
}
