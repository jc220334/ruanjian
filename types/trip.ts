import type { ChangeEvent, LiveChangeProposal } from "@/ai";
import type { MemberAgeBand } from "@/lib/member-age";

export const tripStatuses = [
  "draft",
  "collecting",
  "planning",
  "confirmed",
  "traveling",
  "completed",
] as const;

export type TripStatus = (typeof tripStatuses)[number];

export const memberRoles = ["organizer", "member"] as const;

export type MemberRole = (typeof memberRoles)[number];

export const signalKinds = [
  "hard_constraint",
  "preference",
  "budget",
  "availability",
  "inspiration",
  "commitment",
  "question",
] as const;

export type SignalKind = (typeof signalKinds)[number];

export const signalStatuses = ["pending", "confirmed", "rejected"] as const;

export type SignalStatus = (typeof signalStatuses)[number];

export const constraintHardnesses = ["hard", "soft", "unknown"] as const;

export type ConstraintHardness = (typeof constraintHardnesses)[number];

export const signalSourceTypes = [
  "chat",
  "member_input",
  "screenshot",
  "ocr",
  "user_correction",
  "form",
] as const;

export type SignalSourceType = (typeof signalSourceTypes)[number];

export const conflictSeverities = ["blocking", "warning"] as const;

export type ConflictSeverity = (typeof conflictSeverities)[number];

export const conflictResolutionStatuses = [
  "unresolved",
  "partially_resolved",
  "resolved",
  "declined",
] as const;

export type ConflictResolutionStatus =
  (typeof conflictResolutionStatuses)[number];

export const budgetStatuses = [
  "within",
  "at_risk",
  "over",
  "not_shared",
] as const;

export type BudgetStatus = (typeof budgetStatuses)[number];

export const planTypes = ["safe", "experience", "budget"] as const;

export type PlanType = (typeof planTypes)[number];

export const hardConstraintStatuses = [
  "passed",
  "needs_confirmation",
  "failed",
] as const;

export type HardConstraintStatus = (typeof hardConstraintStatuses)[number];

export const dataConfidences = [
  "live",
  "cached",
  "estimated",
  "mock",
  "user_confirmed_screenshot",
  "baidu_reference",
] as const;

export type DataConfidence = (typeof dataConfidences)[number];

export const transportEvidenceDirections = [
  "outbound",
  "return",
  "transfer",
] as const;
export type TransportEvidenceDirection =
  (typeof transportEvidenceDirections)[number];

export const transportEvidenceScopes = [
  "shared",
  "branch",
  "personal",
] as const;
export type TransportEvidenceScope =
  (typeof transportEvidenceScopes)[number];

export const transportEvidenceCategories = ["rail", "flight"] as const;
export type TransportEvidenceCategory =
  (typeof transportEvidenceCategories)[number];

export const transportEvidenceChannels = [
  "12306",
  "airline",
  "other",
] as const;
export type TransportEvidenceChannel =
  (typeof transportEvidenceChannels)[number];

export const transportEvidenceSelectionStatuses = [
  "pending_extraction",
  "extraction_failed",
  "pending_confirmation",
  "confirmed",
  "member_selected",
  "organizer_selected",
  "not_selected",
  "cancelled",
] as const;
export type TransportEvidenceSelectionStatus =
  (typeof transportEvidenceSelectionStatuses)[number];

export const transportEvidenceBookingStatuses = [
  "unbooked",
  "self_booked",
] as const;
export type TransportEvidenceBookingStatus =
  (typeof transportEvidenceBookingStatuses)[number];

export const transportPriceVisibilities = [
  "public_reference",
  "private_personal",
] as const;
export type TransportPriceVisibility =
  (typeof transportPriceVisibilities)[number];

