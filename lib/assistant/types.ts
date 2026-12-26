import type {
  AppNotification,
  MemberSession,
  PlanList,
  SharedState,
  TripWorkspace,
} from "@/types/trip";

export const GUIDE_REFRESH_EVENT = "wander:refresh-guide";

export const ASSISTANT_PREFS_KEY = "wander-journal:guide-prefs:v1";
export const ASSISTANT_DOCK_KEY = "wander-journal:guide-dock:v1";
export const ASSISTANT_DISMISSED_BUBBLES_KEY =
  "wander-journal:guide-bubbles-dismissed:v1";
export const ASSISTANT_PENDING_SPOTLIGHT_KEY =
  "wander-journal:guide-spotlight:v1";

export type AssistantPageType =
  | "home"
  | "new"
  | "join"
  | "collaborate"
  | "materials"
  | "negotiation"
  | "map"
  | "plans"
  | "plan"
  | "live"
  | "transport"
  | "canvas"
  | "share"
  | "other";

export type PetMood = "idle" | "todo" | "celebrate" | "sleep";

export type GuideTaskPriority = "high" | "normal" | "low";

export type GuideActionTarget = {
  href?: string;
  spotlight?: string;
};

export type GuideTask = {
  id: string;
  title: string;
  detail: string;
  done: boolean;
  priority: GuideTaskPriority;
  actionLabel: string;
  target: GuideActionTarget;
};

export type GuideStage = {
  id: string;
  label: string;
  status: "done" | "current" | "upcoming";
};

export type GuideSnapshot = {
  visible: boolean;
  roleLabel: string;
  isTripContext: boolean;
  role: "organizer" | "member" | "guest";
  mood: PetMood;
  pendingCount: number;
  allDoneForRole: boolean;
  celebrationBanner: string | null;
  pageTitle: string;
  pageTip: string;
  stages: GuideStage[];
  primaryTask: GuideTask | null;
  tasks: GuideTask[];
  bubbleKey: string | null;
  bubbleText: string | null;
  quickLinks: Array<{ label: string; href: string; active?: boolean }>;
};

export type NegotiationSnapshot = {
  own: {
    text: string;
    budgetCents: number | null;
    ratings: Record<string, number>;
    activities: string[];
    availableUntil: string | null;
    shareAggregate: boolean;
  };
  plans: Array<{ id: string }>;
  affected: Array<{ id: string }>;
  version: number;
};

export type AssistantPrefs = {
  muted: boolean;
  participantFocus: boolean;
};

export type AssistantDock = {
  side: "right" | "left";
  offsetY: number;
};

export type GuideEngineInput = {
  pageType: AssistantPageType;
  tripId: string | null;
  authenticated: boolean;
  member: MemberSession | null;
  workspace: (TripWorkspace & { sharedState?: SharedState }) | null;
  plans: PlanList | null;
  negotiation: NegotiationSnapshot | null;
  notifications: AppNotification[];
  muted: boolean;
};
