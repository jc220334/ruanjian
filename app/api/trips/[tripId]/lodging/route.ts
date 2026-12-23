import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import {
  isDatabaseMode,
  updateDatabaseLodging,
} from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

const LodgingInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  address: z.string().trim().min(2).max(300),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export async function PUT(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(
      400,
      "INVALID_REQUEST",
      "演示模式不支持设置共同住宿地点",
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = LodgingInputSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "住宿地点参数不合法",
      parsed.error.issues[0]?.path.join("."),
    );
  }
  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await updateDatabaseLodging({
        request,
        tripId,
        ...parsed.data,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
