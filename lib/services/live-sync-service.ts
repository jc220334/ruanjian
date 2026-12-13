import { prisma } from "@/lib/db";

export type LiveSyncSnapshot = {
  tripId: string;
  revision: string;
  currentVersion: number;
  currentPlanId: string | null;
  status: string;
  updatedAt: string;
};

export async function getLiveSyncSnapshot(
  tripId: string,
): Promise<LiveSyncSnapshot | null> {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: {
      id: true,
      currentVersion: true,
      currentPlanId: true,
      status: true,
      updatedAt: true,
    },
  });
  if (!trip) return null;

  const revisionRows = await prisma.$queryRaw<
    Array<{ revision: string | bigint | null }>
  >`
    SELECT MAX("revision") AS "revision"
    FROM (
      SELECT "updatedAt" AS "revision"
      FROM "Trip"
      WHERE "id" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "Plan"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "Member"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "ConflictConfirmation"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "CostItem"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "PlanVote"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "UserTransportEvidence"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("updatedAt") AS "revision"
      FROM "ChangeEventRecord"
      WHERE "tripId" = ${tripId}
      UNION ALL
      SELECT MAX("createdAt") AS "revision"
      FROM "Notification"
      WHERE "tripId" = ${tripId}
    )
  `;
  const rawRevision = revisionRows[0]?.revision;
  const revision =
    typeof rawRevision === "bigint"
      ? rawRevision.toString()
      : rawRevision || trip.updatedAt.toISOString();

  return {
    tripId: trip.id,
    revision,
    currentVersion: trip.currentVersion,
    currentPlanId: trip.currentPlanId,
    status: trip.status,
    updatedAt: trip.updatedAt.toISOString(),
  };
}
