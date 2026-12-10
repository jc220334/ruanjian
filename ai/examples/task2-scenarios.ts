import type {
  ChangeEvent,
  LiveChangeProposal,
  TripPlan,
} from "../schemas";
import {
  DEMO_FINAL_PLAN_CONTRACT,
  DEMO_RAIN_CHANGE_EVENT,
  DEMO_RAIN_CHANGE_PROPOSAL,
  DEMO_TRIP_ID,
} from "./demo-five-person";

export type Task2ExistingOrderFixture = {
  orderId: string;
  title: string;
  linkedSegmentId?: string;
  linkedBranchId?: string;
  ownerMemberIds: string[];
  originalAmountCents: number;
  status: "draft" | "confirmed" | "booked";
};

export type Task2ChangeScenario = {
  id: string;
  eventType: ChangeEvent["type"];
  expectedConfirmationScope:
    | "all_members"
    | "impacted_members_only"
    | "organizer_emergency_with_notice";
  event: ChangeEvent;
  proposal: LiveChangeProposal;
  confirmedMemberIds: string[];
  existingOrders: Task2ExistingOrderFixture[];
};

export const TASK2_SCENARIO_BASE_PLAN: TripPlan = {
  ...DEMO_FINAL_PLAN_CONTRACT,
  branches: [
    ...DEMO_FINAL_PLAN_CONTRACT.branches,
    {
      id: "branch-personal-stay",
      kind: "stay",
      title: "小李海景独卫民宿加订",
      participantIds: ["member-c"],
      startAt: "2026-12-05T18:00:00+08:00",
      endAt: "2026-12-06T12:00:00+08:00",
      detail: "八大关独立观景民宿 1 晚（个人升级房型）",
      status: "confirmed",
    },
  ],
  costItems: [
    ...DEMO_FINAL_PLAN_CONTRACT.costItems,
    {
      id: "cost-personal-stay-c",
      title: "小李海景民宿差价",
      amountCents: 12000,
      scope: "personal",
      participantIds: ["member-c"],
      source: "estimated",
      quotedAt: "2026-12-04T10:00:00+08:00",
      ledgerAdjustmentKind: "original",
    },
  ],
  totals: {
    teamTotalCents: 210000,
    memberTotals: [
      { memberId: "member-a", costCents: 33000 },
      { memberId: "member-b", costCents: 48000 },
      { memberId: "member-c", costCents: 63000 },
      { memberId: "member-d", costCents: 33000 },
      { memberId: "member-e", costCents: 33000 },
    ],
  },
};

export const TASK2_BASE_ORDERS: readonly Task2ExistingOrderFixture[] = [
  {
    orderId: "order-shared-hotel-001",
    title: "青岛栈桥海景民宿（团队基础房）",
    linkedSegmentId: "shared-saturday-arrival",
    ownerMemberIds: [
      "member-a",
      "member-b",
      "member-c",
      "member-d",
      "member-e",
    ],
    originalAmountCents: 35000,
    status: "booked",
  },
  {
    orderId: "order-branch-b-train",
    title: "G1234 小王早班返程高铁",
    linkedBranchId: "branch-early-return",
    ownerMemberIds: ["member-b"],
    originalAmountCents: 15000,
    status: "booked",
  },
  {
    orderId: "order-personal-stay-c",
    title: "八大关独立观景民宿 1 晚（小李升级）",
    linkedBranchId: "branch-personal-stay",
    ownerMemberIds: ["member-c"],
    originalAmountCents: 12000,
    status: "booked",
  },
];

export const TASK2_RAIN_CHANGE_SCENARIO: Task2ChangeScenario = {
  id: "task2-scenario-weather-rain",
  eventType: "weather_rain",
  expectedConfirmationScope: "all_members",
  event: DEMO_RAIN_CHANGE_EVENT,
  proposal: DEMO_RAIN_CHANGE_PROPOSAL,
  confirmedMemberIds: [
    "member-a",
    "member-b",
    "member-c",
    "member-d",
    "member-e",
  ],
  existingOrders: [...TASK2_BASE_ORDERS],
};

export const TASK2_DELAY_CHANGE_EVENT: ChangeEvent = {
  id: "change-delay-early-return",
  tripId: DEMO_TRIP_ID,
  planId: "plan-experience",
  planVersion: 1,
  type: "transport_delay",
  urgency: "within_2h",
  title: "小王返程高铁 G1234 晚点 60 分钟，影响周日 20:00 到家硬约束",
  description:
    "仅影响小王的早班返程分支（branch-early-return），其余成员共同段及小李晚班分支不受影响。",
  occurredAt: "2026-12-06T16:10:00+08:00",
  impactedSegmentIds: [],
  impactedBranchIds: ["branch-early-return"],
  impactedMemberIds: ["member-b"],
  requiresSafetyNotice: false,
  source: "estimated",
};

