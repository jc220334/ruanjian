import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  createCostInputSchema,
  createCostItem,
  getCostLedger,
} from "@/lib/services/cost-ledger-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(await getCostLedger(request, tripId));
  } catch (error) {
    return handleRouteError(error);
  }
}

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

  const parsed = createCostInputSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(
      400,
      "INVALID_REQUEST",
      issue?.message ?? "费用参数不合法",
      issue?.path.join("."),
    );
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await createCostItem(request, tripId, parsed.data),
      201,
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
