import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import {
  confirmDatabaseConflict,
  isDatabaseMode,
} from "@/lib/db-services/trip-service";
import { confirmConflict } from "@/lib/mock-services/conflict-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { handleRouteError } from "@/lib/route-error";

const confirmConflictSchema = z.object({
  memberId: z.string().trim().min(1),
  decision: z.enum(["accept", "decline"]),
  comment: z.string().trim().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ tripId: string; conflictId: string }> },
) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = confirmConflictSchema.safeParse(body);

  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "冲突确认参数不合法");
  }

  try {
    const { tripId, conflictId } = await context.params;
    return apiSuccess({
      conflict: isDatabaseMode() && tripId !== DEMO_TRIP_ID
        ? await confirmDatabaseConflict({
            request,
            tripId,
            conflictId,
            ...parsed.data,
          })
        : confirmConflict(
            request,
            tripId,
            conflictId,
            parsed.data.memberId,
            parsed.data.decision,
          ),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
