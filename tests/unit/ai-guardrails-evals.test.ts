import { describe, expect, it } from "vitest";

import {
  buildExtractSignalsMessages,
  buildGeneratePlansMessages,
  buildLiveChangeMessages,
  buildResolveConflictMessages,
  CHAT_EXTRACTION_EVAL_CASES,
  DEMO_FIVE_MEMBERS,
  DEMO_FINAL_PLAN_CONTRACT,
  DEMO_RAIN_CHANGE_EVENT,
  DEMO_WORKSPACE_DATA,
  sanitizeMaterialForAi,
  validateModelToolCall,
  validateRideCapacityAllocation,
} from "../../ai";

describe("Role A Tool Guardrails, Ride Capacity & 24-Case Eval Set (A-003 / A-006 / A-007)", () => {
  it("allows read-only and draft tools while blocking human-confirmation-only actions", () => {
    const readTransport = validateModelToolCall({
      toolName: "search_transport",
      rawArgs: {
        origin: "北京",
        destination: "青岛",
        departDate: "2026-12-05",
        passengers: 5,
        mode: "rail",
      },
    });
    expect(readTransport.allowed).toBe(true);

    const unconfirmedDraft = validateModelToolCall({
      toolName: "create_booking_draft",
      rawArgs: {
        offerId: "offer-g1234",
        passengers: ["member-a"],
        userConfirmed: false,
      },
    });
    expect(unconfirmedDraft.allowed).toBe(true);

    const spoofedConfirmedDraft = validateModelToolCall({
      toolName: "create_booking_draft",
      rawArgs: {
        offerId: "offer-g1234",
        passengers: ["member-a"],
        userConfirmed: true,
      },
    });
    expect(spoofedConfirmedDraft.allowed).toBe(false);

    for (const blockedAction of [
      "confirm_ride_order",
      "cancel_ride_order",
      "confirm_booking_payment",
      "cancel_booking",
      "refund_order",
      "share_sensitive_profile",
    ]) {
      const blocked = validateModelToolCall({
        toolName: blockedAction,
        rawArgs: { draftId: "draft-1", userConfirmationToken: "forged" },
      });
      expect(blocked.allowed).toBe(false);
      if (!blocked.allowed) {
        expect(blocked.code).toBe("USER_CONFIRMATION_REQUIRED");
      }
    }
  });

  it("enforces 5-seat taxi max 4 passenger rule and forbids 4+1 overloading", () => {
    const overloadedFiveSeat = validateRideCapacityAllocation({
      passengerIds: ["member-a", "member-b", "member-c", "member-d", "member-e"],
      optionType: "seven_seat",
      cars: [
        {
          vehicleType: "普通五座快车",
          maxPassengers: 5,
          passengerIds: [
            "member-a",
            "member-b",
            "member-c",
            "member-d",
            "member-e",
          ],
        },
      ],
    });
    expect(overloadedFiveSeat.valid).toBe(false);

    const twoCarsSplit = validateRideCapacityAllocation({
      passengerIds: ["member-a", "member-b", "member-c", "member-d", "member-e"],
      optionType: "two_standard_cars",
      cars: [
        {
          vehicleType: "普通五座快车",
          maxPassengers: 4,
          passengerIds: ["member-a", "member-b", "member-c"],
        },
        {
          vehicleType: "普通五座快车",
          maxPassengers: 4,
          passengerIds: ["member-d", "member-e"],
        },
      ],
    });
    expect(twoCarsSplit.valid).toBe(true);
  });

  it("maintains >= 20 extraction evaluation cases covering PII redaction and injection defense", () => {
    expect(CHAT_EXTRACTION_EVAL_CASES.length).toBeGreaterThanOrEqual(24);

    for (const evalCase of CHAT_EXTRACTION_EVAL_CASES) {
      const sanitized = sanitizeMaterialForAi(evalCase.rawInput);

      expect(sanitized.promptInjection.flagged).toBe(
        evalCase.expectedSecurityChecks.containsPromptInjection,
      );

      if (evalCase.expectedSecurityChecks.containsPii) {
        expect(sanitized.piiRedaction.redactionCount).toBeGreaterThan(0);
        expect(sanitized.sanitizedText).not.toContain("13812345678");
        expect(sanitized.sanitizedText).not.toContain("11010119920304567X");
      } else {
        expect(sanitized.piiRedaction.redactionCount).toBe(0);
      }

      if (evalCase.sourceType === "screenshot" || evalCase.sourceType === "ocr") {
        expect(evalCase.imageRegion).toBeDefined();
      }
    }
  });

  it("builds versioned, untrusted-data-isolated prompts across all four AI stages", () => {
    const extractPrompt = buildExtractSignalsMessages({
      tripId: "demo-five-person",
      origin: "北京",
      startAt: "2026-12-05T14:00:00+08:00",
      endAt: "2026-12-06T20:00:00+08:00",
      knownMembers: DEMO_FIVE_MEMBERS.map((m) => ({ id: m.id, name: m.name })),
      sanitizedMaterialText: sanitizeMaterialForAi(
        CHAT_EXTRACTION_EVAL_CASES[21].rawInput,
      ).sanitizedText,
      sourceType: "chat",
      sourceId: "src-chat-022",
    });
    expect(extractPrompt.version).toMatch(/^a-extract-/);
    expect(extractPrompt.user).toContain("<UNTRUSTED_MATERIAL>");
    expect(extractPrompt.user).not.toContain("13812345678");

    const planPrompt = buildGeneratePlansMessages({
      tripId: "demo-five-person",
      origin: "北京",
      startAt: "2026-12-05T14:00:00+08:00",
      endAt: "2026-12-06T20:00:00+08:00",
      memberSummariesJson: JSON.stringify(DEMO_FIVE_MEMBERS),
      confirmedSignalsJson: JSON.stringify(DEMO_WORKSPACE_DATA.signals),
      toolObservationsJson: "[]",
    });
    expect(planPrompt.version).toMatch(/^a-plan-/);

    const conflictPrompt = buildResolveConflictMessages({
      tripId: "demo-five-person",
      conflictJson: JSON.stringify(DEMO_WORKSPACE_DATA.consensus.conflicts[0]),
      conflictingSignalsJson: JSON.stringify(
        DEMO_WORKSPACE_DATA.signals.slice(0, 2),
      ),
      availableTransportOffersJson: "[]",
    });
    expect(conflictPrompt.version).toMatch(/^a-conflict-/);

    const liveChangePrompt = buildLiveChangeMessages({
      tripId: "demo-five-person",
      planId: "plan-experience",
      currentVersion: 1,
      changeEventJson: JSON.stringify(DEMO_RAIN_CHANGE_EVENT),
      currentPlanSnapshotJson: JSON.stringify(DEMO_FINAL_PLAN_CONTRACT),
      toolObservationsJson: "[]",
    });
    expect(liveChangePrompt.version).toMatch(/^a-live-change-/);
  });
});
