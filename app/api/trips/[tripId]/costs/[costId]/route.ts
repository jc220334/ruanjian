import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  deleteCostItem,
  updateCostInputSchema,
  updateCostItem,
} from "@/lib/services/cost-ledger-service";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; costId: string }> },
) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = updateCostInputSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "费用参数不合法");
  }

  try {
    const { tripId, costId } = await context.params;
    return apiSuccess(
      await updateCostItem(request, tripId, costId, parsed.data),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string; costId: string }> },
) {
  try {
    const { tripId, costId } = await context.params;
    return apiSuccess(await deleteCostItem(request, tripId, costId));
  } catch (error) {
    return handleRouteError(error);
  }
}

export const PUT = PATCH;
