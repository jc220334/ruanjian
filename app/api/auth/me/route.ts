import { apiSuccess } from "@/lib/api-response";
import { resolveAuthenticatedUser } from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    return apiSuccess({ user });
  } catch (error) {
    return handleRouteError(error);
  }
}
