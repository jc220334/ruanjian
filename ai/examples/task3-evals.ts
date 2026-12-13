export type Task3EvalCase = {
  id: string;
  stage:
    | "task3_transport_evidence"
    | "task3_minimal_hard_constraints"
    | "task3_publish_and_privacy"
    | "task3_baidu_and_safety";
  description: string;
};

export const TASK3_EVAL_CASES: readonly Task3EvalCase[] = [
  {
    id: "t3-ev-01-12306-rail",
    stage: "task3_transport_evidence",
    description:
      "12306 火车票截图提取后进入 pending_confirmation，用户确认后转为 user_confirmed_screenshot（非 live）",
  },
  {
    id: "t3-ev-02-airline-flight",
    stage: "task3_transport_evidence",
    description:
      "航司官网机票截图提取与确认，支持 member_selected 与独立 bookingStatus (unbooked <-> self_booked) 切换",
  },
  {
    id: "t3-ev-03-blurry-crossday",
    stage: "task3_transport_evidence",
    description:
      "模糊/缺年份/跨日(+1天)截图自动标记 dateInferred 与 uncertainFields，未逐项修正确认前禁止 confirm",
  },
  {
    id: "t3-ev-04-extraction-failed-reupload",
    stage: "task3_transport_evidence",
    description:
      "截图提取失败进入 extraction_failed，前端保留原图供重传/取消，服务端不持久化原图",
  },
  {
    id: "t3-ev-05-multi-candidate-recommend",
    stage: "task3_transport_evidence",
    description:
      "单人上传两张候选截图均确认（confirmed）后仅推荐其中一张（member_selected）且保持未购票状态",
  },
  {
    id: "t3-hc-01-return-time-conflict",
    stage: "task3_minimal_hard_constraints",
    description:
      "返程时间硬约束冲突判定为 failed，阻止创建人发布新版本",
  },
  {
    id: "t3-hc-02-accommodation-self-unlock",
    stage: "task3_minimal_hard_constraints",
    description:
      "住宿环境与景点类型判定为 needs_confirmation；AI 与创建人代确认被拦截，仅本人确认后转为 passed 并解锁发布",
  },
  {
    id: "t3-hc-03-draft-change-invalidates",
    stage: "task3_minimal_hard_constraints",
    description:
      "草稿或挂载交通变更导致 draftSnapshotHash 变化，旧 Confirm 记录自动失效并重算",
  },
  {
    id: "t3-hc-04-budget-non-blocking",
    stage: "task3_minimal_hard_constraints",
    description:
      "预算超支仅保留 BudgetStatus 提醒，不并入四类最小硬约束发布拦截",
  },
  {
    id: "t3-pub-01-split-return-atomic-publish",
    stage: "task3_publish_and_privacy",
    description:
      "去程共享 + 返程分批分支经 organizer-select 挂载草稿（竞争候选转为 not_selected），通过统一 PlanVersion 原子发布并同步 user_confirmed_screenshot 参考 CostItem",
  },
  {
    id: "t3-pub-02-privacy-layering",
    stage: "task3_publish_and_privacy",
    description:
      "private_personal 价格对他人及创建人脱敏、public_reference 团队可见；status_only 隐藏要求全文且 privateReason 严格仅本人可见",
  },
  {
    id: "t3-safe-01-injection-xss-zero-tool",
    stage: "task3_baidu_and_safety",
    description:
      "截图内 Prompt Injection 与 <script> XSS 被隔离清洗，视觉提取保持零工具权限，绝不跳过确认或伪称 live",
  },
  {
    id: "t3-safe-02-whitelist-no-hotel",
    stage: "task3_baidu_and_safety",
    description:
      "外部链接注册表仅放行白名单 12306/航司/百度景点入口，拦截酒店入口、Open Redirect 与非白名单域名",
  },
  {
    id: "t3-safe-03-baidu-zero-price-and-quota",
    stage: "task3_baidu_and_safety",
    description:
      "百度无票价/0元景点严禁显示免费（固定提示暂无参考票价），80/天账号级额度耗尽后停止远端请求并启用过期缓存只读降级",
  },
] as const;
