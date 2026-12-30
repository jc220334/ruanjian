import { z } from "zod";

import { apiError, apiSuccess, appendSetCookies } from "@/lib/api-response";
import { loginWithPassword } from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  contact: z.string().trim().min(3).max(120),
  password: z.string().min(1).max(128),
  bindTripId: z.string().trim().min(1).optional(),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "登录参数不合法");
  }

  try {
    const result = await loginWithPassword({
      ...parsed.data,
      request,
    });
    return appendSetCookies(
      apiSuccess({
        user: result.user,
        upgradedGuest: result.upgradedGuest,
      }),
      [result.cookieHeader],
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
