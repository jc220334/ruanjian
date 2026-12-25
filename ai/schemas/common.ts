import { z } from "zod";

export const tripStatuses = [
  "draft",
  "collecting",
  "planning",
  "confirmed",
  "traveling",
  "completed",
] as const;

export const TripStatusSchema = z.enum(tripStatuses);
export type TripStatus = z.infer<typeof TripStatusSchema>;

export const memberRoles = ["organizer", "member"] as const;
export const MemberRoleSchema = z.enum(memberRoles);
export type MemberRole = z.infer<typeof MemberRoleSchema>;

/**
 * Full signal classification set per README Sec 7.3.
 * API_CONTRACT.md v0.1 currently uses all except `commitment`.
 */
export const signalKinds = [
  "availability",
  "hard_constraint",
  "preference",
  "budget",
  "inspiration",
  "commitment",
  "question",
] as const;

export const v01SignalKinds = [
  "availability",
  "hard_constraint",
  "preference",
  "budget",
  "inspiration",
  "question",
] as const;

export const SignalKindSchema = z.enum(signalKinds);
export type SignalKind = z.infer<typeof SignalKindSchema>;

export const signalStatuses = ["pending", "confirmed", "rejected"] as const;
export const SignalStatusSchema = z.enum(signalStatuses);
export type SignalStatus = z.infer<typeof SignalStatusSchema>;

export const hardnessLevels = ["hard", "soft", "unknown"] as const;
export const HardnessSchema = z.enum(hardnessLevels);
export type Hardness = z.infer<typeof HardnessSchema>;

export const polarities = ["positive", "negative", "neutral"] as const;
export const PolaritySchema = z.enum(polarities);
export type Polarity = z.infer<typeof PolaritySchema>;

/**
 * Signal provenance types, including reserved screenshot & OCR channels
 * confirmed in ROLE_A_CONFIRMATION.md Sec 3.
 */
export const sourceTypes = [
  "chat",
  "screenshot",
  "ocr",
  "member_input",
  "user_correction",
  "form",
] as const;

export const SourceTypeSchema = z.enum(sourceTypes);
export type SourceType = z.infer<typeof SourceTypeSchema>;

export const planTypes = ["safe", "experience", "budget"] as const;
export const PlanTypeSchema = z.enum(planTypes);
export type PlanType = z.infer<typeof PlanTypeSchema>;

export const hardConstraintStatuses = [
  "passed",
  "needs_confirmation",
  "failed",
] as const;

export const HardConstraintStatusSchema = z.enum(hardConstraintStatuses);
export type HardConstraintStatus = z.infer<typeof HardConstraintStatusSchema>;

export const costScopes = ["shared", "branch", "personal"] as const;
export const CostScopeSchema = z.enum(costScopes);
export type CostScope = z.infer<typeof CostScopeSchema>;

export const dataConfidences = [
  "live",
  "cached",
  "estimated",
  "mock",
  "user_confirmed_screenshot",
  "baidu_reference",
] as const;

export const DataConfidenceSchema = z.enum(dataConfidences);
export type DataConfidence = z.infer<typeof DataConfidenceSchema>;

export const conflictSeverities = ["blocking", "warning"] as const;
export const ConflictSeveritySchema = z.enum(conflictSeverities);
export type ConflictSeverity = z.infer<typeof ConflictSeveritySchema>;

export const conflictResolutionStatuses = [
  "unresolved",
  "partially_resolved",
  "resolved",
  "declined",
] as const;

export const ConflictResolutionStatusSchema = z.enum(
  conflictResolutionStatuses,
);
export type ConflictResolutionStatus = z.infer<
  typeof ConflictResolutionStatusSchema
>;

export const riskSeverities = ["low", "medium", "high"] as const;
export const RiskSeveritySchema = z.enum(riskSeverities);
export type RiskSeverity = z.infer<typeof RiskSeveritySchema>;

export const taskStatuses = ["todo", "in_progress", "done", "canceled"] as const;
export const TaskStatusSchema = z.enum(taskStatuses);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const budgetRiskStatuses = [
  "within",
  "at_risk",
  "over",
  "not_shared",
] as const;
export const BudgetRiskStatusSchema = z.enum(budgetRiskStatuses);
export type BudgetRiskStatus = z.infer<typeof BudgetRiskStatusSchema>;

export const branchKinds = [
  "return_transport",
  "outbound_transport",
  "local_transport",
  "stay",
  "activity",
] as const;

export const BranchKindSchema = z.enum(branchKinds);
export type BranchKind = z.infer<typeof BranchKindSchema>;

export const segmentStatuses = [
  "planned",
  "confirmed",
  "delayed",
  "canceled",
  "replaced",
  "completed",
] as const;

export const SegmentStatusSchema = z.enum(segmentStatuses);
export type SegmentStatus = z.infer<typeof SegmentStatusSchema>;

