import { z } from "zod";

import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { registerWithPassword } from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  contact: z.string().trim().min(3).max(120),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(40),
  bindTripId: z.string().trim().min(1).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "注册参数不合法",
    );
  }

  try {
    const result = await registerWithPassword({
      ...parsed.data,
      request,
    });
    return appendSetCookies(
      apiSuccess(
        {
          user: result.user,
          upgradedGuest: result.upgradedGuest,
        },
        201,
      ),
      [result.cookieHeader],
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
