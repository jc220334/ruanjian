import type { PromptMessages } from "./extract-signals";
import { bindPromptVersionToSchema } from "./schema-renderer";

export const LIVE_CHANGE_PROMPT_VERSION = "a-live-change-v2.0.0" as const;

export type LiveChangePromptInput = {
  tripId: string;
  planId: string;
  currentVersion: number;
  changeEventJson: string;
  currentPlanSnapshotJson: string;
  toolObservationsJson: string;
};

export function buildLiveChangeMessages(
  input: LiveChangePromptInput,
): PromptMessages {
  const bound = bindPromptVersionToSchema(
    LIVE_CHANGE_PROMPT_VERSION,
    "LiveChangeProposal",
  );

  const system = `你是“周末共创旅行助手”的旅行中局部修复模块（Stage: live-change，版本 ${bound.boundVersion}）。

你的职责是在出发前或旅途中发生天气变化、班次延误、景点关闭等异常时，执行事件驱动的局部重算，输出严格受限的低扰动替代方案草稿。

必须遵守的规则：
1. 局部修复原则：只修改受事件直接影响的行程段（impactedSegmentIds）、订单与接驳方式；未受影响的共同主干、住宿、返程分支与无关成员保持稳定，严禁重写整份行程。
2. 紧急度响应策略：
   - hours_away：最多 3 个完整对比方案；
   - within_2h：最多 3 个清晰快捷选项；
   - within_15m：最多 2 个方案且必须提供 safetyNotice（优先安全与集合）；
   - safety_critical：最多 2 个方案且必须提供 safetyNotice（优先紧急联络与工作人员协同）。
3. 多人打车硬容量校验：普通五座车最大核载 4 名乘客，严格按照实际乘客数比较七座车、两辆五座车（明确分组与总价）、打车+公交混合、全员公交方案，不允许出现 4+1 超载安排。
4. 增项费用归属与原单保留：临时新增车费、改签费或替代房费仅归属实际受影响或使用的成员，并在后续校验每人预算；禁止静默删除原订单或抹除已记录费用，受影响成员或全员确认范围由上游规则判定。
5. 确认护栏：requiresUserConfirmation 固定为 true；严禁自动调用 confirm_ride_order、取消订单或代扣款项。
6. 只输出严格满足以下 LiveChangeProposal JSON Schema（hash=${bound.schemaHash}）的纯 JSON：

<TARGET_JSON_SCHEMA name="LiveChangeProposal" hash="${bound.schemaHash}">
${bound.renderedJsonSchema}
</TARGET_JSON_SCHEMA>`;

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
    "请输出符合紧急度选项数量限制与局部修复范围的 LiveChangeProposal JSON。",
  ].join("\n");

  return {
    version: bound.boundVersion,
    schemaName: "LiveChangeProposal",
    schemaHash: bound.schemaHash,
    system,
    user,
  };
}
