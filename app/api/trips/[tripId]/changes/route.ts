import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  createChange,
  createChangeSchema,
  listChanges,
} from "@/lib/services/change-service";
import { authorizeAndConsumeAiAccess } from "@/lib/security/ai-access";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess({
      changes: await listChanges(request, tripId),
    });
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

  const parsed = createChangeSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "变更事件参数不合法");
  }

  try {
    const { tripId } = await context.params;
    await authorizeAndConsumeAiAccess({ request, tripId });
    return apiSuccess(await createChange(request, tripId, parsed.data), 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
