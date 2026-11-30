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

export type TripSummary = {
  id: string;
  title: string;
  origin: string;
  destination: string | null;
  startAt: string;
  endAt: string;
  status: TripStatus;
  shareToken: string;
  createdAt: string;
  updatedAt: string;
};

export type MemberSummary = {
  id: string;
  tripId: string;
  name: string;
  role: MemberRole;
  maxBudgetCents: number | null;
  createdAt: string;
  updatedAt: string;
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
