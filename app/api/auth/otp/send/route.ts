import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { sendVerificationCode } from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const sendSchema = z.object({
  channel: z.enum(["sms", "email"]),
  target: z.string().trim().min(3).max(120),
  purpose: z.enum(["login", "bind", "reset"]).default("login"),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = sendSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "验证码发送参数不合法");
  }

  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const res = await sendVerificationCode({
      ...parsed.data,
      ip,
    });
    return apiSuccess(res);
  } catch (error) {
    return handleRouteError(error);
  }
}
