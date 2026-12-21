import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { publishDatabasePlan } from "@/lib/db-services/plan-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { selectPlan } from "@/lib/mock-services/plan-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { handleRouteError } from "@/lib/route-error";

const selectPlanSchema = z.object({
  selectedByMemberId: z.string().trim().min(1),
  userConfirmed: z.boolean(),
  baseVersion: z.number().int().nonnegative().optional(),
  finalizationId: z.string().uuid().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; planId: string }> },
) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = selectPlanSchema.safeParse(body);

  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "方案选择参数不合法");
  }

  if (!parsed.data.userConfirmed) {
    return apiError(
      400,
      "USER_CONFIRMATION_REQUIRED",
      "必须由用户明确确认后才能发布方案",
      "userConfirmed",
    );
  }

  try {
    const { tripId, planId } = await context.params;
    if (isDatabaseMode() && tripId !== DEMO_TRIP_ID) {
      if (parsed.data.baseVersion == null) {
        return apiError(
          400,
          "INVALID_REQUEST",
          "数据库模式发布方案时必须提供baseVersion",
          "baseVersion",
        );
      }

      return apiSuccess(
        await publishDatabasePlan({
          request,
          tripId,
          planId,
          selectedByMemberId: parsed.data.selectedByMemberId,
          baseVersion: parsed.data.baseVersion,
          finalizationId: parsed.data.finalizationId,
        }),
      );
    }

    return apiSuccess(
      selectPlan(request, tripId, planId, parsed.data.selectedByMemberId),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
