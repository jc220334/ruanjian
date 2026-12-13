import { z } from "zod";

import { AiRunSchema } from "./ai-run";
import { ChangeEventSchema, LiveChangeProposalSchema } from "./change-event";
import {
  ConsensusBoardSchema,
  ExtractedGroupSignalSchema,
  SignalExtractionOutputSchema,
  SignalPatchInputSchema,
  WorkspaceSignalSchema,
} from "./group-signal";
import {
  MaterialApplyInputSchema,
  MaterialApplyResultSchema,
  MaterialExtractionFailureRecoverySchema,
} from "./material-apply";
import {
  FinalPlanPublishConfirmationSummarySchema,
  FinalizePlanInputSchema,
  FinalizePlanResultSchema,
} from "./plan-finalization";
import { DataProvenanceSchema } from "./provenance";
import { AI_TOOL_INPUT_SCHEMAS } from "./tools";
import {
  ConstraintCardSchema,
  CreateTripInputSchema,
  ExpirableShareInviteLinkSchema,
  ShareInviteLinkSchema,
  TripBriefSchema,
} from "./trip-brief";
import {
  CostItemSchema,
  DestinationCandidateSchema,
  DraftPlanSchema,
  MemberBudgetVisibilityItemSchema,
  PlanVersionRecordSchema,
  RideOrderSchema,
  RideQuoteSchema,
  TaskSchema,
  TravelBranchSchema,
  TripPlanSchema,
} from "./trip-plan";
import { LivePlanSchema } from "./change-event";
import {
  HardConstraintCheckResultSchema,
  HardConstraintConfirmationRecordSchema,
  HardConstraintEvaluationReportSchema,
  MinimalHardConstraintSchema,
} from "./minimal-hard-constraints";
import {
  BaiduAttractionDetailSchema,
  ExternalQueryLinkSchema,
  TransportScreenshotRawExtractSchema,
  UserTransportEvidenceSchema,
} from "./transport-evidence";
import { VisionModelRawResponseSchema } from "./vision";

export const CORE_DOMAIN_SCHEMAS = {
  TripBrief: TripBriefSchema,
  CreateTripInput: CreateTripInputSchema,
  ShareInviteLink: ShareInviteLinkSchema,
  ExpirableShareInviteLink: ExpirableShareInviteLinkSchema,
  DataProvenance: DataProvenanceSchema,
  ConstraintCard: ConstraintCardSchema,
  GroupSignal: ExtractedGroupSignalSchema,
  ExtractedGroupSignal: ExtractedGroupSignalSchema,
  WorkspaceSignal: WorkspaceSignalSchema,
  SignalExtractionOutput: SignalExtractionOutputSchema,
  SignalPatchInput: SignalPatchInputSchema,
  MaterialApplyInput: MaterialApplyInputSchema,
  MaterialApplyResult: MaterialApplyResultSchema,
  MaterialExtractionFailureRecovery: MaterialExtractionFailureRecoverySchema,
  ConsensusBoard: ConsensusBoardSchema,
  DestinationCandidate: DestinationCandidateSchema,
  TravelBranch: TravelBranchSchema,
  DraftPlan: DraftPlanSchema,
  FinalizePlanInput: FinalizePlanInputSchema,
  FinalizePlanResult: FinalizePlanResultSchema,
  FinalPlanPublishConfirmationSummary:
    FinalPlanPublishConfirmationSummarySchema,
  TripPlan: TripPlanSchema,
  LivePlan: LivePlanSchema,
  PlanVersionRecord: PlanVersionRecordSchema,
  CostItem: CostItemSchema,
  MemberBudgetVisibilityItem: MemberBudgetVisibilityItemSchema,
  RideQuote: RideQuoteSchema,
  RideOrder: RideOrderSchema,
  ChangeEvent: ChangeEventSchema,
  LiveChangeProposal: LiveChangeProposalSchema,
  Task: TaskSchema,
  VisionModelRawResponse: VisionModelRawResponseSchema,
  AiRun: AiRunSchema,
  UserTransportEvidence: UserTransportEvidenceSchema,
  TransportScreenshotRawExtract: TransportScreenshotRawExtractSchema,
  ExternalQueryLink: ExternalQueryLinkSchema,
  BaiduAttractionDetail: BaiduAttractionDetailSchema,
  MinimalHardConstraint: MinimalHardConstraintSchema,
  HardConstraintConfirmationRecord: HardConstraintConfirmationRecordSchema,
  HardConstraintCheckResult: HardConstraintCheckResultSchema,
  HardConstraintEvaluationReport: HardConstraintEvaluationReportSchema,
} as const;

export type CoreDomainSchemaName = keyof typeof CORE_DOMAIN_SCHEMAS;

/**
 * Generates draft-2020-12 JSON Schema definitions for Role A's core entities
 * and read-only / draft tool specifications.
 */
export function buildCoreJsonSchemas(): Record<CoreDomainSchemaName, unknown> {
  const result = {} as Record<CoreDomainSchemaName, unknown>;
  for (const [name, schema] of Object.entries(CORE_DOMAIN_SCHEMAS) as Array<
    [CoreDomainSchemaName, z.ZodTypeAny]
  >) {
    result[name] = z.toJSONSchema(schema, { unrepresentable: "any" });
  }
  return result;
}

export function buildAiToolJsonSchemas(): Record<
  keyof typeof AI_TOOL_INPUT_SCHEMAS,
  unknown
> {
  const result = {} as Record<keyof typeof AI_TOOL_INPUT_SCHEMAS, unknown>;
  for (const [name, schema] of Object.entries(AI_TOOL_INPUT_SCHEMAS) as Array<
    [keyof typeof AI_TOOL_INPUT_SCHEMAS, z.ZodTypeAny]
  >) {
    result[name] = z.toJSONSchema(schema, { unrepresentable: "any" });
  }
  return result;
}
