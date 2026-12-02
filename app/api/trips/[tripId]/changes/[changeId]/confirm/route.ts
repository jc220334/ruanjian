import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  confirmChange,
  confirmChangeSchema,
} from "@/lib/services/change-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; changeId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = confirmChangeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "变更确认参数不合法");
  }

  try {
    const { tripId, changeId } = await context.params;
    return apiSuccess(
      await confirmChange(request, tripId, changeId, parsed.data),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
