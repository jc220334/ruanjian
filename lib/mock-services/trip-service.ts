import { z } from "zod";

import {
  DEMO_TRIP_ID,
  DEMO_TRIP_PATH,
} from "@/lib/mock-data/five-person-trip";
import { MockServiceError } from "@/lib/mock-services/errors";
import { getMockStore, isDemoTrip } from "@/lib/mock-services/store";
import type { TripWorkspace } from "@/types/trip";

const isoDateString = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "必须是有效时间");

export const createTripSchema = z
  .object({
    title: z.string().trim().min(1),
    origin: z.string().trim().min(1),
    destinationPreference: z.string().trim().optional(),
    expectedMemberCount: z.number().int().positive(),
    startAt: isoDateString,
    endAt: isoDateString,
    organizer: z.object({
      name: z.string().trim().min(1),
      maxBudgetCents: z.number().int().nonnegative().optional(),
      age: z.number().int().min(6).max(100).optional(),
    }),
    sharedPreferences: z.array(z.string()).optional(),
    initialConstraints: z
      .array(
        z.object({
          memberName: z.string().trim().min(1),
          content: z.string().trim().min(1),
          hardness: z.enum(["hard", "soft", "unknown"]),
        }),
      )
      .optional(),
    mustTravelTogether: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    if (Date.parse(value.endAt) <= Date.parse(value.startAt)) {
      context.addIssue({
        code: "custom",
        path: ["endAt"],
        message: "返回时间必须晚于出发时间",
      });
    }
  });

export function createDemoTrip() {
  return {
    tripId: DEMO_TRIP_ID,
    title: "五个人周末去青岛",
    status: "collecting" as const,
    isDemo: true,
    nextPage: `${DEMO_TRIP_PATH}/collaborate`,
  };
}

export function getWorkspace(tripId: string): TripWorkspace {
  if (!isDemoTrip(tripId)) {
    throw new MockServiceError(404, "TRIP_NOT_FOUND", "找不到该旅行", "tripId");
  }

  const state = getMockStore();
  return {
    ...state.workspace,
    governance: state.governance,
  };
}
