import type {
  ChangeEvent,
  CreateTripInput,
  DraftPlan,
  LiveChangeProposal,
  Member,
  PlansResponseData,
  TripPlan,
  WorkspaceResponseData,
} from "../schemas";

export const DEMO_TRIP_ID = "demo-five-person" as const;

export const DEMO_FIVE_MEMBERS: readonly Member[] = [
  { id: "member-a", name: "小张", role: "organizer", maxBudgetCents: 40000 },
  { id: "member-b", name: "小王", role: "member", maxBudgetCents: 60000 },
  { id: "member-c", name: "小李", role: "member", maxBudgetCents: 80000 },
  { id: "member-d", name: "小陈", role: "member", maxBudgetCents: 50000 },
  { id: "member-e", name: "小周", role: "member", maxBudgetCents: 50000 },
];

export const DEMO_CREATE_TRIP_INPUT: CreateTripInput = {
  title: "五个人周末去青岛",
  origin: "北京",
  destinationPreference: "海边",
  expectedMemberCount: 5,
  startAt: "2026-12-05T14:00:00+08:00",
  endAt: "2026-12-06T20:00:00+08:00",
  organizer: {
    name: "小张",
    maxBudgetCents: 40000,
  },
  sharedPreferences: ["看海", "拍照", "不想爬太多山"],
  initialConstraints: [
    {
      memberName: "小王",
      content: "周日20:00前必须到家",
      hardness: "hard",
    },
  ],
  mustTravelTogether: false,
};

export const DEMO_WORKSPACE_DATA: WorkspaceResponseData = {
  trip: {
    id: DEMO_TRIP_ID,
    title: "五个人周末去青岛",
    origin: "北京",
    destinationPreference: "海边",
    expectedMemberCount: 5,
    startAt: "2026-12-05T14:00:00+08:00",
    endAt: "2026-12-06T20:00:00+08:00",
    status: "collecting",
    isDemo: true,
  },
  members: DEMO_FIVE_MEMBERS.map(({ id, name, role }) => ({
    id,
    name,
    role,
    budgetStatus: "within" as const,
  })),
  signals: [
    {
      id: "signal-hard-arrival",
      memberId: "member-b",
      kind: "hard_constraint",
      hardness: "hard",
      status: "confirmed",
      content: "周日20:00前必须到家",
      source: {
        type: "chat",
        label: "群聊原文",
        quote: "我周日晚上八点前必须到家",
      },
    },
    {
      id: "signal-late-return",
      memberId: "member-c",
      kind: "hard_constraint",
      hardness: "hard",
      status: "confirmed",
      content: "周日21:00后才能返程",
      source: {
        type: "chat",
        label: "群聊原文",
        quote: "我周日下午有安排，九点前走不了",
      },
    },
    {
      id: "signal-comfort-hotel",
      memberId: "member-c",
      kind: "preference",
      hardness: "soft",
      status: "pending",
      content: "希望住宿舒适一些",
      source: {
        type: "chat",
        label: "群聊原文",
        quote: "住宿别太将就吧",
      },
    },
    {
      id: "signal-bike",
      memberId: "member-a",
      kind: "preference",
      hardness: "soft",
      status: "confirmed",
      content: "短距离可以骑行，节约交通费",
      source: {
        type: "member_input",
        label: "成员补充",
        quote: "能骑共享单车就骑车",
      },
    },
  ],
  consensus: {
    agreed: ["大家想看海和拍照", "可以接受高铁出行", "5人共同出发"],
    conflicts: [
      {
        id: "conflict-return-time",
        severity: "blocking",
        title: "返程时间冲突",
        description: "小王要求20:00前到家，小李21:00后才能返程。",
        memberIds: ["member-b", "member-c"],
        signalIds: ["signal-hard-arrival", "signal-late-return"],
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      },
    ],
    unknowns: [
      {
        id: "unknown-split-return",
        question: "是否接受分两批返程？",
        affectedMemberIds: ["member-b", "member-c"],
      },
    ],
  },
  nextPage: "/trips/demo-five-person/plans",
};

