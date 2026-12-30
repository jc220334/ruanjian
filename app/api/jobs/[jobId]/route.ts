import { apiError, apiSuccess } from "@/lib/api-response";
import { resolveAuthenticatedUser } from "@/lib/auth/account-service";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { getJobStatus } from "@/lib/infra/queue";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  try {
    const { jobId } = await context.params;
    const job = await getJobStatus(jobId);
    if (!job) {
      return apiError(404, "INVALID_REQUEST", "任务不存在或已过期");
    }

    if (job.tripId) {
      await getActiveMemberContext(request, job.tripId);
    } else {
      const user = await resolveAuthenticatedUser(request);
      if (!user) {
        return apiError(401, "SESSION_INVALID", "请先登录后查看任务状态");
      }
    }

    return apiSuccess({ job });
  } catch (error) {
    return handleRouteError(error);
  }
}
