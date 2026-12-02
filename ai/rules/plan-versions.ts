import type {
  ConflictItem,
  DraftPlan,
  Member,
  PlanVersionRecord,
  PlanVersionStore,
  TripPlan,
  TripStatus,
} from "../schemas";
import { canSelectAndPublishPlan } from "./consensus";

/**
 * Rules 3 & 4:
 * - Only the organizer may publish a plan version, and all blocking conflicts must be resolved.
 * - Every revision creates a new monotonically incrementing version.
 * - Publishing immediately switches `currentVersion` to the new version while keeping
 *   earlier versions read-only (`readOnly: true`).
 * - Once `tripStatus === "completed"`, the version history is locked permanently.
 */
export function createPublishedPlanStore(params: {
  tripId: string;
  tripStatus?: TripStatus;
  actorMember: Member;
  draftPlan: DraftPlan;
  initialPlan: TripPlan;
  conflicts: ConflictItem[];
  userConfirmed: boolean;
  publishedAt: string;
  changeSummary?: string;
}): PlanVersionStore {
  const tripStatus = params.tripStatus ?? "planning";
  const gate = canSelectAndPublishPlan({
    actorMember: params.actorMember,
    plan: params.draftPlan,
    conflicts: params.conflicts,
    userConfirmed: params.userConfirmed,
    tripStatus,
  });

  if (!gate.allowed) {
    throw new Error(`${gate.code}: ${gate.message}`);
  }

  const versionOnePlan: TripPlan = {
    ...params.initialPlan,
    tripId: params.tripId,
    version: 1,
    status: "confirmed",
  };

  return {
    tripId: params.tripId,
    tripStatus: "confirmed",
    currentVersion: 1,
    isTripLocked: false,
    versions: [
      {
        version: 1,
        isCurrent: true,
        readOnly: false,
        publishedByMemberId: params.actorMember.id,
        publishedAt: params.publishedAt,
        changeSummary: params.changeSummary ?? "首次发布确认方案",
        plan: versionOnePlan,
      },
    ],
  };
}

export function publishRevisedPlanVersion(params: {
  store: PlanVersionStore;
  actorMember: Member;
  draftPlan: DraftPlan;
  revisedPlan: TripPlan;
  conflicts: ConflictItem[];
  userConfirmed: boolean;
  publishedAt: string;
  changeSummary: string;
  nextTripStatus?: Exclude<TripStatus, "draft" | "collecting">;
}): PlanVersionStore {
  if (params.store.isTripLocked || params.store.tripStatus === "completed") {
    throw new Error("TRIP_COMPLETED_LOCKED: 旅行已完成锁定，禁止发布新版本");
  }

  const gate = canSelectAndPublishPlan({
    actorMember: params.actorMember,
    plan: params.draftPlan,
    conflicts: params.conflicts,
    userConfirmed: params.userConfirmed,
    tripStatus: params.store.tripStatus,
  });

  if (!gate.allowed) {
    throw new Error(`${gate.code}: ${gate.message}`);
  }

  const nextVersion = params.store.currentVersion + 1;
  const resolvedTripStatus = params.nextTripStatus ?? params.store.tripStatus;

  const archivedVersions: PlanVersionRecord[] = params.store.versions.map(
    (record) => ({
      ...record,
      isCurrent: false,
      readOnly: true,
    }),
  );

  const nextPlan: TripPlan = {
    ...params.revisedPlan,
    tripId: params.store.tripId,
    version: nextVersion,
    status:
      resolvedTripStatus === "completed" ? "completed" : params.revisedPlan.status,
  };

  const newRecord: PlanVersionRecord = {
    version: nextVersion,
    isCurrent: true,
    readOnly: resolvedTripStatus === "completed",
    publishedByMemberId: params.actorMember.id,
    publishedAt: params.publishedAt,
    changeSummary: params.changeSummary,
    plan: nextPlan,
  };

  return {
    tripId: params.store.tripId,
    tripStatus: resolvedTripStatus,
    currentVersion: nextVersion,
    isTripLocked: resolvedTripStatus === "completed",
    versions: [...archivedVersions, newRecord],
  };
}

export function lockCompletedTripVersions(
  store: PlanVersionStore,
): PlanVersionStore {
  return {
    ...store,
    tripStatus: "completed",
    isTripLocked: true,
    versions: store.versions.map((record) => ({
      ...record,
      readOnly: true,
      plan:
        record.version === store.currentVersion
          ? { ...record.plan, status: "completed" }
          : record.plan,
    })),
  };
}

export function getCurrentFinalPlan(store: PlanVersionStore): TripPlan {
  const current = store.versions.find(
    (record) => record.version === store.currentVersion && record.isCurrent,
  );
  if (!current) {
    throw new Error(`找不到当前激活版本 v${store.currentVersion}`);
  }
  return current.plan;
}

export function getReadOnlyHistoricalVersion(
  store: PlanVersionStore,
  version: number,
): PlanVersionRecord {
  const record = store.versions.find((item) => item.version === version);
  if (!record) {
    throw new Error(`找不到历史版本 v${version}`);
  }
  return record;
}
