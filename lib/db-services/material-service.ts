import type { Member as PrismaMember } from "@prisma/client";

import {
  applyConfirmedMaterialsToWorkspace,
  type MaterialApplyInput,
  type MaterialApplyResult,
  type Member,
} from "@/ai";
import { prisma } from "@/lib/db";
import { getActiveMemberContext } from "@/lib/db-services/member-service";
import { MockServiceError } from "@/lib/mock-services/errors";
import type {
  ConsensusCard,
  ConsensusConflict,
  MemberSignal,
} from "@/types/trip";

type StoredWorkspace = {
  signals: MemberSignal[];
  consensus: ConsensusCard;
  materialApplication?: {
    idempotencyKeys: string[];
    lastUpdatedAt: string | null;
  };
  [key: string]: unknown;
};

function parseWorkspaceJson(raw: string): StoredWorkspace {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredWorkspace>;
    return {
      ...parsed,
      signals: Array.isArray(parsed.signals) ? parsed.signals : [],
      consensus: parsed.consensus ?? {
        agreed: [],
        conflicts: [],
        unknowns: [],
      },
      materialApplication: parsed.materialApplication,
    };
  } catch {
    return {
      signals: [],
      consensus: {
        agreed: [],
        conflicts: [],
        unknowns: [],
      },
    };
  }
}

function latestDate(...dates: Date[]): Date {
  return new Date(Math.max(...dates.map((date) => date.getTime())));
}

function toMember(member: PrismaMember): Member {
  return {
    id: member.id,
    name: member.name,
    role: member.role === "organizer" ? "organizer" : "member",
    maxBudgetCents: member.maxBudget,
  };
}

function resolveConfirmations(
  consensus: ConsensusCard,
  confirmations: Array<{
    conflictId: string;
    memberId: string;
    decision: string;
  }>,
): ConsensusCard {
  return {
    ...consensus,
    conflicts: consensus.conflicts.map((conflict) => {
      const matching = confirmations.filter(
        (item) => item.conflictId === conflict.id,
      );
      const confirmedByMemberIds = matching
        .filter((item) => item.decision === "accept")
        .map((item) => item.memberId);
      const declinedByMemberIds = matching
        .filter((item) => item.decision === "decline")
        .map((item) => item.memberId);

      let resolutionStatus: ConsensusConflict["resolutionStatus"] =
        "unresolved";
      if (declinedByMemberIds.length > 0) {
        resolutionStatus = "declined";
      } else if (
        conflict.memberIds.length > 0 &&
        conflict.memberIds.every((memberId) =>
          confirmedByMemberIds.includes(memberId),
        )
      ) {
        resolutionStatus = "resolved";
      } else if (confirmedByMemberIds.length > 0) {
        resolutionStatus = "partially_resolved";
      }

      return {
        ...conflict,
        resolutionStatus,
        confirmedByMemberIds,
        declinedByMemberIds,
      };
    }),
  };
}

function errorStatus(code: string): number {
  if (code === "FORBIDDEN") return 403;
  if (
    code === "MATERIAL_APPLY_CONFLICT" ||
    code === "UNRESOLVED_HARD_CONSTRAINT" ||
    code === "TRIP_COMPLETED_LOCKED"
  ) {
    return 409;
  }
  if (code === "TRIP_NOT_FOUND") return 404;
  return 400;
}

/**
 * Persists user-reviewed material decisions in one database transaction.
 * Other members' budget amounts are filtered from the response.
 */
export async function applyDatabaseMaterialDecisions(params: {
  request: Request;
  tripId: string;
  input: MaterialApplyInput;
}): Promise<MaterialApplyResult> {
  const context = await getActiveMemberContext(params.request, params.tripId);

  return prisma.$transaction(async (tx) => {
    const trip = await tx.trip.findUnique({
      where: { id: params.tripId },
      include: {
        members: { orderBy: { createdAt: "asc" } },
        confirmations: true,
      },
    });

    if (!trip) {
      throw new MockServiceError(
        404,
        "TRIP_NOT_FOUND",
        "找不到该旅行",
        "tripId",
      );
    }

    const stored = parseWorkspaceJson(trip.workspaceJson);
    const consensus = resolveConfirmations(
      stored.consensus,
      trip.confirmations,
    );
    const latestPersistedUpdate = latestDate(
      trip.updatedAt,
      ...trip.confirmations.map((item) => item.updatedAt),
      ...(stored.materialApplication?.lastUpdatedAt
        ? [new Date(stored.materialApplication.lastUpdatedAt)]
        : []),
    );
    const lastWorkspaceUpdatedAt = latestPersistedUpdate.toISOString();
    const previousIdempotencyKeys = new Set(
      stored.materialApplication?.idempotencyKeys ?? [],
    );
    const nowIso = new Date().toISOString();
    const outcome = applyConfirmedMaterialsToWorkspace({
      tripId: params.tripId,
      tripStatus: trip.status as
        | "draft"
        | "collecting"
        | "planning"
        | "confirmed"
        | "traveling"
        | "completed",
      actorMember: {
        id: context.member.id,
        role: context.member.role === "organizer" ? "organizer" : "member",
      },
      members: trip.members.map(toMember),
      existingSignals: stored.signals,
      existingConflicts: consensus.conflicts,
      existingUnknowns: consensus.unknowns,
      previousIdempotencyKeys,
      lastWorkspaceUpdatedAt,
      input: params.input,
      nowIso,
    });

    if (!outcome.ok) {
      throw new MockServiceError(
        errorStatus(outcome.code),
        outcome.code,
        outcome.message,
      );
    }

    const idempotencyKeys = Array.from(
      new Set([
        ...previousIdempotencyKeys,
        params.input.idempotencyKey,
      ]),
    ).slice(-100);

    const nextStored: StoredWorkspace = {
      signals: outcome.result.updatedSignals,
      consensus: outcome.result.consensus,
      materialApplication: {
        idempotencyKeys,
        lastUpdatedAt: outcome.result.lastUpdatedAt,
      },
    };

    await tx.trip.update({
      where: { id: trip.id },
      data: {
        workspaceJson: JSON.stringify(nextStored),
      },
    });

    for (const member of outcome.updatedMembers) {
      await tx.member.updateMany({
        where: { id: member.id, tripId: trip.id },
        data: { maxBudget: member.maxBudgetCents },
      });
    }

    return {
      ...outcome.result,
      updatedMemberBudgets: outcome.result.updatedMemberBudgets.filter(
        (item) => item.memberId === context.member.id,
      ),
    };
  });
}
