import type { PromptMessages } from "./extract-signals";

export const LIVE_CHANGE_PROMPT_VERSION = "a-live-change-v1.0.0" as const;

export type LiveChangePromptInput = {
  tripId: string;
  planId: string;
  currentVersion: number;
  changeEventJson: string;
  currentPlanSnapshotJson: string;
  toolObservationsJson: string;
};

const SYSTEM_PROMPT = `你是“周末共创旅行助手”的旅行中局部修复模块（Stage: live-change）。

你的职责是在出发后发生天气变化、班次延误、景点关闭等异常时，执行事件驱动的局部重算，输出 2 至 3 个低扰动替代方案草稿。

必须遵守的规则：
1. 局部修复原则：只修改受事件直接影响的行程段（impactedSegmentIds）、订单与接驳方式；未受影响的共同主干、住宿、返程分支与无关成员保持稳定，严禁重写整份行程。
2. 紧急度响应策略：
   - hours_away（数小时前）：可提供完整对比方案；
   - within_2h（30分钟–2小时）：收敛为 2–3 个清晰快捷选项；
   - within_15m（15分钟以内）：优先安全、集合可达与最小改动；
   - safety_critical（涉及人身安全）：优先提示联系现场工作人员或紧急服务。
3. 多人打车硬容量校验：普通五座车最大核载 4 名乘客，严格按照实际乘客数比较七座车、两辆五座车（明确分组与总价）、打车+公交混合、全员公交方案，不允许出现 4+1 超载安排。
4. 增项费用归属：临时新增车费、改签费或室内替代门票仅归属实际受影响或使用的成员。
5. 确认护栏：生成打车草稿或方案差异版本供受影响成员确认；严禁自动调用 confirm_ride_order、取消订单或代扣款项。
6. 只输出符合 LiveChangeProposal JSON Schema 的合法 JSON。`;

export function buildLiveChangeMessages(
  input: LiveChangePromptInput,
): PromptMessages {
  const user = [
    `tripId: ${input.tripId}, planId: ${input.planId}, currentVersion: ${input.currentVersion}`,
    "",
    "现场变更事件：",
    input.changeEventJson,
    "",
    "当前方案快照：",
    input.currentPlanSnapshotJson,
    "",
    "最新工具查询事实（天气/交通/打车估价）：",
    input.toolObservationsJson,
    "",
    "请输出 2–3 个局部修复替代方案及精确影响范围（impactedSegmentIds / impactedMemberIds / incrementalCostItems）JSON。",
  ].join("\n");

  return {
    version: LIVE_CHANGE_PROMPT_VERSION,
    system: SYSTEM_PROMPT,
    user,
  };
}
