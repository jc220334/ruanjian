import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  createTripTask,
  listTripTasks,
} from "@/lib/services/task-board-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  try {
    const { tripId } = await context.params;
    return apiSuccess(await listTripTasks(request, tripId));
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

  try {
    const { tripId } = await context.params;
    return apiSuccess(await createTripTask(request, tripId, body), 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
