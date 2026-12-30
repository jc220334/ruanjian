-- Enable pgvector extension for hybrid semantic RAG retrieval
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "maskedContact" TEXT,
    "passwordHash" TEXT,
    "standingPreferencesJson" TEXT NOT NULL DEFAULT '{}',
    "role" TEXT NOT NULL DEFAULT 'user',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "unionId" TEXT,
    "metadataJson" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationCode" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "targetHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalMcpToken" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "scopesJson" TEXT NOT NULL DEFAULT '[]',
    "allowedTripIdsJson" TEXT NOT NULL DEFAULT '[]',
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalMcpToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripRecipe" (
    "id" TEXT NOT NULL,
    "sourceTripId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "title" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "minPerPersonCents" INTEGER NOT NULL DEFAULT 0,
    "maxPerPersonCents" INTEGER NOT NULL DEFAULT 0,
    "payloadJson" TEXT NOT NULL,
    "forkCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TripRecipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT,
    "destinationPreference" TEXT,
    "expectedMemberCount" INTEGER NOT NULL DEFAULT 1,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "shareToken" TEXT NOT NULL,
    "shareTokenCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shareTokenExpiresAt" TIMESTAMP(3),
    "shareTokenRevokedAt" TIMESTAMP(3),
    "currentVersion" INTEGER NOT NULL DEFAULT 0,
    "currentPlanId" TEXT,
    "publishedByMemberId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "workspaceJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CanvasDocument" (
    "tripId" TEXT NOT NULL,
    "state" BYTEA NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedByMemberId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CanvasDocument_pkey" PRIMARY KEY ("tripId")
);

