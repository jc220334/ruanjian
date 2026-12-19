import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { isDatabaseMode } from "@/lib/db-services/trip-service";
import { demoMembers } from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import { getRequestMemberId, isDemoTrip } from "@/lib/mock-services/store";
import { consumeAiQuotaPersistent } from "@/lib/security/rate-limit";

export async function authorizeAndConsumeAiAccess(params: {
  request: Request;
  tripId: string;
}): Promise<{ memberId: string; role: string }> {
  let access: { memberId: string; role: string };

  if (isDatabaseMode()) {
    const context = await getActiveMemberContext(
      params.request,
      params.tripId,
    );
    access = {
      memberId: context.member.id,
      role:
        context.member.role === "organizer" ? "organizer" : "member",
    };
  } else {
    if (!isDemoTrip(params.tripId)) {
      throw new MockServiceError(
        404,
        "TRIP_NOT_FOUND",
        "找不到该旅行",
      );
    }
    const memberId = getRequestMemberId(params.request);
    const member = demoMembers.find((item) => item.id === memberId);
    if (!member) {
      throw new MockServiceError(
        403,
        "FORBIDDEN",
        "当前成员不在旅行中",
      );
    }
    access = { memberId: member.id, role: member.role };
  }

  await consumeAiQuotaPersistent({
    tripId: params.tripId,
    memberId: access.memberId,
  });
  return access;
}
