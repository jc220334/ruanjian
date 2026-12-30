import {
  MaterialApplyInputSchema,
  MaterialApplyResultSchema,
  MaterialExtractionFailureRecoverySchema,
  type ApiErrorCode,
  type ConflictItem,
  type ConsensusBoard,
  type ExtractedGroupSignal,
  type MaterialApplyInput,
  type MaterialApplyItemDecision,
  type MaterialApplyResult,
  type MaterialExtractionFailureRecovery,
  type Member,
  type SignalEvidence,
  type TripStatus,
  type UnknownItem,
  type WorkspaceSignal,
} from "../schemas";
import { buildConsensusBoard } from "./consensus-builders";
import {
  detectDeterministicConflicts,
  mergeAndDeduplicateConflicts,
} from "./conflict-detection";
import { validateDataProvenance } from "./data-provenance";
import { canMutateMemberSignal } from "./permissions";

export type SignalConfirmationRequirement = {
  mustConfirmBeforeWrite: true;
  requiresExplicitMemberReview: boolean;
  mandatoryReviewReasons: string[];
};

export type OptimisticConsensusTier = "auto_accepted" | "pending_highlight";

/**
 * Graded optimistic consensus classification:
 * - High-confidence (>= 0.85) soft preferences / inspirations attributed to a member
 *   with zero security flags can be optimistically pre-accepted (still one-click undoable).
 * - Hard constraints, budgets, availability windows, low-confidence items, unattributed
 *   items, and security-flagged items MUST be highlighted for explicit confirmation.
 */
export function classifyOptimisticConsensusTier(
  signal: Pick<
    ExtractedGroupSignal,
    "type" | "hardness" | "memberId" | "confidence"
  > & { securityFlags?: string[] },
): {
  tier: OptimisticConsensusTier;
  reason: string;
} {
  const hasSecurityFlag = Boolean(
    signal.securityFlags && signal.securityFlags.length > 0,
  );
  const isLowRiskKind =
    signal.type === "preference" || signal.type === "inspiration";
  const canAutoAccept =
    !hasSecurityFlag &&
    isLowRiskKind &&
    signal.hardness === "soft" &&
    signal.confidence >= 0.85 &&
    signal.memberId !== null;

  if (canAutoAccept) {
    return {
      tier: "auto_accepted",
      reason: "高置信度常规偏好，默认采纳并支持一键撤销",
    };
  }
  return {
    tier: "pending_highlight",
    reason: hasSecurityFlag
      ? "命中安全/注入标记，须人工复核"
      : signal.hardness === "hard" || signal.type === "hard_constraint"
        ? "涉及硬约束红线，须本人显式确认"
        : signal.type === "budget"
          ? "涉及私密预算底线，须本人显式确认"
          : signal.type === "availability"
            ? "涉及时间窗边界，须本人显式确认"
            : signal.memberId === null
              ? "尚未归属具体成员，须人工指定"
              : "识别置信度较低，须人工核对后采纳",
  };
}

/**
 * Builds recommended graded optimistic apply decisions for extracted signals.
 */
export function buildOptimisticApplyDecisions(
  signals: Array<
    ExtractedGroupSignal & { id?: string; securityFlags?: string[] }
  >,
  actorMemberId: string,
): Array<{
  candidateId: string;
  tier: OptimisticConsensusTier;
  recommendedAction: "confirm" | "stage_pending" | "review_required";
  reason: string;
}> {
  return signals.map((sig, idx) => {
    const candidateId = sig.id ?? `candidate-${idx + 1}`;
    const classified = classifyOptimisticConsensusTier(sig);
    if (classified.tier === "auto_accepted") {
      return {
        candidateId,
        tier: classified.tier,
        recommendedAction:
          sig.memberId === actorMemberId ? "confirm" : "stage_pending",
        reason: classified.reason,
      };
    }
    return {
      candidateId,
      tier: classified.tier,
      recommendedAction: "review_required",
      reason: classified.reason,
    };
  });
}

/**
 * Classifies an extracted candidate signal according to A2-02:
 * every AI/OCR-extracted item requires explicit user confirmation before entering
 * the consensus board, and sensitive or ambiguous items surface mandatory review tags.
 */
