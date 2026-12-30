import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import {
  isDatabaseMode,
  updateDatabaseSignal,
} from "@/lib/db-services/trip-service";
import { updateSignal } from "@/lib/mock-services/signal-service";
import { DEMO_TRIP_ID } from "@/lib/mock-data/five-person-trip";
import { handleRouteError } from "@/lib/route-error";

const updateSignalSchema = z.object({
  action: z.enum(["confirm", "edit", "reject"]),
  content: z.string().trim().optional(),
  hardness: z.enum(["hard", "soft", "unknown"]).optional(),
  reason: z.string().trim().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tripId: string; signalId: string }> },
) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = updateSignalSchema.safeParse(body);

  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "信号操作不合法");
  }

  try {
    const { tripId, signalId } = await context.params;
    return apiSuccess({
      signal: isDatabaseMode() && tripId !== DEMO_TRIP_ID
        ? await updateDatabaseSignal({
            request,
            tripId,
            signalId,
            ...parsed.data,
          })
        : updateSignal(request, tripId, signalId, parsed.data),
    });
  } catch (error) {
    return handleRouteError(error);
  }
}

export const PUT = PATCH;