export type UserTransportEvidence = {
  id: string;
  tripId: string;
  planId: string | null;
  uploadedByMemberId: string;
  direction: TransportEvidenceDirection;
  scope: TransportEvidenceScope;
  applicableMemberIds: string[];
  category: TransportEvidenceCategory;
  channel: TransportEvidenceChannel;
  serviceNumber: string;
  originName: string;
  destinationName: string;
  departAt: string;
  arriveAt: string;
  dateInferred: boolean;
  uncertainFields: string[];
  durationMinutes: number | null;
  passengerCount: number | null;
  priceCents: number | null;
  priceVisibility: TransportPriceVisibility;
  seatClass: string | null;
  baggage: string | null;
  transferInfo: string | null;
  source: "user_screenshot" | "ticket_sms";
  dataConfidence:
    | "unconfirmed_screenshot"
    | "user_confirmed_screenshot";
  selectionStatus: TransportEvidenceSelectionStatus;
  bookingStatus: TransportEvidenceBookingStatus;
  extractionConfidence: number;
  uploadedAt: string;
  userConfirmedAt: string | null;
};

export const costScopes = ["shared", "branch", "personal"] as const;

export type CostScope = (typeof costScopes)[number];

export type TripSummary = {
  id: string;
  title: string;
  origin: string;
  destination: string | null;
  destinationPreference: string | null;
  expectedMemberCount: number;
  startAt: string;
  endAt: string;
  status: TripStatus;
  isDemo: boolean;
  shareToken: string;
  createdAt: string;
  updatedAt: string;
};

