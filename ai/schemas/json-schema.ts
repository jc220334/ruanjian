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
import { AI_TOOL_INPUT_SCHEMAS } from "./tools";
import {
  ConstraintCardSchema,
  CreateTripInputSchema,
  ShareInviteLinkSchema,
  TripBriefSchema,
} from "./trip-brief";
import {
  CostItemSchema,
  DraftPlanSchema,
  MemberBudgetVisibilityItemSchema,
  PlanVersionRecordSchema,
  RideOrderSchema,
  RideQuoteSchema,
  TripPlanSchema,
} from "./trip-plan";
import { VisionModelRawResponseSchema } from "./vision";

export const CORE_DOMAIN_SCHEMAS = {
  TripBrief: TripBriefSchema,
  CreateTripInput: CreateTripInputSchema,
  ShareInviteLink: ShareInviteLinkSchema,
  ConstraintCard: ConstraintCardSchema,
  ExtractedGroupSignal: ExtractedGroupSignalSchema,
  WorkspaceSignal: WorkspaceSignalSchema,
  SignalExtractionOutput: SignalExtractionOutputSchema,
  SignalPatchInput: SignalPatchInputSchema,
  ConsensusBoard: ConsensusBoardSchema,
  DraftPlan: DraftPlanSchema,
  TripPlan: TripPlanSchema,
  PlanVersionRecord: PlanVersionRecordSchema,
  CostItem: CostItemSchema,
  MemberBudgetVisibilityItem: MemberBudgetVisibilityItemSchema,
  RideQuote: RideQuoteSchema,
  RideOrder: RideOrderSchema,
  ChangeEvent: ChangeEventSchema,
  LiveChangeProposal: LiveChangeProposalSchema,
  VisionModelRawResponse: VisionModelRawResponseSchema,
  AiRun: AiRunSchema,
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
