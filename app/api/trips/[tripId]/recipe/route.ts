import { z } from "zod";

import { apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import { archiveTripAsRecipe } from "@/lib/services/account-recipe-service";

const archiveSchema = z.object({
  title: z.string().trim().max(80).optional(),
  pitfallNotes: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  let body: unknown = {};
  try {
    const raw = await request.text();
    body = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    body = {};
  }
  const parsed = archiveSchema.safeParse(body);
  try {
    const { tripId } = await context.params;
    return apiSuccess(
      {
        recipe: await archiveTripAsRecipe({
          request,
          tripId,
          title: parsed.success ? parsed.data.title : undefined,
          pitfallNotes: parsed.success ? parsed.data.pitfallNotes : undefined,
        }),
      },
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
