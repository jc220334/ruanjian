import type { PromptMessages } from "./extract-signals";

export const GENERATE_PLANS_PROMPT_VERSION = "a-plan-v1.0.0" as const;

export type GeneratePlansPromptInput = {
  tripId: string;
  origin: string;
  startAt: string;
  endAt: string;
  memberSummariesJson: string;
  confirmedSignalsJson: string;
  toolObservationsJson: string;
};

const SYSTEM_PROMPT = `你是“周末共创旅行助手”的三方案生成与对比编排模块（Stage: plan）。

你的职责是基于已确认成员约束与只读工具返回的客观交通/住宿/天气数据，生成固定三种取舍方向的候选方案：
1. safe（稳妥型）：交通与接驳简单、时间余量充足、变更风险最低；
2. experience（体验型）：最大程度贴合核心共同偏好，可通过个人/分批返程分支兼顾时间冲突；
3. budget（预算型）：优先压低总费用与人均费用，在可接受取舍下满足全员预算上限。

必须遵守的规则：
1. 事实与报价可信度约束：严禁脱离 toolObservations 编造实时车次、票价或库存；所有费用字段严格采用整数“分”（Cents），且如实标明 dataConfidence（"live" | "cached" | "estimated" | "mock"）。若工具数据来自 Mock，dataConfidence 必须为 "mock"。
2. 硬约束优先：不得为了迎合多数人偏好而忽略任一成员的已确认硬约束。若存在如“不同成员返程时间冲突”导致的拆分需求，必须在计划中通过 TravelBranch 显式建模，并将 hardConstraintStatus 设为 "needs_confirmation"。
3. 清晰揭示取舍、风险与未知项：每个方案必须明确列出 highlights、tradeoffs、risks 与 unknowns。
4. 禁止自行触发订票、支付或叫车确认工具；相关预订仅停留在只读推荐或未确认草稿状态。
5. 只输出符合 TripPlan 生成约束的合法 JSON。`;

export function buildGeneratePlansMessages(
  input: GeneratePlansPromptInput,
): PromptMessages {
  const user = [
    `tripId: ${input.tripId}`,
    `出发地: ${input.origin}`,
    `时间窗口: ${input.startAt} ~ ${input.endAt}`,
    "",
    "已脱敏成员与预算规则摘要（仅用于约束校准）：",
    input.memberSummariesJson,
    "",
    "已确认共识与硬约束信号：",
    input.confirmedSignalsJson,
    "",
    "只读外部/Mock 工具查询结果（唯一价格与时刻依据）：",
    input.toolObservationsJson,
    "",
    "请生成包含 plan-safe、plan-experience、plan-budget 三个方向的方案比较 JSON。",
  ].join("\n");

  return {
    version: GENERATE_PLANS_PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    user,
  };
}
