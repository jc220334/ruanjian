import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { setMemberPersonalPin } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

const pinSchema = z.object({
  pin: z.string().trim().min(1).max(16),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  if (!isDatabaseMode()) {
    return apiError(400, "INVALID_REQUEST", "演示模式不支持设置个人口令");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = pinSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "请输入 4 位数字个人口令", "pin");
  }

  try {
    const { tripId } = await context.params;
    return apiSuccess(
      await setMemberPersonalPin({
        request,
        tripId,
        pin: parsed.data.pin,
      }),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
