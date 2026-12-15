import type {
  FinalTripPlan,
  MemberSignal,
  MemberSummary,
  PlanSummary,
  TripWorkspace,
} from "@/types/trip";

export const DEMO_TRIP_ID = "demo-five-person";
export const DEMO_ORGANIZER_ID = "member-a";
export const DEMO_TRIP_PATH = `/trips/${DEMO_TRIP_ID}`;

const allMemberIds = [
  "member-a",
  "member-b",
  "member-c",
  "member-d",
  "member-e",
];

const createdAt = "2026-11-30T09:00:00+08:00";
const updatedAt = "2026-12-01T10:00:00+08:00";

export const demoMembers: MemberSummary[] = [
  {
    id: "member-a",
    tripId: DEMO_TRIP_ID,
    name: "小张",
    role: "organizer",
    budgetStatus: "within",
    ageBand: "age_16_plus",
    maxBudgetCents: 40000,
    createdAt,
    updatedAt,
  },
  {
    id: "member-b",
    tripId: DEMO_TRIP_ID,
    name: "小王",
    role: "member",
    budgetStatus: "within",
    ageBand: "age_16_plus",
    maxBudgetCents: 60000,
    createdAt,
    updatedAt,
  },
  {
    id: "member-c",
    tripId: DEMO_TRIP_ID,
    name: "小李",
    role: "member",
    budgetStatus: "within",
    ageBand: "age_16_plus",
    maxBudgetCents: 80000,
    createdAt,
    updatedAt,
  },
  {
    id: "member-d",
    tripId: DEMO_TRIP_ID,
    name: "小陈",
    role: "member",
    budgetStatus: "within",
    ageBand: "age_16_plus",
    maxBudgetCents: 50000,
    createdAt,
    updatedAt,
  },
  {
    id: "member-e",
    tripId: DEMO_TRIP_ID,
    name: "小周",
    role: "member",
    budgetStatus: "within",
    ageBand: "age_16_plus",
    maxBudgetCents: 50000,
    createdAt,
    updatedAt,
  },
];

export const demoSignals: MemberSignal[] = [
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
    updatedAt,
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
    updatedAt,
  },
  {
    id: "signal-comfort-hotel",
    memberId: "member-c",
    kind: "preference",
    hardness: "soft",
    status: "pending",
    content: "希望住宿舒适一些，差价可以自担",
    source: {
      type: "chat",
      label: "群聊原文",
      quote: "住宿别太将就吧，贵一点我自己补",
    },
    updatedAt,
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
    updatedAt,
  },
  {
    id: "signal-rain",
    memberId: "member-e",
    kind: "availability",
    hardness: "soft",
    status: "confirmed",
    content: "希望核心景点共同抵达，下雨时接受室内备选",
    source: {
      type: "member_input",
      label: "成员补充",
      quote: "下雨的话去室内也行，但大家最好一起到",
    },
    updatedAt,
  },
];

export const demoWorkspace: TripWorkspace = {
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
  members: demoMembers.map(
    ({ id, name, role, budgetStatus, ageBand }) => ({
      id,
      name,
      role,
      budgetStatus,
      ageBand,
    }),
  ),
  signals: demoSignals,
  consensus: {
    agreed: [
      "大家想看海和拍照",
      "可以接受高铁出行",
      "5人共同出发",
      "下雨时可以接受室内备选",
    ],
    conflicts: [
      {
        id: "conflict-return-time",
        severity: "blocking",
        title: "返程时间冲突",
        description: "小王要求20:00前到家，小李21:00后才能返程。",
        memberIds: ["member-b", "member-c"],
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      },
      {
        id: "warning-rain",
        severity: "warning",
        title: "周日下午可能下雨",
        description: "户外拍照活动可能需要切换为室内展馆。",
        memberIds: ["member-d", "member-e"],
        resolutionStatus: "unresolved",
        confirmedByMemberIds: [],
        declinedByMemberIds: [],
      },
    ],
    unknowns: [
      {
        id: "unknown-split-return",
        question: "小王和小李是否接受分两批返程？",
        affectedMemberIds: ["member-b", "member-c"],
      },
    ],
  },
  nextPage: `${DEMO_TRIP_PATH}/plans`,
};