export type MemberSummary = {
  id: string;
  tripId: string;
  name: string;
  role: MemberRole;
  budgetStatus: BudgetStatus;
  ageBand?: MemberAgeBand;
  maxBudgetCents?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type PublicMemberSummary = Pick<
  MemberSummary,
  "id" | "name" | "role" | "budgetStatus"
> & {
  ageBand?: MemberAgeBand;
};

export type SignalEvidence = {
  sourceId: string;
  messageId?: string;
  quote: string;
  sentAt?: string;
  imageRegion?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  imageRegionScope?: "exact_bbox" | "estimated_bbox" | "full_image";
  bubbleSide?: "left" | "right" | "header" | "unknown";
};

export type SignalSource = {
  type: SignalSourceType;
  label: string;
  quote?: string;
  sourceId?: string;
  imageRegion?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  imageRegionScope?: "exact_bbox" | "estimated_bbox" | "full_image";
};

export type MemberSignal = {
  id: string;
  memberId: string | null;
  kind: SignalKind;
  polarity?: "positive" | "negative" | "neutral";
  hardness: ConstraintHardness;
  status: SignalStatus;
  confidence?: number;
  content: string;
  source: SignalSource;
  evidence?: SignalEvidence[];
  updatedAt?: string;
};

export type ConsensusConflict = {
  id: string;
  severity: ConflictSeverity;
  detectedBy?: "rule" | "model";
  reasonCode?: string;
  title: string;
  description: string;
  memberIds: string[];
  signalIds?: string[];
  resolutionStatus: ConflictResolutionStatus;
  confirmedByMemberIds: string[];
  declinedByMemberIds: string[];
};

export type UnknownItem = {
  id: string;
  question: string;
  affectedMemberIds: string[];
};

export type ConsensusCard = {
  agreed: string[];
  agreedItems?: Array<{
    text: string;
    memberIds: string[];
  }>;
  conflicts: ConsensusConflict[];
  unknowns: UnknownItem[];
};

export type TripLodging = {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  updatedAt: string;
  updatedByMemberId: string;
};

export const participationModes = [
  "active",
  "follow_group",
  "delegated",
] as const;

export type ParticipationMode = (typeof participationModes)[number];

export const decisionDomains = ["casual", "low_sensitive", "sensitive"] as const;

export type DecisionDomain = (typeof decisionDomains)[number];

export const decisionCategories = [
  "dining",
  "seating",
  "spot_order",
  "money",
  "privacy",
] as const;

export type DecisionCategory = (typeof decisionCategories)[number];

export const decisionResponseStances = ["adopt", "veto"] as const;

export type DecisionResponseStance = (typeof decisionResponseStances)[number];

export type MemberGovernancePreference = {
  memberId: string;
  participationMode: ParticipationMode;
  proxyMemberId: string | null;
  updatedAt: string;
};

export type QuickDecisionResponse = {
  memberId: string;
  stance: DecisionResponseStance;
  reason: string | null;
  actedByMemberId: string;
  isProxy: boolean;
  updatedAt: string;
};

export type QuickDecisionItem = {
  id: string;
  title: string;
  proposal: string;
  category: DecisionCategory;
  domain: DecisionDomain;
  estimatedDeltaCents?: number | null;
  involvesPrivacy?: boolean;
  urgencyStage?: "pre_trip" | "L1" | "L2" | "L3" | "L4";
  autoApproveAt?: string | null;
  anonymouslyEscalated?: boolean;
  escalationNotice?: string | null;
  createdByMemberId: string;
  targetMemberIds: string[];
  status: "open" | "adopted" | "canceled";
  responses: QuickDecisionResponse[];
  createdAt: string;
  updatedAt: string;
};

export type PlanVoteProxyMeta = {
  actedByMemberId: string;
  updatedAt: string;
};

export type PendingBranchRecord = {
  memberId: string;
  isolatedAt: string;
  isolatedByMemberId: string;
  reason: string;
};

export type ConflictSoftenRecord = {
  conflictId: string;
  memberId: string;
  softenedAt: string;
  reason: string | null;
};

export type TripGovernanceState = {
  recommendedPlanId: string | null;
  memberPreferences: Record<string, MemberGovernancePreference>;
  quickDecisions: QuickDecisionItem[];
  planVoteProxies?: Record<string, Record<string, PlanVoteProxyMeta>>;
  cumulativeAutoApprovedCentsByMember?: Record<string, number>;
  pendingBranchMemberIds?: string[];
  pendingBranchRecords?: PendingBranchRecord[];
  conflictSoftenRecords?: ConflictSoftenRecord[];
};

export type TripWorkspace = {
  trip: {
    id: string;
    title: string;
    origin: string;
    destinationPreference: string | null;
    expectedMemberCount: number;
    startAt: string;
    endAt: string;
    status: TripStatus;
    isDemo: boolean;
  };
  members: PublicMemberSummary[];
  signals: MemberSignal[];
  consensus: ConsensusCard;
  lodging?: TripLodging | null;
  governance?: TripGovernanceState;
  nextPage: string;
};

export type MemberCostEstimate = {
  memberId: string;
  estimatedCostCents: number;
  budgetStatus: BudgetStatus;
};

export type PlanSummary = {
  id: string;
  type: PlanType;
  title: string;
  destination: string;
  summary: string;
  estimatedTotalCostCents: number;
  estimatedLocalTransportCostCents?: number;
  estimatedPerPersonRangeCents: {
    min: number;
    max: number;
  };
  memberCosts: MemberCostEstimate[];
  durationText: string;
  hardConstraintStatus: HardConstraintStatus;
  blockingConflictIds: string[];
  dataConfidence: DataConfidence;
  highlights: string[];
  tradeoffs: string[];
  risks: string[];
  unknowns: string[];
  visitOrder?: string[];
  score?: {
    hardViolationPenalty: number;
    budgetFitScore: number;
    preferenceFitScore: number;
    minorityPenalty: number;
    riskPenalty: number;
    totalScore: number;
  };
  recommendationRank?: number;
};

export type TravelSegment = {
  id: string;
  startAt: string;
  endAt: string;
  title: string;
  location: string;
  participantIds: string[];
  /** [经度, 纬度]。旧版本定稿数据可能没有该字段，展示层会按地址补齐。 */
  coordinates?: [number, number];
  coordSystem?: "gcj02" | "bd09";
  status:
    | "planned"
    | "confirmed"
    | "completed"
    | "canceled"
    | "delayed"
    | "replaced";
};

export type TravelBranch = {
  id: string;
  kind:
    | "return_transport"
    | "outbound_transport"
    | "local_transport"
    | "stay"
    | "activity";
  title: string;
  participantIds: string[];
  startAt: string;
  endAt: string;
  detail: string;
  status:
    | "planned"
    | "confirmed"
    | "completed"
    | "canceled"
    | "delayed"
    | "replaced";
};

export type CostItem = {
  id: string;
  title: string;
  category?: string;
  amountCents: number;
  scope: CostScope;
  participantIds: string[];
  payerId?: string;
  source: DataConfidence;
  status?: "estimated" | "confirmed" | "paid";
  createdAt?: string;
  updatedAt?: string;
  quotedAt?: string;
  bookingUrl?: string;
  provenance?: {
    sourceKind: string;
    observedAt: string;
    requiresUserRecheck: boolean;
    recheckReason?: string;
    deepLinkUrl?: string;
  };
};

export type MemberCostTotal = {
  memberId: string;
  costCents: number;
};

export type MemberBudgetView = {
  memberId: string;
  maxBudgetCents: number | null;
  sharedCents: number | null;
  branchCents: number | null;
  personalCents: number | null;
  totalCents: number | null;
  withinBudget: boolean;
  budgetRiskStatus: BudgetStatus;
  isRedactedForViewer: boolean;
};

export type SettlementMemberBalance = {
  memberId: string;
  paidCents: number;
  owedCents: number;
  netCents: number;
};

export type SettlementTransfer = {
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
};

export type CostSettlementSummary = {
  settledTotalCents: number;
  settledItemCount: number;
  unsettledItemCount: number;
  memberBalances: SettlementMemberBalance[];
  transfers: SettlementTransfer[];
};

export type TripTaskItem = {
  id: string;
  title: string;
  category?: "gear" | "booking" | "ticket" | "other";
  ownerMemberId: string | null;
  dueAt: string;
  status: "todo" | "in_progress" | "done";
  updatedAt: string;
};

export type PlanVersionWithSnapshot = {
  id: string;
  planId: string;
  version: number;
  status: string;
  publishedByMemberId: string;
  publishedAt: string;
  snapshot?: FinalTripPlan;
};

export type TeamAnonymousBudgetWarning = {
  severity: "safe" | "at_risk" | "over";
  hasOverBudget: boolean;
  hasAtRisk: boolean;
  message: string;
};

export type CostLedgerResponse = {
  tripId: string;
  isDemo: boolean;
  items: CostItem[];
  teamTotalCents: number;
  memberBudgets: MemberBudgetView[];
  overBudgetMemberIds: string[];
  teamBudgetWarning?: TeamAnonymousBudgetWarning;
  settlement?: CostSettlementSummary;
  settledTransferKeys?: string[];
};

export type CreateCostInput = {
  title: string;
  category?: string;
  amountCents: number;
  scope: CostScope;
  participantIds: string[];
  payerId?: string;
  source?: DataConfidence;
  status?: "estimated" | "confirmed" | "paid";
};

export type UpdateCostInput = Partial<CreateCostInput>;

export type CostMutationResult = {
  item: CostItem;
  ledger: CostLedgerResponse;
};

export const changeStatuses = [
  "pending",
  "partially_confirmed",
  "confirmed",
  "declined",
  "published",
] as const;

export type ChangeStatus = (typeof changeStatuses)[number];

export type ChangeConfirmationView = {
  memberId: string;
  optionId: string;
  decision: "accept" | "decline";
  comment: string | null;
  updatedAt: string;
};

export type ChangeRecordView = {
  id: string;
  tripId: string;
  planId: string;
  baseVersion: number;
  event: ChangeEvent;
  proposal: LiveChangeProposal;
  status: ChangeStatus;
  selectedOptionId: string | null;
  publishedVersion: number | null;
  createdByMemberId: string;
  generation?: {
    providerMode: "live" | "mock-fallback";
    model?: string;
    usedFallback: boolean;
    reason?: string;
  };
  confirmations: ChangeConfirmationView[];
  createdAt: string;
  updatedAt: string;
};

export type AppNotification = {
  id: string;
  tripId: string;
  memberId: string;
  changeId: string | null;
  kind: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
};

export type FinalTripPlan = {
  tripId: string;
  planId: string;
  title: string;
  status: TripStatus;
  version: number;
  isDemo: boolean;
  dataConfidence?: DataConfidence;
  sharedSegments: TravelSegment[];
  branches: TravelBranch[];
  costItems: CostItem[];
  totals: {
    teamTotalCents: number;
    memberTotals: MemberCostTotal[];
  };
  risks: Array<{
    id: string;
    severity: "low" | "medium" | "high";
    title: string;
    description: string;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    ownerMemberId: string;
    dueAt: string;
    status: "todo" | "in_progress" | "done" | "canceled";
  }>;
};

export type SharedState = {
  currentPlanId: string | null;
  currentVersion: number;
  publishedByMemberId: string | null;
  publishedAt: string | null;
  lastUpdatedAt: string;
  pendingConflictMemberIds: string[];
  unresolvedBlockingConflictIds: string[];
};

export type TripWorkspaceV04 = TripWorkspace & {
  sharedState: SharedState;
};

export type InvitePreview = {
  tripId: string;
  title: string;
  startAt: string;
  endAt: string;
  organizerName: string;
  isDemo: boolean;
};

export type OrganizerInviteLink = {
  tripId: string;
  shareToken: string;
  invitePath: string | null;
  expiresAt: string | null;
  status: "active" | "expired" | "revoked";
  isDemo: false;
};

export type JoinTripInput = {
  shareToken: string;
  name: string;
  age?: number;
};

export type MemberSession = {
  memberId: string;
  name: string;
  role: MemberRole;
  budgetStatus: BudgetStatus;
};

export type PublishPlanInput = {
  selectedByMemberId: string;
  userConfirmed: boolean;
  baseVersion: number;
};

export const planVoteStances = [
  "love",
  "acceptable",
  "reluctant",
  "reject",
] as const;

export type PlanVoteStance = (typeof planVoteStances)[number];

export type PlanVoteItem = {
  memberId: string;
  stance: PlanVoteStance;
  comment: string | null;
  actedByMemberId?: string;
  isProxy?: boolean;
  updatedAt: string;
};

export type PlanVoteSummary = {
  planId: string;
  counts: Record<PlanVoteStance, number>;
  votes: PlanVoteItem[];
  myVote: PlanVoteItem | null;
};

export type MyTripListItem = {
  tripId: string;
  title: string;
  origin: string;
  destinationPreference: string | null;
  startAt: string;
  endAt: string;
  status: TripStatus;
  memberCount: number;
  currentVersion: number;
  updatedAt: string;
  myMemberId: string;
  myMemberName: string;
  myRole: MemberRole;
  nextPage: string;
};

export type MyTripListResponse = {
  isDemo: boolean;
  trips: MyTripListItem[];
};

export type PlanFairRankingView = {
  orderedPlanIds: string[];
  rankByPlanId: Record<string, number>;
  recommendedOrderText: string;
  viewMode: "duo_direct" | "group_anonymous";
  needsCompromiseRegeneration: boolean;
  anonymizedIssueSummary: string[];
};

export type PlanList = {
  tripId: string;
  isDemo: boolean;
  plans: PlanSummary[];
  nextPageAfterSelection: string;
  votesByPlanId?: Record<string, PlanVoteSummary>;
  fairRanking?: PlanFairRankingView;
};

export type SignalAction = "confirm" | "edit" | "reject";

export type UpdateSignalInput = {
  action: SignalAction;
  content?: string;
  hardness?: ConstraintHardness;
  reason?: string;
};

export type ConflictDecision = "accept" | "decline";

export type ConfirmConflictInput = {
  memberId: string;
  decision: ConflictDecision;
  comment?: string;
};

export type ApiSuccess<T> = {
  data: T;
  meta: {
    requestId: string;
    updatedAt: string;
  };
};

export type ApiError = {
  error: {
    code: string;
    message: string;
    field?: string;
  };
};
