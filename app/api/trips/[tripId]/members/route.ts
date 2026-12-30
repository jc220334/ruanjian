import { z } from "zod";

import {
  apiError,
  apiSuccess,
  appendSetCookies,
} from "@/lib/api-response";
import {
  buildMiniProgramSessionPayload,
  buildSessionSetCookies,
  readSessionToken,
} from "@/lib/auth/session";
import {
  createMemberSession,
  findExistingTripSession,
} from "@/lib/db-services/member-service";
import { handleRouteError } from "@/lib/route-error";
import { participationModes } from "@/types/trip";

const joinTripSchema = z.object({
  shareToken: z.string().trim().min(1),
  name: z.string().trim().min(1).max(20),
  age: z.number().int().min(6).max(100).optional(),
  maxBudgetCents: z.number().int().nonnegative().optional(),
  participationMode: z.enum(participationModes).optional(),
});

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

  const parsed = joinTripSchema.safeParse(body);

  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "加入旅行参数不合法");
  }

  try {
    const { tripId } = await context.params;
    const existing = await findExistingTripSession(request, tripId);

    if (existing) {
      return apiSuccess({
        member: existing,
        nextPage: `/trips/${tripId}/collaborate`,
        ...buildMiniProgramSessionPayload(
          request,
          readSessionToken(request, tripId),
        ),
      });
    }

    const joined = await createMemberSession({
      tripId,
      shareToken: parsed.data.shareToken,
      name: parsed.data.name,
      age: parsed.data.age,
      maxBudgetCents: parsed.data.maxBudgetCents,
      participationMode: parsed.data.participationMode,
    });
    const response = apiSuccess(
      {
        member: joined.member,
        recoveryCode: joined.recoveryCode,
        nextPage: `/trips/${tripId}/collaborate`,
        ...buildMiniProgramSessionPayload(
          request,
          joined.token,
          joined.expiresAt,
        ),
      },
      201,
    );

    return appendSetCookies(
      response,
      buildSessionSetCookies(request, tripId, joined.token, joined.expiresAt),
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