export function classifySignalConfirmationRequirement(
  signal: Pick<
    ExtractedGroupSignal,
    "type" | "hardness" | "memberId" | "confidence" | "sourceType"
  > & { securityFlags?: string[] },
): SignalConfirmationRequirement {
  const mandatoryReviewReasons: string[] = [];

  if (signal.hardness === "hard" || signal.type === "hard_constraint") {
    mandatoryReviewReasons.push("涉及硬约束，必须由本人核对后写入共识板");
  }
  if (signal.type === "budget") {
    mandatoryReviewReasons.push("涉及个人预算上限，需成员本人确认归属与金额");
  }
  if (signal.type === "availability") {
    mandatoryReviewReasons.push("涉及出发/返程时间窗，需确认精确日期与时区");
  }
  if (signal.memberId === null) {
    mandatoryReviewReasons.push("尚未归属到具体成员，需人工指定成员或标记为团队共性");
  }
  if (signal.confidence < 0.75) {
    mandatoryReviewReasons.push("模型识别置信度较低，需核对原文后采用");
  }
  if (signal.sourceType === "screenshot" || signal.sourceType === "ocr") {
    mandatoryReviewReasons.push("来自截图/OCR识别，需人工核对文字与气泡归属");
  }
  if (signal.securityFlags && signal.securityFlags.length > 0) {
    mandatoryReviewReasons.push("包含疑似注入或脱敏标记，已强制保留待人工复核");
  }

  return {
    mustConfirmBeforeWrite: true,
    requiresExplicitMemberReview: mandatoryReviewReasons.length > 0,
    mandatoryReviewReasons,
  };
}

function normalizeSignalContent(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[。！？!?.,;；]+$/, "");
}

function makeSignalMergeKey(params: {
  memberId: string | null;
  kind: WorkspaceSignal["kind"];
  polarity: NonNullable<WorkspaceSignal["polarity"]>;
  content: string;
}): string {
  return [
    params.memberId ?? "shared",
    params.kind,
    params.polarity,
    normalizeSignalContent(params.content),
  ].join("|");
}

