import { apiError, apiSuccess } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  clearClaimedAccountMemory,
  getClaimedAccountView,
  updateClaimedAccountPreferences,
} from "@/lib/services/account-recipe-service";

export async function GET(request: Request) {
  try {
    return apiSuccess({ account: await getClaimedAccountView(request) });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  try {
    return apiSuccess({
      account: await updateClaimedAccountPreferences(request, body),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    return apiSuccess({
      account: await clearClaimedAccountMemory(request),
      memoryCleared: true,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