-- CreateTable
CREATE TABLE "PrivateTripProfile" (
    "tripId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "dataJson" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrivateTripProfile_pkey" PRIMARY KEY ("tripId","memberId")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "age" INTEGER,
    "maxBudget" INTEGER,
    "recoveryCodeHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberSession" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "finalPayloadJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanVote" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "stance" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanVersion" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "snapshotJson" TEXT NOT NULL,
    "publishedByMemberId" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConflictConfirmation" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "conflictId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConflictConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiRunRecord" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "providerMode" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "toolCallsJson" TEXT NOT NULL,
    "blockedToolCallsJson" TEXT NOT NULL,
    "validation" TEXT NOT NULL,
    "validationErrorsJson" TEXT NOT NULL,
    "outputConfidence" TEXT NOT NULL,
    "usedFallback" BOOLEAN NOT NULL DEFAULT false,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiRunRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MapQuotaCounter" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MapQuotaCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MapCacheEntry" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "valueJson" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "staleUntil" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MapCacheEntry_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "UploadedAsset" (
    "id" TEXT NOT NULL,
    "tripId" TEXT,
    "uploadedByMemberId" TEXT,
    "uploadedByUserId" TEXT,
    "bucket" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL DEFAULT 0,
    "sha256" TEXT NOT NULL DEFAULT '',
    "purpose" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RideQuoteRecord" (
    "id" TEXT NOT NULL,
    "tripId" TEXT,
    "provider" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "bookingUrl" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RideQuoteRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RideOrderRecord" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RideOrderRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeDocumentRecord" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "region" TEXT,
    "attractionName" TEXT,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "themesJson" TEXT NOT NULL DEFAULT '[]',
    "tipsJson" TEXT NOT NULL DEFAULT '[]',
    "risksJson" TEXT NOT NULL DEFAULT '[]',
    "openingHours" TEXT,
    "closedWeekdaysJson" TEXT,
    "reservationHint" TEXT,
    "rainFriendly" BOOLEAN NOT NULL DEFAULT false,
    "indoorAlternative" BOOLEAN NOT NULL DEFAULT false,
    "sourceTitle" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "checkedAt" TEXT NOT NULL,
    "confidence" TEXT NOT NULL,
    "embeddingModel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeDocumentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackgroundJob" (
    "id" TEXT NOT NULL,
    "queueName" TEXT NOT NULL,
    "bullJobId" TEXT,
    "tripId" TEXT,
    "memberId" TEXT,
    "userId" TEXT,
    "idempotencyKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "inputJson" TEXT NOT NULL,
    "resultJson" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BackgroundJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserTransportEvidence" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "planId" TEXT,
    "uploadedByMemberId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "applicableMemberIdsJson" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "serviceNumber" TEXT NOT NULL,
    "originName" TEXT NOT NULL,
    "destinationName" TEXT NOT NULL,
    "departAt" TIMESTAMP(3) NOT NULL,
    "arriveAt" TIMESTAMP(3) NOT NULL,
    "dateInferred" BOOLEAN NOT NULL DEFAULT false,
    "uncertainFieldsJson" TEXT NOT NULL DEFAULT '[]',
    "durationMinutes" INTEGER,
    "passengerCount" INTEGER,
    "priceCents" INTEGER,
    "priceVisibility" TEXT NOT NULL,
    "seatClass" TEXT,
    "baggage" TEXT,
    "transferInfo" TEXT,
    "source" TEXT NOT NULL DEFAULT 'user_screenshot',
    "dataConfidence" TEXT NOT NULL DEFAULT 'unconfirmed_screenshot',
    "selectionStatus" TEXT NOT NULL DEFAULT 'pending_confirmation',
    "bookingStatus" TEXT NOT NULL DEFAULT 'unbooked',
    "extractionConfidence" DOUBLE PRECISION NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userConfirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserTransportEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostItem" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "amountCents" INTEGER NOT NULL,
    "scope" TEXT NOT NULL,
    "participantIdsJson" TEXT NOT NULL,
    "payerId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'mock',
    "status" TEXT NOT NULL DEFAULT 'estimated',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeEventRecord" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "baseVersion" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "urgency" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "impactedSegmentIdsJson" TEXT NOT NULL,
    "impactedBranchIdsJson" TEXT NOT NULL,
    "impactedMemberIdsJson" TEXT NOT NULL,
    "proposalJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "selectedOptionId" TEXT,
    "publishedVersion" INTEGER,
    "createdByMemberId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeEventRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeConfirmation" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "changeId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeConfirmation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "changeId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserIdentity_userId_idx" ON "UserIdentity"("userId");

-- CreateIndex
CREATE INDEX "UserIdentity_unionId_idx" ON "UserIdentity"("unionId");

-- CreateIndex
CREATE UNIQUE INDEX "UserIdentity_provider_providerAccountId_key" ON "UserIdentity"("provider", "providerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountSession_tokenHash_key" ON "AccountSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AccountSession_userId_idx" ON "AccountSession"("userId");

-- CreateIndex
CREATE INDEX "AccountSession_expiresAt_idx" ON "AccountSession"("expiresAt");

-- CreateIndex
CREATE INDEX "VerificationCode_channel_targetHash_purpose_createdAt_idx" ON "VerificationCode"("channel", "targetHash", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationCode_expiresAt_idx" ON "VerificationCode"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "PersonalMcpToken_tokenHash_key" ON "PersonalMcpToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PersonalMcpToken_accountId_idx" ON "PersonalMcpToken"("accountId");

-- CreateIndex
CREATE INDEX "TripRecipe_destination_createdAt_idx" ON "TripRecipe"("destination", "createdAt");

-- CreateIndex
CREATE INDEX "TripRecipe_authorUserId_idx" ON "TripRecipe"("authorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_shareToken_key" ON "Trip"("shareToken");

-- CreateIndex
CREATE INDEX "Trip_createdAt_idx" ON "Trip"("createdAt");

-- CreateIndex
CREATE INDEX "Member_tripId_idx" ON "Member"("tripId");

-- CreateIndex
CREATE INDEX "Member_userId_idx" ON "Member"("userId");

-- CreateIndex
CREATE INDEX "Member_tripId_recoveryCodeHash_idx" ON "Member"("tripId", "recoveryCodeHash");

-- CreateIndex
CREATE UNIQUE INDEX "MemberSession_tokenHash_key" ON "MemberSession"("tokenHash");

-- CreateIndex
CREATE INDEX "MemberSession_memberId_idx" ON "MemberSession"("memberId");

-- CreateIndex
CREATE INDEX "MemberSession_expiresAt_idx" ON "MemberSession"("expiresAt");

-- CreateIndex
CREATE INDEX "Plan_tripId_idx" ON "Plan"("tripId");

-- CreateIndex
CREATE INDEX "PlanVote_tripId_planId_idx" ON "PlanVote"("tripId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanVote_planId_memberId_key" ON "PlanVote"("planId", "memberId");

-- CreateIndex
CREATE INDEX "PlanVersion_tripId_status_idx" ON "PlanVersion"("tripId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlanVersion_tripId_version_key" ON "PlanVersion"("tripId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ConflictConfirmation_tripId_conflictId_memberId_key" ON "ConflictConfirmation"("tripId", "conflictId", "memberId");

-- CreateIndex
CREATE INDEX "AiRunRecord_tripId_createdAt_idx" ON "AiRunRecord"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "MapQuotaCounter_dayKey_idx" ON "MapQuotaCounter"("dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "MapQuotaCounter_scopeKey_dayKey_key" ON "MapQuotaCounter"("scopeKey", "dayKey");

-- CreateIndex
CREATE INDEX "MapCacheEntry_kind_expiresAt_idx" ON "MapCacheEntry"("kind", "expiresAt");

-- CreateIndex
CREATE INDEX "MapCacheEntry_staleUntil_idx" ON "MapCacheEntry"("staleUntil");

-- CreateIndex
CREATE UNIQUE INDEX "UploadedAsset_objectKey_key" ON "UploadedAsset"("objectKey");

-- CreateIndex
CREATE INDEX "UploadedAsset_tripId_purpose_idx" ON "UploadedAsset"("tripId", "purpose");

-- CreateIndex
CREATE INDEX "UploadedAsset_expiresAt_deletedAt_idx" ON "UploadedAsset"("expiresAt", "deletedAt");

-- CreateIndex
CREATE INDEX "RideQuoteRecord_tripId_expiresAt_idx" ON "RideQuoteRecord"("tripId", "expiresAt");

-- CreateIndex
CREATE INDEX "RideQuoteRecord_expiresAt_idx" ON "RideQuoteRecord"("expiresAt");

-- CreateIndex
CREATE INDEX "RideOrderRecord_tripId_status_idx" ON "RideOrderRecord"("tripId", "status");

-- CreateIndex
CREATE INDEX "RideOrderRecord_quoteId_idx" ON "RideOrderRecord"("quoteId");

-- CreateIndex
CREATE INDEX "KnowledgeDocumentRecord_city_kind_idx" ON "KnowledgeDocumentRecord"("city", "kind");

-- CreateIndex
CREATE INDEX "KnowledgeDocumentRecord_rainFriendly_idx" ON "KnowledgeDocumentRecord"("rainFriendly");

-- CreateIndex
CREATE UNIQUE INDEX "BackgroundJob_idempotencyKey_key" ON "BackgroundJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "BackgroundJob_queueName_status_createdAt_idx" ON "BackgroundJob"("queueName", "status", "createdAt");

-- CreateIndex
CREATE INDEX "BackgroundJob_tripId_createdAt_idx" ON "BackgroundJob"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "UserTransportEvidence_tripId_direction_selectionStatus_idx" ON "UserTransportEvidence"("tripId", "direction", "selectionStatus");

-- CreateIndex
CREATE INDEX "UserTransportEvidence_uploadedByMemberId_createdAt_idx" ON "UserTransportEvidence"("uploadedByMemberId", "createdAt");

-- CreateIndex
CREATE INDEX "CostItem_tripId_scope_idx" ON "CostItem"("tripId", "scope");

-- CreateIndex
CREATE INDEX "CostItem_tripId_createdAt_idx" ON "CostItem"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeEventRecord_tripId_createdAt_idx" ON "ChangeEventRecord"("tripId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeEventRecord_tripId_status_idx" ON "ChangeEventRecord"("tripId", "status");

-- CreateIndex
CREATE INDEX "ChangeConfirmation_tripId_changeId_idx" ON "ChangeConfirmation"("tripId", "changeId");

-- CreateIndex
CREATE UNIQUE INDEX "ChangeConfirmation_changeId_memberId_key" ON "ChangeConfirmation"("changeId", "memberId");

-- CreateIndex
CREATE INDEX "Notification_tripId_memberId_createdAt_idx" ON "Notification"("tripId", "memberId", "createdAt");

-- AddForeignKey
ALTER TABLE "UserIdentity" ADD CONSTRAINT "UserIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountSession" ADD CONSTRAINT "AccountSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalMcpToken" ADD CONSTRAINT "PersonalMcpToken_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripRecipe" ADD CONSTRAINT "TripRecipe_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CanvasDocument" ADD CONSTRAINT "CanvasDocument_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivateTripProfile" ADD CONSTRAINT "PrivateTripProfile_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberSession" ADD CONSTRAINT "MemberSession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVote" ADD CONSTRAINT "PlanVote_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVote" ADD CONSTRAINT "PlanVote_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVote" ADD CONSTRAINT "PlanVote_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConflictConfirmation" ADD CONSTRAINT "ConflictConfirmation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UploadedAsset" ADD CONSTRAINT "UploadedAsset_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RideQuoteRecord" ADD CONSTRAINT "RideQuoteRecord_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RideOrderRecord" ADD CONSTRAINT "RideOrderRecord_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BackgroundJob" ADD CONSTRAINT "BackgroundJob_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BackgroundJob" ADD CONSTRAINT "BackgroundJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserTransportEvidence" ADD CONSTRAINT "UserTransportEvidence_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserTransportEvidence" ADD CONSTRAINT "UserTransportEvidence_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserTransportEvidence" ADD CONSTRAINT "UserTransportEvidence_uploadedByMemberId_fkey" FOREIGN KEY ("uploadedByMemberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostItem" ADD CONSTRAINT "CostItem_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeEventRecord" ADD CONSTRAINT "ChangeEventRecord_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeConfirmation" ADD CONSTRAINT "ChangeConfirmation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeConfirmation" ADD CONSTRAINT "ChangeConfirmation_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "ChangeEventRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Add pgvector embedding column and HNSW cosine index for KnowledgeDocumentRecord
ALTER TABLE "KnowledgeDocumentRecord" ADD COLUMN IF NOT EXISTS "embedding" vector(1536);
CREATE INDEX IF NOT EXISTS "KnowledgeDocumentRecord_embedding_hnsw_idx"
  ON "KnowledgeDocumentRecord" USING hnsw ("embedding" vector_cosine_ops);
