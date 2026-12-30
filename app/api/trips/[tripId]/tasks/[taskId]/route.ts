import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  deleteTripTask,
  updateTripTask,
} from "@/lib/services/task-board-service";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; taskId: string }> },
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  try {
    const { tripId, taskId } = await context.params;
    return apiSuccess(await updateTripTask(request, tripId, taskId, body));
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string; taskId: string }> },
) {
  try {
    const { tripId, taskId } = await context.params;
    return apiSuccess(await deleteTripTask(request, tripId, taskId));
  } catch (error) {
    return handleRouteError(error);
  }
}

export const PUT = PATCH;