export const demoPlans: PlanSummary[] = [
  {
    id: "plan-safe",
    type: "safe",
    title: "稳妥型",
    destination: "近郊古镇",
    summary: "交通简单，返程时间宽裕，适合优先降低变化风险。",
    estimatedTotalCostCents: 178000,
    estimatedPerPersonRangeCents: {
      min: 28000,
      max: 48000,
    },
    memberCosts: [
      {
        memberId: "member-a",
        estimatedCostCents: 28000,
        budgetStatus: "within",
      },
      {
        memberId: "member-b",
        estimatedCostCents: 46000,
        budgetStatus: "within",
      },
      {
        memberId: "member-c",
        estimatedCostCents: 48000,
        budgetStatus: "within",
      },
      {
        memberId: "member-d",
        estimatedCostCents: 28000,
        budgetStatus: "within",
      },
      {
        memberId: "member-e",
        estimatedCostCents: 28000,
        budgetStatus: "within",
      },
    ],
    durationText: "高铁往返约3小时",
    hardConstraintStatus: "passed",
    blockingConflictIds: [],
    dataConfidence: "mock",
    highlights: ["换乘少", "返程选择多", "费用最低且稳定"],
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
    estimatedPerPersonRangeCents: {
      min: 33000,
      max: 51000,
    },
    memberCosts: [
      {
        memberId: "member-a",
        estimatedCostCents: 33000,
        budgetStatus: "within",
      },
      {
        memberId: "member-b",
        estimatedCostCents: 48000,
        budgetStatus: "within",
      },
      {
        memberId: "member-c",
        estimatedCostCents: 51000,
        budgetStatus: "within",
      },
      {
        memberId: "member-d",
        estimatedCostCents: 33000,
        budgetStatus: "within",
      },
      {
        memberId: "member-e",
        estimatedCostCents: 33000,
        budgetStatus: "within",
      },
    ],
    durationText: "高铁往返约4小时",
    hardConstraintStatus: "needs_confirmation",
    blockingConflictIds: ["conflict-return-time"],
    dataConfidence: "mock",
    highlights: ["海边拍照", "共同体验完整", "短距骑行与打车可分支"],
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
    estimatedPerPersonRangeCents: {
      min: 26000,
      max: 39000,
    },
    memberCosts: [
      {
        memberId: "member-a",
        estimatedCostCents: 26000,
        budgetStatus: "within",
      },
      {
        memberId: "member-b",
        estimatedCostCents: 39000,
        budgetStatus: "within",
      },
      {
        memberId: "member-c",
        estimatedCostCents: 39000,
        budgetStatus: "within",
      },
      {
        memberId: "member-d",
        estimatedCostCents: 26000,
        budgetStatus: "within",
      },
      {
        memberId: "member-e",
        estimatedCostCents: 26000,
        budgetStatus: "within",
      },
    ],
    durationText: "高铁往返约5小时",
    hardConstraintStatus: "passed",
    blockingConflictIds: [],
    dataConfidence: "mock",
    highlights: ["总费用最低", "海边活动可保留"],
    tradeoffs: ["周六出发时间较早"],
    risks: ["行程紧凑，现场缓冲较少"],
    unknowns: [],
  },
];

type FinalPlanFixture = {
  planId: string;
  title: string;
  sharedRailCents: number;
  hotelCents: number;
  activityCents: number;
  earlyTaxiCents: number;
  lateTaxiCents: number;
  activityTitle: string;
  riskTitle: string;
  riskDescription: string;
};

