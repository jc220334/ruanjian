import { MaterialApplyInputSchema } from "@/ai";
import { apiError, apiSuccess } from "@/lib/api-response";
import { applyDatabaseMaterialDecisions } from "@/lib/db-services/material-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { applyMockMaterialDecisions } from "@/lib/mock-services/material-service";
import { handleRouteError } from "@/lib/route-error";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = MaterialApplyInputSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "材料确认写回参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      isDatabaseMode()
        ? await applyDatabaseMaterialDecisions({
            request,
            tripId,
            input: parsed.data,
          })
        : applyMockMaterialDecisions({
            request,
            tripId,
            input: parsed.data,
          }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
