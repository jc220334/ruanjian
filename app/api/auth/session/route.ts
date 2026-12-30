import { apiSuccess, appendSetCookies } from "@/lib/api-response";
import {
  revokeAccountSession,
  serializeClearedAccountSessionCookie,
} from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  try {
    await revokeAccountSession(request);
    return appendSetCookies(apiSuccess({ signedOut: true }), [
      serializeClearedAccountSessionCookie(),
    ]);
  } catch (error) {
    return handleRouteError(error);
  }
}