function buildFinalPlan(fixture: FinalPlanFixture): FinalTripPlan {
  const plan = demoPlans.find((item) => item.id === fixture.planId);

  if (!plan) {
    throw new Error(`Unknown demo plan: ${fixture.planId}`);
  }

  const memberTotals = plan.memberCosts.map((item) => ({
    memberId: item.memberId,
    costCents: item.estimatedCostCents,
  }));

  return {
    tripId: DEMO_TRIP_ID,
    planId: plan.id,
    title: fixture.title,
    status: "confirmed",
    version: 1,
    isDemo: true,
    sharedSegments: [
      {
        id: `${plan.id}-outbound`,
        startAt: "2026-12-05T14:35:00+08:00",
        endAt: "2026-12-05T17:02:00+08:00",
        title: "北京南 → 目的地",
        location: "G1234",
        participantIds: allMemberIds,
        status: "planned",
      },
      {
        id: `${plan.id}-sunday`,
        startAt: "2026-12-06T09:00:00+08:00",
        endAt: "2026-12-06T17:30:00+08:00",
        title: fixture.activityTitle,
        location: plan.destination,
        participantIds: allMemberIds,
        status: "planned",
      },
    ],
    branches: [
      {
        id: `${plan.id}-early-return`,
        kind: "return_transport",
        title: "小王提前返程",
        participantIds: ["member-b"],
        startAt: "2026-12-06T18:10:00+08:00",
        endAt: "2026-12-06T19:34:00+08:00",
        detail: "G1234二等座",
        status: "planned",
      },
      {
        id: `${plan.id}-regular-return`,
        kind: "return_transport",
        title: "小张、小陈、小周常规返程",
        participantIds: ["member-a", "member-d", "member-e"],
        startAt: "2026-12-06T19:00:00+08:00",
        endAt: "2026-12-06T20:00:00+08:00",
        detail: "常规返程高铁",
        status: "planned",
      },
      {
        id: `${plan.id}-late-return`,
        kind: "return_transport",
        title: "小李晚班返程",
        participantIds: ["member-c"],
        startAt: "2026-12-06T21:20:00+08:00",
        endAt: "2026-12-06T22:44:00+08:00",
        detail: "晚班高铁二等座",
        status: "planned",
      },
    ],
    costItems: [
      {
        id: `${plan.id}-cost-rail`,
        title: "共同返程高铁",
        amountCents: fixture.sharedRailCents,
        scope: "shared",
        participantIds: allMemberIds,
        source: "mock",
      },
      {
        id: `${plan.id}-cost-hotel`,
        title: "共同住宿",
        amountCents: fixture.hotelCents,
        scope: "shared",
        participantIds: allMemberIds,
        source: "mock",
      },
      {
        id: `${plan.id}-cost-activity`,
        title: "共同门票与活动",
        amountCents: fixture.activityCents,
        scope: "shared",
        participantIds: allMemberIds,
        source: "mock",
      },
      {
        id: `${plan.id}-cost-early-taxi`,
        title: "小王返程交通",
        amountCents: fixture.earlyTaxiCents,
        scope: "branch",
        participantIds: ["member-b"],
        source: "mock",
      },
      {
        id: `${plan.id}-cost-late-taxi`,
        title: "小李返程交通",
        amountCents: fixture.lateTaxiCents,
        scope: "branch",
        participantIds: ["member-c"],
        source: "mock",
      },
    ],
    totals: {
      teamTotalCents:
        fixture.sharedRailCents +
        fixture.hotelCents +
        fixture.activityCents +
        fixture.earlyTaxiCents +
        fixture.lateTaxiCents,
      memberTotals,
    },
    risks: [
      {
        id: `${plan.id}-risk`,
        severity: "medium",
        title: fixture.riskTitle,
        description: fixture.riskDescription,
      },
    ],
    tasks: [
      {
        id: `${plan.id}-task-hotel`,
        title: "确认住宿订单",
        ownerMemberId: "member-a",
        dueAt: "2026-12-02T20:00:00+08:00",
        status: "todo",
      },
    ],
  };
}

export const demoFinalPlans: Record<string, FinalTripPlan> = {
  "plan-safe": buildFinalPlan({
    planId: "plan-safe",
    title: "近郊古镇周末",
    sharedRailCents: 75000,
    hotelCents: 35000,
    activityCents: 30000,
    earlyTaxiCents: 18000,
    lateTaxiCents: 20000,
    activityTitle: "古镇漫步与共同午餐",
    riskTitle: "周末游客较多",
    riskDescription: "热门街区可能排队，应预留机动时间。",
  }),
  "plan-experience": buildFinalPlan({
    planId: "plan-experience",
    title: "青岛海边周末",
    sharedRailCents: 90000,
    hotelCents: 45000,
    activityCents: 30000,
    earlyTaxiCents: 15000,
    lateTaxiCents: 18000,
    activityTitle: "海边拍照与共同午餐",
    riskTitle: "周日下午可能下雨",
    riskDescription: "户外拍照活动可能需要切换为室内展馆。",
  }),
  "plan-budget": buildFinalPlan({
    planId: "plan-budget",
    title: "秦皇岛省钱周末",
    sharedRailCents: 65000,
    hotelCents: 35000,
    activityCents: 30000,
    earlyTaxiCents: 13000,
    lateTaxiCents: 13000,
    activityTitle: "海边散步与简餐",
    riskTitle: "行程时间较紧",
    riskDescription: "早班车和返程衔接缓冲较少。",
  }),
};