export const DEMO_THREE_PLANS: [DraftPlan, DraftPlan, DraftPlan] = [
  {
    id: "plan-safe",
    type: "safe",
    title: "稳妥型",
    destination: "近郊古镇",
    summary: "交通简单，返程时间宽裕，适合优先降低变化风险。",
    estimatedTotalCostCents: 178000,
    estimatedPerPersonRangeCents: { min: 32000, max: 38000 },
    durationText: "高铁往返约3小时",
    hardConstraintStatus: "passed",
    dataConfidence: "mock",
    highlights: ["换乘少", "返程选择多"],
    tradeoffs: ["海边体验不如体验型方案"],
    risks: ["古镇周末游客可能较多"],
    unknowns: [],
  },
  {
    id: "plan-experience",
    type: "experience",
    title: "体验型",
    destination: "青岛",
    summary: "海边体验最完整，通过个人返程分支解决时间冲突。",
    estimatedTotalCostCents: 198000,
    estimatedPerPersonRangeCents: { min: 33000, max: 52000 },
    durationText: "高铁往返约4小时",
    hardConstraintStatus: "needs_confirmation",
    dataConfidence: "mock",
    highlights: ["海边拍照", "共同体验完整"],
    tradeoffs: ["小王和小李需要分批返程"],
    risks: ["周日下午可能下雨"],
    unknowns: ["是否接受分两批返程"],
  },
  {
    id: "plan-budget",
    type: "budget",
    title: "预算型",
    destination: "秦皇岛",
    summary: "总费用较低，但需要更早出发并缩短部分活动。",
    estimatedTotalCostCents: 156000,
    estimatedPerPersonRangeCents: { min: 28000, max: 34000 },
    durationText: "高铁往返约5小时",
    hardConstraintStatus: "passed",
    dataConfidence: "mock",
    highlights: ["总费用最低", "海边活动可保留"],
    tradeoffs: ["周六出发时间较早"],
    risks: ["行程紧凑，现场缓冲较少"],
    unknowns: [],
  },
];

export const DEMO_PLANS_RESPONSE_DATA: PlansResponseData = {
  tripId: DEMO_TRIP_ID,
  plans: DEMO_THREE_PLANS,
  nextPageAfterSelection: "/trips/demo-five-person/plan",
};

/**
 * Exact final plan shape aligned with API_CONTRACT.md v0.1 Sec 11.2.
 */
export const DEMO_FINAL_PLAN_CONTRACT: TripPlan = {
  tripId: DEMO_TRIP_ID,
  planId: "plan-experience",
  title: "青岛海边周末",
  status: "confirmed",
  version: 1,
  isDemo: true,
  dataConfidence: "mock",
  sharedSegments: [
    {
      id: "shared-saturday-arrival",
      startAt: "2026-12-05T14:35:00+08:00",
      endAt: "2026-12-05T17:02:00+08:00",
      title: "北京南 → 青岛",
      location: "G1234",
      participantIds: [
        "member-a",
        "member-b",
        "member-c",
        "member-d",
        "member-e",
      ],
      status: "planned",
    },
    {
      id: "shared-sunday-activity",
      startAt: "2026-12-06T09:00:00+08:00",
      endAt: "2026-12-06T17:30:00+08:00",
      title: "海边拍照与共同午餐",
      location: "青岛",
      participantIds: [
        "member-a",
        "member-b",
        "member-c",
        "member-d",
        "member-e",
      ],
      status: "planned",
    },
  ],
  branches: [
    {
      id: "branch-early-return",
      kind: "return_transport",
      title: "小王提前返程",
      participantIds: ["member-b"],
      startAt: "2026-12-06T18:10:00+08:00",
      endAt: "2026-12-06T19:34:00+08:00",
      detail: "G1234二等座",
      status: "planned",
    },
    {
      id: "branch-late-return",
      kind: "return_transport",
      title: "小李晚班返程",
      participantIds: ["member-c"],
      startAt: "2026-12-06T21:20:00+08:00",
      endAt: "2026-12-06T22:44:00+08:00",
      detail: "G1250二等座",
      status: "planned",
    },
  ],
  costItems: [
    {
      id: "cost-shared-train",
      title: "共同往返基础交通",
      amountCents: 100000,
      scope: "shared",
      participantIds: [
        "member-a",
        "member-b",
        "member-c",
        "member-d",
        "member-e",
      ],
      source: "mock",
    },
    {
      id: "cost-shared-hotel",
      title: "民宿",
      amountCents: 35000,
      scope: "shared",
      participantIds: [
        "member-a",
        "member-b",
        "member-c",
        "member-d",
        "member-e",
      ],
      source: "mock",
    },
    {
      id: "cost-shared-activities",
      title: "共同门票与活动",
      amountCents: 30000,
      scope: "shared",
      participantIds: [
        "member-a",
        "member-b",
        "member-c",
        "member-d",
        "member-e",
      ],
      source: "mock",
    },
    {
      id: "cost-branch-b-taxi",
      title: "小王提前返程接驳打车",
      amountCents: 15000,
      scope: "branch",
      participantIds: ["member-b"],
      source: "mock",
    },
    {
      id: "cost-branch-c-taxi",
      title: "小李晚班返程接驳打车",
      amountCents: 18000,
      scope: "branch",
      participantIds: ["member-c"],
      source: "mock",
    },
  ],
  totals: {
    teamTotalCents: 198000,
    memberTotals: [
      { memberId: "member-a", costCents: 33000 },
      { memberId: "member-b", costCents: 48000 },
      { memberId: "member-c", costCents: 51000 },
      { memberId: "member-d", costCents: 33000 },
      { memberId: "member-e", costCents: 33000 },
    ],
  },
  risks: [
    {
      id: "risk-rain",
      severity: "medium",
      title: "周日下午可能下雨",
      description: "户外拍照活动可能需要切换为室内展馆。",
    },
  ],
  tasks: [
    {
      id: "task-book-hotel",
      title: "确认民宿订单",
      ownerMemberId: "member-a",
      dueAt: "2026-12-02T20:00:00+08:00",
      status: "todo",
    },
  ],
};