function mergeSignalEvidenceList(
  existing: SignalEvidence[],
  incoming: SignalEvidence[],
): SignalEvidence[] {
  const seen = new Set(
    existing.map((e) => `${e.sourceId}:${e.messageId ?? ""}:${e.quote}`),
  );
  const merged = [...existing];
  for (const ev of incoming) {
    const key = `${ev.sourceId}:${ev.messageId ?? ""}:${ev.quote}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(ev);
    }
  }
  return merged;
}

function upgradeHardness(
  current: WorkspaceSignal["hardness"],
  incoming: WorkspaceSignal["hardness"],
): WorkspaceSignal["hardness"] {
  if (current === "hard" || incoming === "hard") {
    return "hard";
  }
  if (current === "soft" || incoming === "soft") {
    return "soft";
  }
  return "unknown";
}

function checkDecisionPermission(params: {
  actorMember: Pick<Member, "id" | "role">;
  decision: MaterialApplyItemDecision;
  existingSignal?: WorkspaceSignal;
  tripStatus?: TripStatus;
}): { allowed: true } | { allowed: false; code: ApiErrorCode; message: string } {
  const { actorMember, decision, existingSignal, tripStatus } = params;

  if (decision.action === "skip") {
    return { allowed: true };
  }

  if (decision.action === "stage_pending") {
    if (actorMember.role !== "organizer") {
      return {
        allowed: false,
        code: "FORBIDDEN",
        message: "只有发起人可以代录其他成员待确认的需求",
      };
    }
    if (
      decision.targetMemberId === null ||
      decision.targetMemberId === actorMember.id
    ) {
      return {
        allowed: false,
        code: "INVALID_REQUEST",
        message: "代录待确认必须指定其他同行成员",
      };
    }
    if (decision.budgetMaxCents !== undefined) {
      return {
        allowed: false,
        code: "FORBIDDEN",
        message: "成员个人预算上限只能由本人确认修改，发起人或他人不可代改",
      };
    }
    if (existingSignal && existingSignal.status !== "pending") {
      return {
        allowed: false,
        code: "UNRESOLVED_HARD_CONSTRAINT",
        message: "该成员已亲自核对该需求，发起人不能重新覆盖为待确认",
      };
    }
    return { allowed: true };
  }

  if (existingSignal) {
    const patchAction =
      decision.action === "reject"
        ? ({
            action: "reject",
            reason: decision.rejectReason,
          } as const)
        : decision.action === "edit"
          ? ({
              action: "edit",
              content: decision.content,
              hardness: decision.hardness,
            } as const)
          : ({ action: "confirm" } as const);

    const perm = canMutateMemberSignal({
      actorMember,
      signal: existingSignal,
      patch: patchAction,
      tripStatus,
    });
    if (!perm.allowed) {
      return perm;
    }
  } else {
    if (
      actorMember.role === "member" &&
      decision.targetMemberId !== actorMember.id
    ) {
      return {
        allowed: false,
        code: "FORBIDDEN",
        message: "普通成员仅可确认或写入归属本人的信号，不能代其他成员写入",
      };
    }

    const isOtherMember =
      decision.targetMemberId !== null &&
      decision.targetMemberId !== actorMember.id;
    const isHard =
      decision.hardness === "hard" || decision.kind === "hard_constraint";

    if (actorMember.role === "organizer" && isOtherMember && isHard) {
      return {
        allowed: false,
        code: "UNRESOLVED_HARD_CONSTRAINT",
        message:
          "发起人不能代其他成员确认、写入或改写硬约束，必须由原成员本人确认",
      };
    }
  }

  if (
    decision.budgetMaxCents !== undefined &&
    decision.targetMemberId !== actorMember.id
  ) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "成员个人预算上限只能由本人确认修改，发起人或他人不可代改",
    };
  }

  return { allowed: true };
}

export type ApplyConfirmedMaterialsParams = {
  tripId: string;
  tripStatus?: TripStatus;
  actorMember: Pick<Member, "id" | "role">;
  members: Member[];
  existingSignals: WorkspaceSignal[];
  existingConflicts?: ConflictItem[];
  existingUnknowns?: UnknownItem[];
  previousIdempotencyKeys?: ReadonlySet<string>;
  lastWorkspaceUpdatedAt?: string;
  input: MaterialApplyInput;
  nowIso?: string;
};

export type ApplyConfirmedMaterialsOutcome =
  | {
      ok: true;
      result: MaterialApplyResult;
      updatedMembers: Member[];
    }
  | {
      ok: false;
      code: ApiErrorCode;
      message: string;
    };

/**
 * Applies user-reviewed material extraction decisions onto the trip workspace (A2-02):
 * - Only explicitly confirmed/edited/rejected decisions are persisted; `skip` leaves workspace untouched.
 * - Enforces member attribution & hard-constraint non-tampering permissions.
 * - Preserves original chat/screenshot provenance evidence and merges cross-source duplicates.
 * - Keeps rejected signals rejected unless explicitly re-confirmed or edited by authorized owner.
 * - Recomputes deterministic conflicts & consensus board while preserving existing conflict confirmations.
 */
export function applyConfirmedMaterialsToWorkspace(
  params: ApplyConfirmedMaterialsParams,
): ApplyConfirmedMaterialsOutcome {
  if (params.tripStatus === "completed") {
    return {
      ok: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止再向共识板写入提取材料",
    };
  }

  const parsedInput = MaterialApplyInputSchema.safeParse(params.input);
  if (!parsedInput.success) {
    const issue = parsedInput.error.issues[0];
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message: issue?.message ?? "材料确认写回参数不合法",
    };
  }

  const validInput = parsedInput.data;
  const nowIso = params.nowIso ?? new Date().toISOString();

  if (
    validInput.expectedWorkspaceUpdatedAt &&
    params.lastWorkspaceUpdatedAt &&
    validInput.expectedWorkspaceUpdatedAt !== params.lastWorkspaceUpdatedAt
  ) {
    return {
      ok: false,
      code: "MATERIAL_APPLY_CONFLICT",
      message: "共识板已被其他成员更新，请刷新最新状态后再确认写入",
    };
  }

  if (params.previousIdempotencyKeys?.has(validInput.idempotencyKey)) {
    const consensus = buildConsensusBoard({
      signals: params.existingSignals,
      conflicts: params.existingConflicts ?? [],
      unknowns: params.existingUnknowns ?? [],
    });
    return {
      ok: true,
      updatedMembers: [...params.members],
      result: MaterialApplyResultSchema.parse({
        tripId: params.tripId,
        idempotencyKey: validInput.idempotencyKey,
        idempotentReplay: true,
        appliedSignalIds: [],
        mergedSignalIds: [],
        rejectedSignalIds: [],
        skippedCandidateIds: [],
        updatedSignals: params.existingSignals,
        consensus,
        updatedMemberBudgets: params.members.map((m) => ({
          memberId: m.id,
          maxBudgetCents: m.maxBudgetCents,
        })),
        lastUpdatedAt: params.lastWorkspaceUpdatedAt ?? nowIso,
      }),
    };
  }

  const memberIds = new Set(params.members.map((m) => m.id));
  const nextSignals: WorkspaceSignal[] = params.existingSignals.map((sig) => ({
    ...sig,
    source: { ...sig.source },
    evidence: sig.evidence ? [...sig.evidence] : undefined,
  }));
  const nextMembers: Member[] = params.members.map((m) => ({ ...m }));

  const appliedSignalIds: string[] = [];
  const mergedSignalIds: string[] = [];
  const rejectedSignalIds: string[] = [];
  const skippedCandidateIds: string[] = [];

  for (const decision of validInput.decisions) {
    if (
      decision.targetMemberId !== null &&
      !memberIds.has(decision.targetMemberId)
    ) {
      return {
        ok: false,
        code: "INVALID_REQUEST",
        message: `归属成员 ${decision.targetMemberId} 不属于当前旅行`,
      };
    }

    if (decision.provenance) {
      const provCheck = validateDataProvenance(decision.provenance, {
        nowIso,
      });
      if (!provCheck.valid) {
        return {
          ok: false,
          code: "INVALID_REQUEST",
          message: provCheck.errors.join("; "),
        };
      }
    }

    if (decision.action === "skip") {
      skippedCandidateIds.push(decision.candidateId);
      continue;
    }

    const normalizedContent = normalizeSignalContent(decision.content);
    const mergeKey = makeSignalMergeKey({
      memberId: decision.targetMemberId,
      kind: decision.kind,
      polarity: decision.polarity,
      content: normalizedContent,
    });

    const existingIdx = nextSignals.findIndex((sig) => {
      if (sig.id === decision.candidateId) {
        return true;
      }
      return (
        makeSignalMergeKey({
          memberId: sig.memberId,
          kind: sig.kind,
          polarity: sig.polarity ?? "neutral",
          content: sig.content,
        }) === mergeKey
      );
    });

    const existingSignal =
      existingIdx >= 0 ? nextSignals[existingIdx] : undefined;

    const permission = checkDecisionPermission({
      actorMember: params.actorMember,
      decision,
      existingSignal,
      tripStatus: params.tripStatus,
    });
    if (!permission.allowed) {
      return {
        ok: false,
        code: permission.code,
        message: permission.message,
      };
    }

    if (decision.action === "reject") {
      if (existingSignal) {
        nextSignals[existingIdx] = {
          ...existingSignal,
          status: "rejected",
          evidence: mergeSignalEvidenceList(
            existingSignal.evidence ?? [],
            decision.evidence,
          ),
          source: {
            ...existingSignal.source,
            type: "user_correction",
            label: "成员否定",
            quote: decision.rejectReason ?? existingSignal.source.quote,
          },
          updatedAt: nowIso,
        };
        rejectedSignalIds.push(existingSignal.id);
      } else {
        const rejectedId = `signal-${decision.candidateId}`;
        nextSignals.push({
          id: rejectedId,
          memberId: decision.targetMemberId,
          kind: decision.kind,
          polarity: decision.polarity,
          hardness: decision.hardness,
          status: "rejected",
          confidence: decision.confidence,
          content: normalizedContent,
          source: {
            ...decision.source,
            type: "user_correction",
            label: "成员否定",
            quote: decision.rejectReason ?? decision.source.quote,
          },
          evidence: [...decision.evidence],
          updatedAt: nowIso,
        });
        rejectedSignalIds.push(rejectedId);
      }
      continue;
    }

    if (decision.action === "stage_pending") {
      const stagedLabel = decision.source.label.includes("待本人确认")
        ? decision.source.label
        : `${decision.source.label}（发起人代录，待本人确认）`;
      if (existingSignal) {
        const mergedEvidence = mergeSignalEvidenceList(
          existingSignal.evidence ?? [],
          decision.evidence,
        );
        const existingLabel = existingSignal.source.label.includes("待本人确认")
          ? existingSignal.source.label
          : `${existingSignal.source.label}（发起人代录，待本人确认）`;
        nextSignals[existingIdx] = {
          ...existingSignal,
          memberId: decision.targetMemberId,
          kind: decision.kind,
          polarity: decision.polarity,
          hardness: upgradeHardness(existingSignal.hardness, decision.hardness),
          status: "pending",
          confidence:
            decision.confidence !== undefined
              ? Math.max(existingSignal.confidence ?? 0, decision.confidence)
              : existingSignal.confidence,
          content: normalizedContent,
          source: {
            ...existingSignal.source,
            label: existingLabel,
          },
          evidence: mergedEvidence,
          updatedAt: nowIso,
        };
        mergedSignalIds.push(existingSignal.id);
      } else {
        const newSignalId = decision.candidateId.startsWith("signal-")
          ? decision.candidateId
          : `signal-${decision.candidateId}`;
        nextSignals.push({
          id: newSignalId,
          memberId: decision.targetMemberId,
          kind: decision.kind,
          polarity: decision.polarity,
          hardness: decision.hardness,
          status: "pending",
          confidence: decision.confidence,
          content: normalizedContent,
          source: {
            ...decision.source,
            label: stagedLabel,
          },
          evidence: [...decision.evidence],
          updatedAt: nowIso,
        });
        appliedSignalIds.push(newSignalId);
      }
      continue;
    }

    // confirm or edit
    if (existingSignal) {
      // Never auto-resurrect a rejected signal during passive confirm unless user explicitly edits or re-confirms
      const mergedEvidence = mergeSignalEvidenceList(
        existingSignal.evidence ?? [],
        decision.evidence,
      );
      const nextHardness =
        decision.action === "edit"
          ? decision.hardness
          : upgradeHardness(existingSignal.hardness, decision.hardness);

      nextSignals[existingIdx] = {
        ...existingSignal,
        memberId: decision.targetMemberId,
        kind: decision.kind,
        polarity: decision.polarity,
        hardness: nextHardness,
        status: "confirmed",
        confidence:
          decision.confidence !== undefined
            ? Math.max(existingSignal.confidence ?? 0, decision.confidence)
            : existingSignal.confidence,
        content: normalizedContent,
        source:
          decision.action === "edit"
            ? {
                ...decision.source,
                type: "user_correction",
                label: "成员确认修改",
                quote:
                  decision.evidence[0]?.quote ??
                  decision.source.quote ??
                  normalizedContent,
              }
            : existingSignal.source,
        evidence: mergedEvidence,
        updatedAt: nowIso,
      };
      mergedSignalIds.push(existingSignal.id);
    } else {
      const newSignalId = decision.candidateId.startsWith("signal-")
        ? decision.candidateId
        : `signal-${decision.candidateId}`;
      nextSignals.push({
        id: newSignalId,
        memberId: decision.targetMemberId,
        kind: decision.kind,
        polarity: decision.polarity,
        hardness: decision.hardness,
        status: "confirmed",
        confidence: decision.confidence,
        content: normalizedContent,
        source:
          decision.action === "edit"
            ? {
                ...decision.source,
                type: "user_correction",
                label: "成员确认修改",
                quote:
                  decision.evidence[0]?.quote ??
                  decision.source.quote ??
                  normalizedContent,
              }
            : decision.source,
        evidence: [...decision.evidence],
        updatedAt: nowIso,
      });
      appliedSignalIds.push(newSignalId);
    }

    if (
      decision.budgetMaxCents !== undefined &&
      decision.targetMemberId !== null
    ) {
      const memberIdx = nextMembers.findIndex(
        (m) => m.id === decision.targetMemberId,
      );
      if (memberIdx >= 0) {
        nextMembers[memberIdx] = {
          ...nextMembers[memberIdx],
          maxBudgetCents: decision.budgetMaxCents,
        };
      }
    }
  }

  const ruleConflicts = detectDeterministicConflicts({
    members: nextMembers,
    signals: nextSignals,
  });
  const mergedConflicts = mergeAndDeduplicateConflicts(
    ruleConflicts,
    params.existingConflicts ?? [],
  );

  // Preserve confirmation state on conflicts matching prior conflict IDs
  const priorById = new Map(
    (params.existingConflicts ?? []).map((c) => [c.id, c]),
  );
  const resolvedConflicts = mergedConflicts.map((conflict) => {
    const prior = priorById.get(conflict.id);
    if (!prior) {
      return conflict;
    }
    return {
      ...conflict,
      resolutionStatus: prior.resolutionStatus,
      confirmedByMemberIds: prior.confirmedByMemberIds,
      declinedByMemberIds: prior.declinedByMemberIds,
    };
  });

  const consensus: ConsensusBoard = buildConsensusBoard({
    signals: nextSignals,
    conflicts: resolvedConflicts,
    unknowns: params.existingUnknowns ?? [],
  });

  return {
    ok: true,
    updatedMembers: nextMembers,
    result: MaterialApplyResultSchema.parse({
      tripId: params.tripId,
      idempotencyKey: validInput.idempotencyKey,
      idempotentReplay: false,
      appliedSignalIds,
      mergedSignalIds,
      rejectedSignalIds,
      skippedCandidateIds,
      updatedSignals: nextSignals,
      consensus,
      updatedMemberBudgets: nextMembers.map((m) => ({
        memberId: m.id,
        maxBudgetCents: m.maxBudgetCents,
      })),
      lastUpdatedAt: nowIso,
    }),
  };
}

export type DeleteMaterialSourceOutcome =
  | {
      ok: true;
      deletedSourceId: string;
      removedSignalIds: string[];
      updatedSignalIds: string[];
      updatedSignals: WorkspaceSignal[];
      consensus: ConsensusBoard;
    }
  | {
      ok: false;
      code: ApiErrorCode;
      message: string;
    };

/**
 * Supports A-1 privacy deletion: removes a previously imported sourceId's
 * provenance from workspace signals while protecting other members' hard constraints.
 */
export function deleteMaterialSourceFromWorkspace(params: {
  sourceId: string;
  actorMember: Pick<Member, "id" | "role">;
  signals: WorkspaceSignal[];
  existingConflicts?: ConflictItem[];
  existingUnknowns?: UnknownItem[];
  tripStatus?: TripStatus;
}): DeleteMaterialSourceOutcome {
  if (params.tripStatus === "completed") {
    return {
      ok: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止删除已确认来源记录",
    };
  }

  const removedSignalIds: string[] = [];
  const updatedSignalIds: string[] = [];
  const nextSignals: WorkspaceSignal[] = [];

  for (const signal of params.signals) {
    const evidenceList = signal.evidence ?? [];
    const matchesSource =
      signal.source.sourceId === params.sourceId ||
      evidenceList.some((ev) => ev.sourceId === params.sourceId);

    if (!matchesSource) {
      nextSignals.push(signal);
      continue;
    }

    const perm = canMutateMemberSignal({
      actorMember: params.actorMember,
      signal,
      patch: { action: "reject", reason: "删除材料来源" },
      tripStatus: params.tripStatus,
    });
    if (!perm.allowed) {
      return {
        ok: false,
        code: perm.code,
        message: perm.message,
      };
    }

    const remainingEvidence = evidenceList.filter(
      (ev) => ev.sourceId !== params.sourceId,
    );

    if (remainingEvidence.length === 0) {
      removedSignalIds.push(signal.id);
      continue;
    }

    const nextSource =
      signal.source.sourceId === params.sourceId
        ? {
            ...signal.source,
            sourceId: remainingEvidence[0].sourceId,
            quote: remainingEvidence[0].quote,
          }
        : signal.source;

    nextSignals.push({
      ...signal,
      source: nextSource,
      evidence: remainingEvidence,
    });
    updatedSignalIds.push(signal.id);
  }

  const consensus = buildConsensusBoard({
    signals: nextSignals,
    conflicts: params.existingConflicts ?? [],
    unknowns: params.existingUnknowns ?? [],
  });

  return {
    ok: true,
    deletedSourceId: params.sourceId,
    removedSignalIds,
    updatedSignalIds,
    updatedSignals: nextSignals,
    consensus,
  };
}

/**
 * Builds the canonical failure recovery envelope guaranteeing user text/image drafts
 * are preserved on extraction failure and raw screenshots are never left persisted on server.
 */
export function buildMaterialExtractionFailureRecovery(params: {
  errorCode: ApiErrorCode;
  message: string;
  retryable: boolean;
  textMaterials: Array<{
    sourceId: string;
    sourceType: "chat" | "member_input" | "form";
    rawText: string;
  }>;
  images: Array<{
    sourceId: string;
    caption?: string;
  }>;
}): MaterialExtractionFailureRecovery {
  return MaterialExtractionFailureRecoverySchema.parse({
    ok: false,
    errorCode: params.errorCode,
    message: params.message,
    retryable: params.retryable,
    preserveDraftInput: true,
    preservedTextMaterials: params.textMaterials,
    preservedImages: params.images.map((img) => ({
      sourceId: img.sourceId,
      ...(img.caption ? { caption: img.caption } : {}),
      persistedOnServer: false as const,
    })),
  });
}
