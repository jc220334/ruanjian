import { apiError, apiSuccess } from "@/lib/api-response";
import {
  getNegotiation,
  savePrivateProfile,
} from "@/lib/db-services/negotiation-service";
import { profileSchema } from "@/lib/negotiation";
import { handleRouteError } from "@/lib/route-error";
import { isDatabaseMode } from "@/lib/db-services/trip-service";

type Context = { params: Promise<{ tripId: string }> };
export async function GET(request: Request, context: Context) {
  if (!isDatabaseMode())
    return apiError(409, "INVALID_REQUEST", "私密协商需要启用数据库成员模式");
  try {
    return apiSuccess(
      await getNegotiation(request, (await context.params).tripId),
    );
  } catch (e) {
    return handleRouteError(e);
  }
}
export async function PUT(request: Request, context: Context) {
  if (!isDatabaseMode())
    return apiError(409, "INVALID_REQUEST", "私密协商需要启用数据库成员模式");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_REQUEST", "请求格式错误");
  }
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success)
    return apiError(400, "INVALID_REQUEST", "私密需求格式不正确");
  try {
    return apiSuccess(
      await savePrivateProfile(
        request,
        (await context.params).tripId,
        parsed.data,
      ),
    );
  } catch (e) {
    return handleRouteError(e);
  }
}
