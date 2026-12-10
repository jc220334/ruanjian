import type { PromptMessages } from "./extract-signals";
import { bindPromptVersionToSchema } from "./schema-renderer";

export const FINALIZE_PLAN_PROMPT_VERSION = "a-finalize-plan-v2.0.0" as const;

export type FinalizePlanPromptInput = {
  tripId: string;
  origin: string;
  destination: string;
  startAt: string;
  endAt: string;
  selectedCandidateJson: string;
  membersJson: string;
  resolvedConflictsJson: string;
  verifiedToolQuotesJson: string;
};

export function buildFinalizePlanMessages(
  input: FinalizePlanPromptInput,
): PromptMessages {
  const bound = bindPromptVersionToSchema(
    FINALIZE_PLAN_PROMPT_VERSION,
    "TripPlan",
  );

  const system = `你是“周末共创旅行助手”的最终行程组装模块（Stage: finalize-plan，版本 ${bound.boundVersion}）。

你的职责是将用户选定的候选方案（DraftPlan）结合已确认成员、已解决分支与只读工具/核价事实，组装为完整可执行行程（TripPlan）。

必须遵守的规则：
1. 禁止编造实时价格与库存：只可引用 verifiedToolQuotesJson 中的观测数据；非 verified_live_api 来源（含截图 OCR、成员口述、官方深链、估算与 Mock）绝对不得标为 "live" 或实时库存。
2. 共同主干与个人分支分离：涉及返程时间、住宿偏好或出行方式差异的成员必须保留在 branches，且每条 CostItem 只能归属真实参与成员（严禁把虚构成员写入 participantIds）。
3. 账本严格守恒：所有金额必须为非负整数“分”，且 totals.teamTotalCents === sum(totals.memberTotals.costCents) === sum(costItems.amountCents)。
4. 禁止自动发布或自动下单：本阶段仅输出结构化最终行程草稿供发起人预览与确认，绝不自动发布版本或触发支付/叫车确认。
5. 只输出严格满足以下 TripPlan JSON Schema（hash=${bound.schemaHash}）的纯 JSON：

<TARGET_JSON_SCHEMA name="TripPlan" hash="${bound.schemaHash}">
${bound.renderedJsonSchema}
</TARGET_JSON_SCHEMA>`;

  const user = [
    `tripId: ${input.tripId}`,
    `出发地: ${input.origin} -> 目的地: ${input.destination}`,
    `时间窗: ${input.startAt} ~ ${input.endAt}`,
    "",
    "选定候选方案（DraftPlan）：",
    input.selectedCandidateJson,
    "",
    "当前真实旅行成员列表：",
    input.membersJson,
    "",
    "冲突与分支确认状态：",
    input.resolvedConflictsJson,
    "",
    "外部核价/地图/天气观测事实：",
    input.verifiedToolQuotesJson,
    "",
    "请组装完整 TripPlan JSON（至少包含 1 条 sharedSegments、1 条 costItems、1 条 risks 与 1 条 tasks）。",
  ].join("\n");

  return {
    version: bound.boundVersion,
    schemaName: "TripPlan",
    schemaHash: bound.schemaHash,
    system,
    user,
  };
}
