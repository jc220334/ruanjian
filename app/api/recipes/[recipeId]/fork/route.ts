import { z } from "zod";

import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { buildSessionSetCookies } from "@/lib/auth/session";
import { handleRouteError } from "@/lib/route-error";
import { forkTripRecipe } from "@/lib/services/account-recipe-service";

const forkSchema = z.object({
  origin: z.string().trim().min(1).max(40),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  expectedMemberCount: z.number().int().min(1).max(20).default(2),
  organizerName: z.string().trim().min(1).max(20),
  organizerMaxBudgetCents: z.number().int().nonnegative().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ recipeId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = forkSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "复制行程配方参数不合法");
  }

  try {
    const { recipeId } = await context.params;
    const result = await forkTripRecipe({
      recipeId,
      ...parsed.data,
    });
    const response = apiSuccess(
      {
        recipe: result.recipe,
        tripId: result.trip.tripId,
        shareToken: result.trip.shareToken,
        nextPage: `/trips/${result.trip.tripId}/collaborate`,
      },
      201,
    );
    return appendSetCookies(
      response,
      buildSessionSetCookies(
        request,
        result.trip.tripId,
        result.trip.sessionToken,
        result.trip.sessionExpiresAt,
      ),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
