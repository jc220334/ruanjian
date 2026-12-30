import { z } from "zod";

import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { handleRouteError } from "@/lib/route-error";
import {
  claimGuestAccount,
  StandingPreferencesSchema,
} from "@/lib/services/account-recipe-service";

const claimSchema = z.object({
  tripId: z.string().trim().min(1),
  contact: z.string().trim().min(3).max(120),
  displayName: z.string().trim().max(40).optional(),
  standingPreferences: StandingPreferencesSchema.partial().optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = claimSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "轻量账号认领参数不合法");
  }

  try {
    const result = await claimGuestAccount({
      request,
      tripId: parsed.data.tripId,
      contact: parsed.data.contact,
      displayName: parsed.data.displayName,
      standingPreferences: parsed.data.standingPreferences,
    });
    const response = apiSuccess({ account: result.account }, 201);
    return appendSetCookies(response, [result.cookieHeader]);
  } catch (error) {
    return handleRouteError(error);
  }
}
