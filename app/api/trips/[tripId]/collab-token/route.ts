import { apiError, apiSuccess } from "@/lib/api-response";
import { resolveAuthenticatedUser } from "@/lib/auth/account-service";
import { signCollabToken } from "@/lib/collab/collab-token";
import { colorForMember } from "@/lib/collab/yjs-trip-doc";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { handleRouteError } from "@/lib/route-error";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ tripId: string }> },
) {
  const { tripId } = await context.params;
  const wsUrl =
    process.env.NEXT_PUBLIC_COLLAB_WS_URL?.trim() || "ws://127.0.0.1:3001/collab";

  if (!isDatabaseMode()) {
    return apiError(400, "INVALID_REQUEST", "演示模式未开启多端协同 WebSocket 服务");
  }

  try {
    let memberId: string;
    let memberName: string;
    let role: "organizer" | "member";

    try {
      const memberCtx = await getActiveMemberContext(request, tripId);
      memberId = memberCtx.member.id;
      memberName = memberCtx.member.name;
      role = memberCtx.member.role === "organizer" ? "organizer" : "member";
    } catch {
      const user = await resolveAuthenticatedUser(request);
      if (!user || !user.tripIds.includes(tripId)) {
        throw new Error("未授权访问该行程协同画布");
      }
      memberId = user.id;
      memberName = user.displayName;
      role = "member";
    }

    const token = signCollabToken({ tripId, memberId, memberName, role }, 600);
    return apiSuccess({
      token,
      wsUrl,
      tripId,
      member: {
        id: memberId,
        name: memberName,
        color: colorForMember(memberId),
        role,
      },
      expiresInSeconds: 600,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
