import type {
  ApiErrorCode,
  ConflictItem,
  ExpirableShareInviteLink,
  Member,
  ShareInviteLink,
  SignalPatchInput,
  TripStatus,
  WorkspaceSignal,
} from "../schemas";

export const DEFAULT_INVITE_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type PermissionCheckResult =
  | { allowed: true }
  | { allowed: false; code: ApiErrorCode; message: string };

/**
 * Rule 1 (v1): Only the trip organizer may create or manage share invite links.
 * Links are reusable and carry no expiration time (`expiresAt: null`).
 */
export function canManageShareLink(
  actorMember: Pick<Member, "id" | "role">,
): PermissionCheckResult {
  if (actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "第一版默认仅发起人（organizer）有权生成或管理分享链接",
    };
  }
  return { allowed: true };
}

export function buildReusableShareLink(params: {
  tripId: string;
  shareToken: string;
  actorMember: Pick<Member, "id" | "role">;
}): ShareInviteLink {
  const perm = canManageShareLink(params.actorMember);
  if (!perm.allowed) {
    throw new Error(perm.message);
  }
  return {
    tripId: params.tripId,
    shareToken: params.shareToken,
    invitePath: `/trips/${params.tripId}?invite=${params.shareToken}`,
    createdByMemberId: params.actorMember.id,
    reusable: true,
    expiresAt: null,
  };
}

/**
 * Rule 2 & Rule 4: Organizers may manage trip metadata until trip completion,
 * whereas regular members can only update their own personal data.
 */
export function canManageTripSettings(params: {
  actorMember: Pick<Member, "id" | "role">;
  tripStatus: TripStatus;
}): PermissionCheckResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已标记完成并锁定，禁止继续修改旅行基础设置",
    };
  }
  if (params.actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "仅发起人可管理旅行全局设置，普通成员仅可修改本人信息",
    };
  }
  return { allowed: true };
}

export function canEditMemberProfile(params: {
  actorMember: Pick<Member, "id" | "role">;
  targetMemberId: string;
  editingHardConstraint?: boolean;
  tripStatus?: TripStatus;
}): PermissionCheckResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止修改成员信息",
    };
  }
  if (params.actorMember.id === params.targetMemberId) {
    return { allowed: true };
  }
  if (params.actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "普通成员仅可修改本人的时间、预算与偏好",
    };
  }
  if (params.editingHardConstraint) {
    return {
      allowed: false,
      code: "UNRESOLVED_HARD_CONSTRAINT",
      message: "发起人不能擅自改写其他成员的硬约束，必须由原成员本人修改",
    };
  }
  return { allowed: true };
}

/**
 * Rule 2 enforcement on signals:
 * - When completed, signals are locked.
 * - Regular members may only confirm, edit, or reject their own signals (`signal.memberId === actorMember.id`).
 * - Organizers may curate shared/anonymous notes or soft items, but CANNOT rewrite,
 *   relax, or reject another member's hard constraint signal.
 */
export function canMutateMemberSignal(params: {
  actorMember: Pick<Member, "id" | "role">;
  signal: Pick<WorkspaceSignal, "id" | "memberId" | "kind" | "hardness">;
  patch: SignalPatchInput;
  tripStatus?: TripStatus;
}): PermissionCheckResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止修改需求与约束信号",
    };
  }

  const isOwnSignal = params.signal.memberId === params.actorMember.id;
  if (params.actorMember.role === "member" && !isOwnSignal) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "普通成员仅可修改或确认归属本人的信号",
    };
  }

  const belongsToOtherMember =
    params.signal.memberId !== null && !isOwnSignal;
  const isTargetHardConstraint =
    params.signal.hardness === "hard" ||
    params.signal.kind === "hard_constraint";

  if (params.actorMember.role === "organizer" && belongsToOtherMember) {
    if (isTargetHardConstraint) {
      return {
        allowed: false,
        code: "UNRESOLVED_HARD_CONSTRAINT",
        message:
          "发起人不能擅自改写、放宽或否定其他成员的硬约束，须由原成员本人操作",
      };
    }
    if (
      params.patch.action === "edit" &&
      params.patch.hardness === "hard"
    ) {
      return {
        allowed: false,
        code: "UNRESOLVED_HARD_CONSTRAINT",
        message: "发起人不能擅自为其他成员新增或强加硬约束",
      };
    }
  }

  return { allowed: true };
}

