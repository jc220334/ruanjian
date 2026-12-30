import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import {
  buildMiniProgramSessionPayload,
  buildSessionSetCookies,
} from "@/lib/auth/session";
import { handleRouteError } from "@/lib/route-error";
import { createCollaborativeTripFromCanvas } from "@/lib/services/canvas-collab-service";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  try {
    const created = await createCollaborativeTripFromCanvas(body);
    const response = apiSuccess(
      {
        tripId: created.tripId,
        isDemo: created.isDemo,
        shareToken: created.shareToken,
        invitePath: created.invitePath,
        collaborateUrl: created.collaborateUrl,
        workbenchUrl: created.workbenchUrl,
        planUrl: created.planUrl,
        ...(created.recoveryCode ? { recoveryCode: created.recoveryCode } : {}),
        ...(!created.isDemo
          ? buildMiniProgramSessionPayload(
              request,
              created.sessionToken,
              created.sessionExpiresAt,
            )
          : {}),
      },
      201,
    );

    if (
      !created.isDemo &&
      created.sessionToken &&
      created.sessionExpiresAt
    ) {
      return appendSetCookies(
        response,
        buildSessionSetCookies(
          request,
          created.tripId,
          created.sessionToken,
          created.sessionExpiresAt,
        ),
      );
    }
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
