import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { listTripsForRequest } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";
import { exchangeWechatMiniProgramCode } from "@/lib/wechat/auth";
import {
  isWechatMiniProgramConfigured,
  readWechatMiniProgramConfig,
} from "@/lib/wechat/config";

export const dynamic = "force-dynamic";

const wechatSessionSchema = z.object({
  code: z.string().trim().min(1).max(128),
});

export async function GET() {
  const config = readWechatMiniProgramConfig();
  return apiSuccess({
    configured: isWechatMiniProgramConfigured(),
    mode:
      config.mode === "mock" || !isWechatMiniProgramConfigured()
        ? "mock"
        : "live",
    appIdConfigured: Boolean(config.appId),
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求体必须是合法JSON");
  }

  const parsed = wechatSessionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "缺少有效的微信登录 code",
      "code",
    );
  }

  try {
    const authResult = await exchangeWechatMiniProgramCode(parsed.data.code);
    const trips = isDatabaseMode() ? await listTripsForRequest(request) : [];
    return apiSuccess({
      ...authResult,
      trips,
    });
  } catch (error) {
    if (error instanceof Error && /微信登录/.test(error.message)) {
      return apiError(502, "WECHAT_AUTH_FAILED", error.message);
    }
    return handleRouteError(error);
  }
}
