import { describe, expect, it } from "vitest";

import {
  buildAiToolJsonSchemas,
  buildCoreJsonSchemas,
  CreateRideOrderDraftInputSchema,
  CreateTripInputSchema,
  DEMO_CREATE_TRIP_INPUT,
  DEMO_FINAL_PLAN_CONTRACT,
  DEMO_PLANS_RESPONSE_DATA,
  DEMO_RAIN_CHANGE_EVENT,
  DEMO_RAIN_CHANGE_PROPOSAL,
  DEMO_WORKSPACE_DATA,
  ExtractedGroupSignalSchema,
  LiveChangeProposalSchema,
  PlansResponseDataSchema,
  RideOrderSchema,
  RideQuoteSchema,
  SignalPatchInputSchema,
  ToolQuoteAttributionSchema,
  TripPlanSchema,
  WorkspaceResponseDataSchema,
} from "../../ai";
import {
  DEMO_TRIP_PATH,
  demoFinalPlans,
  demoPlans,
  demoWorkspace,
} from "../../lib/mock-data/five-person-trip";

describe("Role A Zod Schemas & JSON Schema Generation (A-001 / A-002)", () => {
  it("validates canonical demo-five-person API contract payloads", () => {
    expect(CreateTripInputSchema.safeParse(DEMO_CREATE_TRIP_INPUT).success).toBe(
      true,
    );
    expect(
      WorkspaceResponseDataSchema.safeParse(DEMO_WORKSPACE_DATA).success,
    ).toBe(true);
    expect(
      PlansResponseDataSchema.safeParse(DEMO_PLANS_RESPONSE_DATA).success,
    ).toBe(true);
    expect(TripPlanSchema.safeParse(DEMO_FINAL_PLAN_CONTRACT).success).toBe(
      true,
    );
    expect(
      LiveChangeProposalSchema.safeParse(DEMO_RAIN_CHANGE_PROPOSAL).success,
    ).toBe(true);
    expect(DEMO_RAIN_CHANGE_EVENT.tripId).toBe("demo-five-person");
  });

  it("enforces ISO 8601 timezone offsets and valid date ordering", () => {
    const naiveTimestamp = CreateTripInputSchema.safeParse({
      ...DEMO_CREATE_TRIP_INPUT,
      startAt: "2026-12-05T14:00:00",
    });
    expect(naiveTimestamp.success).toBe(false);

    const reversedDates = CreateTripInputSchema.safeParse({
      ...DEMO_CREATE_TRIP_INPUT,
      startAt: "2026-12-06T20:00:00+08:00",
      endAt: "2026-12-05T14:00:00+08:00",
    });
    expect(reversedDates.success).toBe(false);
    if (!reversedDates.success) {
      expect(reversedDates.error.issues[0]?.path).toContain("endAt");
    }
  });

  it("supports imageRegion bbox or full_image provenance on screenshots, and requires imageRegion on ocr signals", () => {
    const missingRegion = ExtractedGroupSignalSchema.safeParse({
      type: "hard_constraint",
      memberId: "member-b",
      memberName: "小王",
      content: "周日20:00前到家",
      polarity: "negative",
      hardness: "hard",
      status: "pending",
      confidence: 0.94,
      sourceType: "screenshot",
      evidence: [
        {
          sourceId: "src-img-001",
          quote: "晚8点前到家",
        },
      ],
    });
    expect(missingRegion.success).toBe(false);

    const fullImageScreenshot = ExtractedGroupSignalSchema.safeParse({
      type: "hard_constraint",
      memberId: "member-b",
      memberName: "小王",
      content: "周日20:00前到家",
      polarity: "negative",
      hardness: "hard",
      status: "pending",
      confidence: 0.94,
      sourceType: "screenshot",
      evidence: [
        {
          sourceId: "src-img-001",
          quote: "晚8点前到家",
          imageRegionScope: "full_image",
        },
      ],
    });
    expect(fullImageScreenshot.success).toBe(true);

    const ocrWithoutBbox = ExtractedGroupSignalSchema.safeParse({
      type: "hard_constraint",
      memberId: "member-b",
      memberName: "小王",
      content: "周日20:00前到家",
      polarity: "negative",
      hardness: "hard",
      status: "pending",
      confidence: 0.94,
      sourceType: "ocr",
      evidence: [
        {
          sourceId: "src-img-001",
          quote: "晚8点前到家",
          imageRegionScope: "full_image",
        },
      ],
    });
    expect(ocrWithoutBbox.success).toBe(false);

    const withRegion = ExtractedGroupSignalSchema.safeParse({
      type: "hard_constraint",
      memberId: "member-b",
      memberName: "小王",
      content: "周日20:00前到家",
      polarity: "negative",
      hardness: "hard",
      status: "pending",
      confidence: 0.94,
      sourceType: "ocr",
      evidence: [
        {
          sourceId: "src-img-001",
          quote: "晚8点前到家",
          imageRegion: { x: 10, y: 20, width: 300, height: 80 },
        },
      ],
    });
    expect(withRegion.success).toBe(true);
  });

  it("rejects mismatched team total vs cost items or member totals", () => {
    const badTotals = TripPlanSchema.safeParse({
      ...DEMO_FINAL_PLAN_CONTRACT,
      totals: {
        ...DEMO_FINAL_PLAN_CONTRACT.totals,
        teamTotalCents: 199000,
      },
    });
    expect(badTotals.success).toBe(false);
  });

  it("validates signal patch discriminated union and ride order confirmation invariants", () => {
    expect(SignalPatchInputSchema.safeParse({ action: "confirm" }).success).toBe(
      true,
    );
    expect(
      SignalPatchInputSchema.safeParse({
        action: "edit",
        content: "周日20:30前到家",
        hardness: "hard",
      }).success,
    ).toBe(true);
    expect(
      SignalPatchInputSchema.safeParse({
        action: "reject",
        reason: "误提取",
      }).success,
    ).toBe(true);

    const overloadedRide = RideOrderSchema.safeParse({
      orderId: "ride-001",
      quoteId: "quote-001",
      provider: "mock-ride",
      vehicleType: "普通五座车",
      maxPassengers: 4,
      passengerIds: ["m1", "m2", "m3", "m4", "m5"],
      estimatedPriceCents: 3200,
      status: "draft",
      confidence: "mock",
    });
    expect(overloadedRide.success).toBe(false);

    const unconfirmedMatchingRide = RideOrderSchema.safeParse({
      orderId: "ride-002",
      quoteId: "quote-002",
      provider: "mock-ride",
      vehicleType: "七座商务车",
      maxPassengers: 6,
      passengerIds: ["m1", "m2", "m3", "m4", "m5"],
      estimatedPriceCents: 6000,
      status: "matching",
      confidence: "mock",
    });
    expect(unconfirmedMatchingRide.success).toBe(false);
  });

  it("exports valid JSON Schemas for all 12 core domain models and callable AI tools", () => {
    const coreSchemas = buildCoreJsonSchemas();
    expect(Object.keys(coreSchemas)).toEqual(
      expect.arrayContaining([
        "TripBrief",
        "ConstraintCard",
        "GroupSignal",
        "DestinationCandidate",
        "TravelBranch",
        "CostItem",
        "TripPlan",
        "LivePlan",
        "ChangeEvent",
        "RideQuote",
        "RideOrder",
        "Task",
        "ExtractedGroupSignal",
        "AiRun",
      ]),
    );
    for (const schema of Object.values(coreSchemas)) {
      expect(schema).toBeTypeOf("object");
    }

    expect(
      RideQuoteSchema.safeParse({
        provider: "mock-ride",
        vehicleType: "七座商务车",
        maxPassengers: 6,
        estimatedPriceCents: 7200,
        currency: "CNY",
        estimatedDurationMinutes: 18,
        availability: "available",
        quotedAt: "2026-12-06T12:00:00+08:00",
        quoteExpiresAt: "2026-12-06T12:05:00+08:00",
        quoteSource: "mock",
        confidence: "mock",
      }).success,
    ).toBe(true);

    // Mismatched quoteSource vs confidence or missing quotedAt fails
    expect(
      RideQuoteSchema.safeParse({
        provider: "mock-ride",
        vehicleType: "七座商务车",
        maxPassengers: 6,
        estimatedPriceCents: 7200,
        currency: "CNY",
        estimatedDurationMinutes: 18,
        availability: "available",
        quotedAt: "2026-12-06T12:00:00+08:00",
        quoteSource: "live",
        confidence: "mock",
      }).success,
    ).toBe(false);

    // Confirmed ride order requires token, userConfirmedPriceCents, and confirmedAt
    expect(
      RideOrderSchema.safeParse({
        orderId: "ride-003",
        quoteId: "quote-003",
        provider: "mock-ride",
        vehicleType: "七座商务车",
        maxPassengers: 6,
        passengerIds: ["member-a", "member-b"],
        estimatedPriceCents: 7200,
        userConfirmedPriceCents: 7200,
        finalSettledPriceCents: null,
        status: "confirmed",
        userConfirmationToken: "signed-token",
        confirmedAt: "2026-12-06T12:01:00+08:00",
        confidence: "mock",
      }).success,
    ).toBe(true);

    expect(
      RideOrderSchema.safeParse({
        orderId: "ride-004",
        quoteId: "quote-004",
        provider: "mock-ride",
        vehicleType: "七座商务车",
        maxPassengers: 6,
        passengerIds: ["member-a", "member-b"],
        estimatedPriceCents: 7200,
        userConfirmedPriceCents: null,
        finalSettledPriceCents: null,
        status: "matching",
        userConfirmationToken: "signed-token",
        confirmedAt: "2026-12-06T12:01:00+08:00",
        confidence: "mock",
      }).success,
    ).toBe(false);

    // Completed ride order requires finalSettledPriceCents
    expect(
      RideOrderSchema.safeParse({
        orderId: "ride-005",
        quoteId: "quote-005",
        provider: "mock-ride",
        vehicleType: "七座商务车",
        maxPassengers: 6,
        passengerIds: ["member-a", "member-b"],
        estimatedPriceCents: 7200,
        userConfirmedPriceCents: 7200,
        finalSettledPriceCents: null,
        status: "completed",
        userConfirmationToken: "signed-token",
        confirmedAt: "2026-12-06T12:01:00+08:00",
        confidence: "mock",
      }).success,
    ).toBe(false);

    // Ride order draft requires explicit non-duplicate passengerIds
    expect(
      CreateRideOrderDraftInputSchema.safeParse({ quoteId: "q-1" }).success,
    ).toBe(false);
    expect(
      CreateRideOrderDraftInputSchema.safeParse({
        quoteId: "q-1",
        passengerIds: ["member-a", "member-a"],
      }).success,
    ).toBe(false);
    expect(
      CreateRideOrderDraftInputSchema.safeParse({
        quoteId: "q-1",
        passengerIds: ["member-a", "member-b"],
      }).success,
    ).toBe(true);

    expect(
      ToolQuoteAttributionSchema.safeParse({
        confidence: "mock",
        quotedAt: "2026-12-06T12:00:00+08:00",
        provider: "mock-ride",
        quoteExpiresAt: "2026-12-06T12:05:00+08:00",
      }).success,
    ).toBe(true);

    expect(
      SignalPatchInputSchema.safeParse({
        action: "edit",
        content: "只改文案",
      }).success,
    ).toBe(true);
    expect(
      SignalPatchInputSchema.safeParse({
        action: "reject",
      }).success,
    ).toBe(true);

    const toolSchemas = buildAiToolJsonSchemas();
    expect(Object.keys(toolSchemas)).toHaveLength(8);
  });

  it("directly parses Role B v0.3 mock data payloads and blocks maxBudgetCents leakage in workspace", () => {
    expect(WorkspaceResponseDataSchema.safeParse(demoWorkspace).success).toBe(
      true,
    );

    const leakedWorkspace = {
      ...demoWorkspace,
      members: demoWorkspace.members.map((m, idx) =>
        idx === 0 ? { ...m, maxBudgetCents: 40000 } : m,
      ),
    };
    expect(
      WorkspaceResponseDataSchema.safeParse(leakedWorkspace).success,
    ).toBe(false);

    expect(
      PlansResponseDataSchema.safeParse({
        tripId: demoWorkspace.trip.id,
        isDemo: true,
        plans: demoPlans,
        nextPageAfterSelection: `${DEMO_TRIP_PATH}/plan`,
      }).success,
    ).toBe(true);

    for (const plan of Object.values(demoFinalPlans)) {
      expect(TripPlanSchema.safeParse(plan).success).toBe(true);
    }
  });
});