export const transportModes = [
  "rail",
  "flight",
  "drive",
  "ride_hailing",
  "bus_transit",
] as const;

export const TransportModeSchema = z.enum(transportModes);
export type TransportMode = z.infer<typeof TransportModeSchema>;

export const availabilityLevels = [
  "available",
  "few",
  "sold_out",
  "unavailable",
  "unknown",
] as const;

export const AvailabilityLevelSchema = z.enum(availabilityLevels);
export type AvailabilityLevel = z.infer<typeof AvailabilityLevelSchema>;

export const rideOrderStatuses = [
  "draft",
  "waiting_for_user_confirmation",
  "confirmed",
  "dispatching",
  "matching",
  "driver_assigned",
  "driver_arriving",
  "passenger_onboard",
  "completed",
  "quote_expired",
  "no_driver",
  "canceled_by_user",
  "canceled_by_driver",
  "failed",
] as const;

export const RideOrderStatusSchema = z.enum(rideOrderStatuses);
export type RideOrderStatus = z.infer<typeof RideOrderStatusSchema>;

export const aiStages = ["extract", "plan", "conflict", "live-change"] as const;
export const AiStageSchema = z.enum(aiStages);
export type AiStage = z.infer<typeof AiStageSchema>;

export const apiErrorCodes = [
  "INVALID_REQUEST",
  "INVALID_MEMBER_COUNT",
  "INVALID_DATE_RANGE",
  "INVALID_BUDGET",
  "SESSION_INVALID",
  "TRIP_NOT_FOUND",
  "SIGNAL_NOT_FOUND",
  "CONFLICT_NOT_FOUND",
  "PLAN_NOT_FOUND",
  "PLAN_NOT_SELECTABLE",
  "UNRESOLVED_HARD_CONSTRAINT",
  "UNRESOLVED_BLOCKING_CONFLICT",
  "PLAN_NOT_SELECTED",
  "USER_CONFIRMATION_REQUIRED",
  "FORBIDDEN",
  "VERSION_CONFLICT",
  "TRIP_COMPLETED_LOCKED",
  "TRIP_VERSION_LOCKED",
  "INVITE_EXPIRED",
  "RIDE_QUOTE_NOT_FOUND",
  "RIDE_QUOTE_EXPIRED",
  "RIDE_PRICE_CHANGED",
  "RIDE_CAPACITY_EXCEEDED",
  "RIDE_ORDER_NOT_FOUND",
  "CHANGE_NOT_FOUND",
  "CHANGE_NOT_CONFIRMED",
  "CHANGE_ALREADY_PUBLISHED",
  "CHANGE_OPTION_NOT_FOUND",
  "CHANGE_OPTION_NOT_CONFIRMED",
  "CHANGE_TIME_CONFLICT",
  "AI_PROVIDER_ERROR",
  "INTERNAL_ERROR",
  "QUOTE_EXPIRED",
  "FINALIZATION_FAILED",
  "PLAN_NOT_FINALIZED",
  "INVITE_REVOKED",
  "MATERIAL_APPLY_CONFLICT",
  "CHANGE_CONFIRMATION_SCOPE_UNMET",
  "MAP_PROVIDER_CONFIG",
  "MAP_PROVIDER_ERROR",
  "MAP_PROVIDER_QUOTA_EXHAUSTED",
  "MAP_PROVIDER_TIMEOUT",
  "MAP_INVALID_RESPONSE",
  "MAP_RATE_LIMITED",
  "MAP_DAILY_QUOTA_EXHAUSTED",
  "WEATHER_PROVIDER_CONFIG",
  "WEATHER_PROVIDER_ERROR",
  "WEATHER_PROVIDER_QUOTA_EXHAUSTED",
  "WEATHER_PROVIDER_TIMEOUT",
  "WEATHER_INVALID_RESPONSE",
  "WEATHER_DISTRICT_NOT_FOUND",
  "AI_RATE_LIMITED",
  "AI_DAILY_QUOTA_EXHAUSTED",
  "TRANSPORT_EVIDENCE_NOT_FOUND",
  "TRANSPORT_EVIDENCE_NOT_CONFIRMED",
  "TRANSPORT_EVIDENCE_INVALID_TRANSITION",
  "TRANSPORT_EXTRACTION_FAILED",
  "EXTERNAL_LINK_NOT_WHITELISTED",
  "HARD_CONSTRAINT_CHECK_NOT_FOUND",
  "HARD_CONSTRAINT_CONFIRMATION_STALE",
  "AI_CONFIRMATION_FORBIDDEN",
] as const;

export const ApiErrorCodeSchema = z.enum(apiErrorCodes);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const NonEmptyStringSchema = z.string().trim().min(1);
export const CentsSchema = z.number().int().nonnegative();
export const PositiveIntSchema = z.number().int().positive();
export const ConfidenceScoreSchema = z.number().min(0).max(1);
export const IsoDateTimeWithTzSchema = z.iso.datetime({ offset: true });
