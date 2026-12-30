import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import {
  bindIdentityToUser,
  resolveAuthenticatedUser,
  unbindIdentityFromUser,
  verifyOtpCodeOrThrow,
} from "@/lib/auth/account-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

const bindSchema = z.object({
  channel: z.enum(["sms", "email"]),
  target: z.string().trim().min(3).max(120),
  code: z.string().trim().regex(/^\d{4,8}$/, "请输入正确的数字验证码"),
});

const unbindSchema = z.object({
  provider: z.enum(["phone", "email", "wechat_open", "wechat_mini", "github"]),
});

export async function POST(request: Request) {
  const user = await resolveAuthenticatedUser(request);
  if (!user) {
    return apiError(401, "SESSION_INVALID", "请先登录后再绑定其他登录方式");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = bindSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "绑定参数不合法");
  }

  try {
    const verified = await verifyOtpCodeOrThrow({
      channel: parsed.data.channel,
      target: parsed.data.target,
      code: parsed.data.code,
      purpose: "bind",
    });
    const provider = parsed.data.channel === "sms" ? "phone" : "email";
    const updated = await bindIdentityToUser({
      userId: user.id,
      provider,
      providerAccountId: verified.targetHash,
      verifiedAt: new Date(),
    });
    return apiSuccess({ user: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  const user = await resolveAuthenticatedUser(request);
  if (!user) {
    return apiError(401, "SESSION_INVALID", "请先登录");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }
  const parsed = unbindSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, "INVALID_REQUEST", "解绑参数不合法");
  }

  try {
    const updated = await unbindIdentityFromUser({
      userId: user.id,
      provider: parsed.data.provider,
    });
    return apiSuccess({ user: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
