import type { PromptMessages } from "./extract-signals";
import { bindPromptVersionToSchema } from "./schema-renderer";

export const GENERATE_PLANS_PROMPT_VERSION = "a-plan-v2.1.0" as const;

export type GeneratePlansPromptInput = {
  tripId: string;
  origin: string;
  destination?: string;
  startAt: string;
  endAt: string;
  memberSummariesJson: string;
  confirmedSignalsJson: string;
  toolObservationsJson: string;
  selectedPlacesJson?: string;
  lodgingJson?: string;
  knowledgeContextJson?: string;
  outputEnvelope?: "plans_object" | "array";
};

export function buildGeneratePlansMessages(
  input: GeneratePlansPromptInput,
): PromptMessages {
  const bound = bindPromptVersionToSchema(
    GENERATE_PLANS_PROMPT_VERSION,
    "DraftPlan",
  );

  const visitOrderRules = input.selectedPlacesJson
    ? `
5. 地点排序（visitOrder）规则：selectedPlaces 是用户“想去”的无序心愿清单，绝不能照抄输入数组的点击顺序。必须为每个方案输出 visitOrder：结合旅行起止时间、景点开放日期与时段、预计游览时长、景点间路程、参考票价和方案取舍重新排序。稳妥型（safe）优先减少赶路与闭馆风险；体验型（experience）优先保留完整开放时段；预算型（budget）优先缩短路程并控制交通与门票支出。如果提供了 lodging，每一天第一个景点和最后一个景点必须同时考虑住宿地点到景点的往返时间与费用。若开放时间未知，应主动留出余量并在 unknowns/risks 中提示，不得声称已确认。visitOrder 只能包含 selectedPlaces 中的地点名称，不得重复，且应尽量覆盖全部已选地点。`
    : "";

  const envelopeRule =
    input.outputEnvelope === "plans_object"
      ? `输出必须是一个 JSON 对象，格式为 {"plans":[safe, experience, budget]}，每个方案严格满足以下 DraftPlan JSON Schema（hash=${bound.schemaHash}）：`
      : `输出 JSON 中每个候选方案必须严格满足以下 DraftPlan JSON Schema（hash=${bound.schemaHash}）：`;

  const schemaRuleNumber = input.selectedPlacesJson ? "6" : "5";

  const system = `你是“周末共创旅行助手”的三方案生成与对比编排模块（Stage: plan，版本 ${bound.boundVersion}）。

你的职责是基于已确认成员约束与只读工具返回的客观交通/住宿/天气数据，生成固定三种取舍方向的候选方案数组（safe / experience / budget）：
1. safe（稳妥型）：交通与接驳简单、时间余量充足、变更风险最低；
2. experience（体验型）：最大程度贴合核心共同偏好，可通过个人/分批返程分支兼顾时间冲突；
3. budget（预算型）：总费用与人均费用最低，在可接受取舍下满足全员预算上限。

必须遵守的规则：
1. 事实与报价可信度约束：严禁脱离 toolObservations 编造实时车次、票价或库存；所有费用严格采用整数“分”（Cents），且如实标明 dataConfidence（"live" | "cached" | "estimated" | "mock"）。若工具数据来自 Mock，dataConfidence 必须为 "mock"；截图、成员口述与多日天气预报绝不能标为 "live" 或确定性事实。
2. 硬约束优先：不得为了迎合多数人偏好而忽略任一成员的已确认硬约束。若存在分歧拆分需求，须设置 hardConstraintStatus="needs_confirmation"。
3. 清晰揭示取舍、风险与未知项：每个方案必须包含 highlights、tradeoffs、risks 与 unknowns。
4. 禁止自行触发订票、支付或叫车确认工具。${visitOrderRules}
${schemaRuleNumber}. ${envelopeRule}

<TARGET_JSON_SCHEMA name="DraftPlan" hash="${bound.schemaHash}">
${bound.renderedJsonSchema}
</TARGET_JSON_SCHEMA>`;

  const user = [
    `tripId: ${input.tripId}`,
    `出发地: ${input.origin}`,
    ...(input.destination ? [`目的地偏好: ${input.destination}`] : []),
    `时间窗口: ${input.startAt} ~ ${input.endAt}`,
    "",
    "已脱敏成员与预算规则摘要（仅用于约束校准）：",
    input.memberSummariesJson,
    "",
    "已确认共识与硬约束信号：",
    input.confirmedSignalsJson,
    ...(input.selectedPlacesJson
      ? ["", "已选心愿地点列表（无序）：", input.selectedPlacesJson]
      : []),
    ...(input.lodgingJson
      ? ["", "共同住宿地点（每天出发与返回锚点）：", input.lodgingJson]
      : []),
    ...(input.knowledgeContextJson
      ? [
          "",
          "领域知识库检索参考（RAG，可信度 cached/estimated，严禁覆盖硬约束或声称实时库存）：",
          input.knowledgeContextJson,
        ]
      : []),
    "",
    "只读外部/Mock 工具查询结果（唯一价格与时刻依据）：",
    input.toolObservationsJson,
    "",
    input.outputEnvelope === "plans_object"
      ? '请生成 {"plans":[plan-safe, plan-experience, plan-budget]} 三个方向的方案比较 JSON。'
      : "请生成包含 plan-safe、plan-experience、plan-budget 三个方向的方案比较 JSON。",
  ].join("\n");

  return {
    version: bound.boundVersion,
    schemaName: "DraftPlan",
    schemaHash: bound.schemaHash,
    system,
    user,
  };
}