export function canConfirmAffectedConflictBranch(params: {
  actorMember: Pick<Member, "id">;
  conflict: Pick<ConflictItem, "id" | "memberIds">;
  targetMemberId: string;
}): PermissionCheckResult {
  if (params.actorMember.id !== params.targetMemberId) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "成员仅可确认涉己冲突分支，不能代其他成员确认",
    };
  }
  if (!params.conflict.memberIds.includes(params.actorMember.id)) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "当前成员未受该冲突直接影响，无权确认该冲突",
    };
  }
  return { allowed: true };
}

export function buildExpirableShareLink(params: {
  tripId: string;
  shareToken: string;
  actorMember: Pick<Member, "id" | "role">;
  createdAtIso?: string;
  ttlMs?: number;
}): ExpirableShareInviteLink {
  const perm = canManageShareLink(params.actorMember);
  if (!perm.allowed) {
    throw new Error(perm.message);
  }
  const createdAtDate = params.createdAtIso
    ? new Date(params.createdAtIso)
    : new Date();
  const createdAt = createdAtDate.toISOString();
  const expiresAt = new Date(
    createdAtDate.getTime() + (params.ttlMs ?? DEFAULT_INVITE_LINK_TTL_MS),
  ).toISOString();
  return {
    tripId: params.tripId,
    shareToken: params.shareToken,
    invitePath: `/trips/${params.tripId}/join?invite=${params.shareToken}`,
    createdByMemberId: params.actorMember.id,
    reusable: true,
    createdAt,
    expiresAt,
    revokedAt: null,
    status: "active",
  };
}

export function revokeShareLink(params: {
  link: ExpirableShareInviteLink;
  actorMember: Pick<Member, "id" | "role">;
  revokedAtIso?: string;
}): ExpirableShareInviteLink {
  const perm = canManageShareLink(params.actorMember);
  if (!perm.allowed) {
    throw new Error(perm.message);
  }
  const revokedAt = params.revokedAtIso ?? new Date().toISOString();
  return {
    ...params.link,
    revokedAt,
    status: "revoked",
  };
}

export function validateInviteLinkActive(params: {
  link: Pick<ExpirableShareInviteLink, "expiresAt" | "revokedAt" | "status">;
  nowIso?: string;
}): PermissionCheckResult {
  if (params.link.revokedAt !== null || params.link.status === "revoked") {
    return {
      allowed: false,
      code: "INVITE_REVOKED",
      message: "该邀请链接已被发起人作废，请联系发起人获取新链接",
    };
  }
  const nowMs = params.nowIso ? Date.parse(params.nowIso) : Date.now();
  const expiresMs = Date.parse(params.link.expiresAt);
  if (
    params.link.status === "expired" ||
    Number.isNaN(expiresMs) ||
    nowMs >= expiresMs
  ) {
    return {
      allowed: false,
      code: "INVITE_EXPIRED",
      message: "该邀请链接已过期，请联系发起人重新生成链接",
    };
  }
  return { allowed: true };
}

export function canLeaveTrip(params: {
  actorMember: Pick<Member, "id" | "role">;
  tripStatus?: TripStatus;
}): PermissionCheckResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，无法退出行程",
    };
  }
  if (params.actorMember.role === "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "发起人不能直接退出自己组织的旅行",
    };
  }
  return { allowed: true };
}

export function canRemoveTripMember(params: {
  actorMember: Pick<Member, "id" | "role">;
  targetMember: Pick<Member, "id" | "role">;
  tripStatus?: TripStatus;
}): PermissionCheckResult {
  if (params.tripStatus === "completed") {
    return {
      allowed: false,
      code: "TRIP_COMPLETED_LOCKED",
      message: "旅行已完成锁定，禁止移除成员",
    };
  }
  if (params.actorMember.role !== "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "只有发起人可以移除旅行成员",
    };
  }
  if (params.actorMember.id === params.targetMember.id) {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "发起人不能移除自己",
    };
  }
  if (params.targetMember.role === "organizer") {
    return {
      allowed: false,
      code: "FORBIDDEN",
      message: "不能移除其他发起人角色",
    };
  }
  return { allowed: true };
}