/**
 * Rainy-day P0 live-change scenario comparing 5-person ride options without
 * mutating Saturday arrival or Sunday return branches.
 */
export const DEMO_RAIN_CHANGE_EVENT: ChangeEvent = {
  id: "change-rain-sunday-afternoon",
  tripId: DEMO_TRIP_ID,
  planId: "plan-experience",
  planVersion: 1,
  type: "weather_rain",
  urgency: "within_2h",
  title: "周日下午青岛海边降雨，户外拍照改室内与 5 人接驳",
  description:
    "气象预报周日 14:00–16:30 出现中雨，户外沙滩活动调整为室内艺术展馆并需 5 人临时出行。",
  occurredAt: "2026-12-06T12:30:00+08:00",
  impactedSegmentIds: ["shared-sunday-activity"],
  impactedBranchIds: [],
  impactedMemberIds: [
    "member-a",
    "member-b",
    "member-c",
    "member-d",
    "member-e",
  ],
  requiresSafetyNotice: false,
  source: "mock",
};

export const DEMO_RAIN_CHANGE_PROPOSAL: LiveChangeProposal = {
  eventId: "change-rain-sunday-afternoon",
  tripId: DEMO_TRIP_ID,
  basePlanVersion: 1,
  proposedVersion: 2,
  urgency: "within_2h",
  dataConfidence: "mock",
  options: [
    {
      id: "live-opt-seven-seat",
      title: "室内展馆备选 + 一辆七座车全员同行",
      summary: "周六行程与周日返程分支保持不变，仅调整下午户外段并全员同车。",
      impactedSegmentIds: ["shared-sunday-activity"],
      updatedSegments: [
        {
          id: "shared-sunday-activity",
          startAt: "2026-12-06T09:00:00+08:00",
          endAt: "2026-12-06T17:30:00+08:00",
          title: "上午海边拍照 + 下午海洋艺术馆（雨天局部切换）",
          location: "青岛市内展馆",
          participantIds: [
            "member-a",
            "member-b",
            "member-c",
            "member-d",
            "member-e",
          ],
          status: "replaced",
        },
      ],
      updatedBranches: [],
      incrementalCostItems: [
        {
          id: "cost-live-seven-seat-ride",
          title: "雨天七座网约车接驳（演示估价）",
          amountCents: 6000,
          scope: "shared",
          participantIds: [
            "member-a",
            "member-b",
            "member-c",
            "member-d",
            "member-e",
          ],
          source: "mock",
        },
      ],
      incrementalTasks: [
        {
          id: "task-confirm-rain-ride",
          title: "前端明确确认七座车叫车草稿",
          ownerMemberId: "member-a",
          dueAt: "2026-12-06T13:30:00+08:00",
          status: "todo",
        },
      ],
      rideComparisons: [
        {
          optionId: "ride-comp-seven-seat",
          optionType: "seven_seat",
          title: "一辆七座商务车（全员 5 人同车）",
          passengerCount: 5,
          cars: [
            {
              label: "1号车（七座）",
              vehicleType: "七座商务车",
              maxPassengers: 6,
              passengerIds: [
                "member-a",
                "member-b",
                "member-c",
                "member-d",
                "member-e",
              ],
              estimatedPriceCents: 6000,
            },
          ],
          totalEstimatedPriceCents: 6000,
          estimatedDurationMinutes: 22,
          perPersonEstimatedCents: 1200,
          confidence: "mock",
          recommended: true,
        },
        {
          optionId: "ride-comp-two-cars",
          optionType: "two_standard_cars",
          title: "两辆普通五座车（每车<=4人，分3+2组）",
          passengerCount: 5,
          cars: [
            {
              label: "A车（五座）",
              vehicleType: "普通五座快车",
              maxPassengers: 4,
              passengerIds: ["member-a", "member-b", "member-c"],
              estimatedPriceCents: 3200,
            },
            {
              label: "B车（五座）",
              vehicleType: "普通五座快车",
              maxPassengers: 4,
              passengerIds: ["member-d", "member-e"],
              estimatedPriceCents: 3200,
            },
          ],
          totalEstimatedPriceCents: 6400,
          estimatedDurationMinutes: 24,
          perPersonEstimatedCents: 1280,
          confidence: "mock",
          recommended: false,
        },
        {
          optionId: "ride-comp-public-transit",
          optionType: "public_transit",
          title: "全员地铁/公交直达展馆",
          passengerCount: 5,
          cars: [],
          transitSegmentDescription: "地铁 3 号线直达（每人 400 分）",
          totalEstimatedPriceCents: 2000,
          estimatedDurationMinutes: 38,
          perPersonEstimatedCents: 400,
          confidence: "mock",
          recommended: false,
        },
      ],
      notifyMemberIds: [
        "member-a",
        "member-b",
        "member-c",
        "member-d",
        "member-e",
      ],
      requiresUserConfirmation: true,
      confidence: "mock",
    },
  ],
};
