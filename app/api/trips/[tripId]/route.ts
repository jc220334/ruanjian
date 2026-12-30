import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { buildClearedSessionSetCookies } from "@/lib/auth/session";
import {
  deleteTripForOrganizer,
  isDatabaseMode,
  updateDatabaseTripDates,
} from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";
import { z } from "zod";

const updateTripDatesSchema = z.object({
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持修改旅行日期",
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = updateTripDatesSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "日期格式不正确",
    );
  }
  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await updateDatabaseTripDates({
        request,
        tripId,
        startAt: parsed.data.startAt,
        endAt: parsed.data.endAt,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持移除多人计划",
    );
  }

  try {
    const { tripId } = await context.params;
    const result = await deleteTripForOrganizer({ request, tripId });
    return appendSetCookies(
      apiSuccess({ ...result, removed: true, mode: "deleted" as const }),
      buildClearedSessionSetCookies(request, tripId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}

export const PUT = PATCH;
