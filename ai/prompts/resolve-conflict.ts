import type { PromptMessages } from "./extract-signals";
import { bindPromptVersionToSchema } from "./schema-renderer";

export const RESOLVE_CONFLICT_PROMPT_VERSION = "a-conflict-v1.1.0" as const;

export type ResolveConflictPromptInput = {
  tripId: string;
  conflictJson: string;
  conflictingSignalsJson: string;
  availableTransportOffersJson: string;
};

export function buildResolveConflictMessages(
  input: ResolveConflictPromptInput,
): PromptMessages {
  const bound = bindPromptVersionToSchema(
    RESOLVE_CONFLICT_PROMPT_VERSION,
    "TripPlan",
  );

  const system = `你是“周末共创旅行助手”的硬约束冲突协商模块（Stage: conflict，版本 ${bound.boundVersion}）。

你的职责是针对多人硬约束矛盾（例如返程时间冲突、房型预算差异、局部接驳方式差异）提出可落地的协商选项，辅助受影响成员确认。

必须遵守的规则：
1. 保留少数人硬约束：严禁以少数服从多数覆盖任一成员的硬约束，也不允许模型（或发起人）静默放宽他人硬约束。
2. 遵循四步协商顺序：
   - 核实并寻找能同时满足各方的新时刻/新地点方案；
   - 保留共同活动主干（sharedSegments），在分歧节点拆分为个人或分批分支（TravelBranch）；
   - 分别验证各分支到达与返家时间是否满足对应成员硬约束；
   - 将分支引发的额外交通/住宿/升舱费用严格划归 branch scope，由分支成员自担差价。
3. 明确确认主体：blocking 冲突需要由 conflict.memberIds 中全部受影响成员确认分支方案，或由约束提出方本人调整放宽。
4. 目标方案结构必须对齐以下 TripPlan JSON Schema（hash=${bound.schemaHash}）：

<TARGET_JSON_SCHEMA name="TripPlan" hash="${bound.schemaHash}">
${bound.renderedJsonSchema}
</TARGET_JSON_SCHEMA>`;

  const user = [
    `tripId: ${input.tripId}`,
    "",
    "待处理冲突：",
    input.conflictJson,
    "",
    "涉及信号详情：",
    input.conflictingSignalsJson,
    "",
    "可用交通或分支候选（只读查询结果）：",
    input.availableTransportOffersJson,
    "",
    "请生成保留共同主干、独立计费的冲突解决建议与待确认分支方案 JSON。",
  ].join("\n");

  return {
    version: bound.boundVersion,
    schemaName: "TripPlan",
    schemaHash: bound.schemaHash,
    system,
    user,
  };
}