export const TASK2_DELAY_CHANGE_PROPOSAL: LiveChangeProposal = {
  eventId: "change-delay-early-return",
  tripId: DEMO_TRIP_ID,
  basePlanVersion: 1,
  proposedVersion: 2,
  urgency: "within_2h",
  dataConfidence: "estimated",
  options: [
    {
      id: "live-opt-delay-reroute",
      title: "小王改签早一班快车 + 站外专车接驳（仅改个人分支）",
      summary:
        "共同行程段及其他成员返程完全不变；仅更新小王个人返程分支以确保 19:50 前到家，原车票订单保留待用户在 12306 手动改签。",
      impactedSegmentIds: [],
      updatedSegments: [],
      updatedBranches: [
        {
          id: "branch-early-return",
          kind: "return_transport",
          title: "小王改签直达快车返程",
          participantIds: ["member-b"],
          startAt: "2026-12-06T17:45:00+08:00",
          endAt: "2026-12-06T19:15:00+08:00",
          detail: "改签直达二等座 + 站外接驳（需在 12306 官方核对改签余票）",
          status: "replaced",
        },
      ],
      incrementalCostItems: [
        {
          id: "cost-live-delay-reschedule-b",
          title: "小王改签差价与站外接驳估价（仅本人承担）",
          amountCents: 4500,
          scope: "branch",
          participantIds: ["member-b"],
          source: "estimated",
          quotedAt: "2026-12-06T16:12:00+08:00",
          ledgerAdjustmentKind: "incremental",
        },
      ],
      incrementalTasks: [
        {
          id: "task-b-12306-reschedule",
          title: "小王前往 12306 官方平台完成改签与原票处理",
          ownerMemberId: "member-b",
          dueAt: "2026-12-06T17:15:00+08:00",
          status: "todo",
        },
      ],
      rideComparisons: [],
      notifyMemberIds: ["member-b"],
      requiresUserConfirmation: true,
      confidence: "estimated",
    },
  ],
};

export const TASK2_DELAY_CHANGE_SCENARIO: Task2ChangeScenario = {
  id: "task2-scenario-transport-delay",
  eventType: "transport_delay",
  expectedConfirmationScope: "impacted_members_only",
  event: TASK2_DELAY_CHANGE_EVENT,
  proposal: TASK2_DELAY_CHANGE_PROPOSAL,
  confirmedMemberIds: ["member-b"],
  existingOrders: [...TASK2_BASE_ORDERS],
};

export const TASK2_BOOKING_CANCELED_EVENT: ChangeEvent = {
  id: "change-booking-canceled-stay",
  tripId: DEMO_TRIP_ID,
  planId: "plan-experience",
  planVersion: 1,
  type: "booking_canceled",
  urgency: "hours_away",
  title: "小李升级海景民宿房东临时取消预约",
  description:
    "仅影响小李个人升级住宿分支（branch-personal-stay），团队基础民宿及共同行程保持不变；原费用与订单记录保留待核对退款。",
  occurredAt: "2026-12-05T11:30:00+08:00",
  impactedSegmentIds: [],
  impactedBranchIds: ["branch-personal-stay"],
  impactedMemberIds: ["member-c"],
  requiresSafetyNotice: false,
  source: "estimated",
};

export const TASK2_BOOKING_CANCELED_PROPOSAL: LiveChangeProposal = {
  eventId: "change-booking-canceled-stay",
  tripId: DEMO_TRIP_ID,
  basePlanVersion: 1,
  proposedVersion: 2,
  urgency: "hours_away",
  dataConfidence: "estimated",
  options: [
    {
      id: "live-opt-rebook-nearby-stay",
      title: "切换同区域替代独卫房型（仅更新小李个人住宿分支）",
      summary:
        "团队共同行程与栈桥基础民宿完全不动；保留原民宿订单为待核对退款状态，并新增替代房型差价条目供小李核对确认。",
      impactedSegmentIds: [],
      updatedSegments: [],
      updatedBranches: [
        {
          id: "branch-personal-stay",
          kind: "stay",
          title: "小李替代海景精选房（步行 400 米）",
          participantIds: ["member-c"],
          startAt: "2026-12-05T18:00:00+08:00",
          endAt: "2026-12-06T12:00:00+08:00",
          detail: "替代精选大床房（需点击官方链接核对最新房态并手动下单）",
          status: "replaced",
        },
      ],
      incrementalCostItems: [
        {
          id: "cost-live-stay-replacement-c",
          title: "替代房型预计支出（原订单退款待核对，不抹除历史账目）",
          amountCents: 14000,
          scope: "personal",
          participantIds: ["member-c"],
          source: "estimated",
          quotedAt: "2026-12-05T11:35:00+08:00",
          ledgerAdjustmentKind: "incremental",
        },
      ],
      incrementalTasks: [
        {
          id: "task-c-verify-refund-and-rebook",
          title: "小李核对原取消民宿退款进度并确认替代房型官方链接",
          ownerMemberId: "member-c",
          dueAt: "2026-12-05T15:00:00+08:00",
          status: "todo",
        },
      ],
      rideComparisons: [],
      notifyMemberIds: ["member-c"],
      requiresUserConfirmation: true,
      confidence: "estimated",
    },
  ],
};

export const TASK2_BOOKING_CANCELED_SCENARIO: Task2ChangeScenario = {
  id: "task2-scenario-booking-canceled",
  eventType: "booking_canceled",
  expectedConfirmationScope: "impacted_members_only",
  event: TASK2_BOOKING_CANCELED_EVENT,
  proposal: TASK2_BOOKING_CANCELED_PROPOSAL,
  confirmedMemberIds: ["member-c"],
  existingOrders: [...TASK2_BASE_ORDERS],
};

export const TASK2_CHANGE_SCENARIOS: readonly Task2ChangeScenario[] = [
  TASK2_RAIN_CHANGE_SCENARIO,
  TASK2_DELAY_CHANGE_SCENARIO,
  TASK2_BOOKING_CANCELED_SCENARIO,
];
