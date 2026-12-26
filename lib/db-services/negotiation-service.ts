import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import {
  prioritizeQuestions,
  profileSchema,
  proposeGroups,
  suggestNeeds,
  type PrivateProfile,
} from "@/lib/negotiation";
import type { FinalTripPlan } from "@/types/trip";

export async function savePrivateProfile(
  request: Request,
  tripId: string,
  profile: PrivateProfile,
) {
  const { member } = await getActiveMemberContext(request, tripId);
  await prisma.$transaction([
    prisma.privateTripProfile.upsert({
      where: { tripId_memberId: { tripId, memberId: member.id } },
      create: {
        tripId,
        memberId: member.id,
        dataJson: JSON.stringify(profile),
      },
      update: { dataJson: JSON.stringify(profile) },
    }),
    prisma.member.update({
      where: { id: member.id },
      data: { maxBudget: profile.budgetCents },
    }),
    prisma.trip.update({
      where: { id: tripId },
      data: { updatedAt: new Date() },
    }),
  ]);
  return { saved: true };
}

export async function getNegotiation(request: Request, tripId: string) {
  const { member, trip } = await getActiveMemberContext(request, tripId);
  const [rows, members, version] = await Promise.all([
    prisma.privateTripProfile.findMany({ where: { tripId } }),
    prisma.member.findMany({
      where: { tripId },
      select: { id: true, name: true },
    }),
    trip.currentVersion
      ? prisma.planVersion.findUnique({
          where: { tripId_version: { tripId, version: trip.currentVersion } },
        })
      : Promise.resolve(null),
  ]);
  const profiles = rows.map((r) => ({
    memberId: r.memberId,
    profile: profileSchema.parse(JSON.parse(r.dataJson)),
  }));
  // The consensus board can also update the member's budget.
  const own = {
    ...(profiles.find((p) => p.memberId === member.id)?.profile ??
      profileSchema.parse({})),
    budgetCents: member.maxBudget,
  };
  const groupProfiles = profiles.filter((p) => p.profile.shareGroups);
  const proposal = proposeGroups(groupProfiles);
  const snapshot = version
    ? (JSON.parse(version.snapshotJson) as FinalTripPlan)
    : null;
  const cutoff = own.availableUntil ? Date.parse(own.availableUntil) : Infinity;
  const affected = snapshot
    ? [...snapshot.sharedSegments, ...snapshot.branches]
        .filter(
          (s) =>
            s.participantIds.includes(member.id) &&
            Date.parse(s.endAt) > cutoff,
        )
        .map((s) => ({
          id: s.id,
          title: s.title,
          startAt: s.startAt,
          endAt: s.endAt,
        }))
    : [];
  const departureScope =
    snapshot && own.availableUntil
      ? {
          segmentIds: snapshot.sharedSegments
            .filter(
              (s) =>
                s.participantIds.includes(member.id) &&
                Date.parse(s.startAt) >= cutoff &&
                s.status !== "canceled",
            )
            .map((s) => s.id),
          branchIds: snapshot.branches
            .filter(
              (s) =>
                s.participantIds.length === 1 &&
                s.participantIds[0] === member.id &&
                Date.parse(s.startAt) >= cutoff &&
                s.status !== "canceled",
            )
            .map((s) => s.id),
        }
      : null;
  const groupStart = trip.startAt.getTime();
  const duration = Math.max(0, ...proposal.groups.map((g) => g.minutes));
  const groupEnd = groupStart + (duration + 30) * 60000;
  const groupFits =
    groupEnd <= trip.endAt.getTime() &&
    groupProfiles.every(
      (p) =>
        !p.profile.availableUntil ||
        Date.parse(p.profile.availableUntil) >= groupEnd,
    );
  return {
    own,
    suggestions: suggestNeeds(own.text),
    memberCount: members.length,
    questions: prioritizeQuestions(own),
    affected,
    departureScope,
    viewerId: member.id,
    version: trip.currentVersion,
    organizer: member.role === "organizer",
    memberIds: members.map((m) => m.id),
    groups: proposal.groups.map((g) => ({
      ...g,
      memberNames: g.memberIds.map(
        (id) => members.find((m) => m.id === id)?.name ?? id,
      ),
    })),
    groupWindow:
      groupFits && duration
        ? {
            startAt: new Date(groupStart).toISOString(),
            meetAt: new Date(groupStart + duration * 60000).toISOString(),
          }
        : null,
    impactOptions: affected.length
      ? [
          {
            title: "最小改动",
            detail: "保留其余片段，核对本人受影响片段的提前结束或返程安排。",
          },
          {
            title: "减少个人额外支出",
            detail: "核对取消本人未预订活动的条件，已付款项目需单独核实。",
          },
        ]
      : [],
    groupPending:
      proposal.requiresConfirmation || groupProfiles.length < members.length,
  };
}
