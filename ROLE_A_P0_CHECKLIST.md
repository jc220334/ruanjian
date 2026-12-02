# A-001 一页 P0 流程与验收检查表

> 维护人：A（产品与 AI 编排负责人）  
> 演示场景：`tripId = "demo-five-person"`（2026-12-05T14:00:00+08:00 ～ 2026-12-06T20:00:00+08:00，北京出发 5 人周末游）  
> 规则基线：[ROLE_A_CONFIRMATION.md](ROLE_A_CONFIRMATION.md)、[PROTOTYPE.md](PROTOTYPE.md#L236-L248)、[API_CONTRACT.md](API_CONTRACT.md)

---

## 1. P0 端到端主流程

```text
① 创建旅行（1–2 分钟需求卡）
  → ② 分享链接成员补充（免注册昵称加入，可暂不填预算）
  → ③ 群聊/截图结构化提取（出处高亮 + PII 脱敏 + 注入隔离 + 纠错）
  → ④ 共识板（硬约束并集 / 软偏好 / 未知项 / 受影响成员确认冲突）
  → ⑤ 三方案对比（稳妥型 / 体验型 / 预算型，显式标注 mock 与风险）
  → ⑥ 最终方案控制台（共同主干 + 个人分支 + 分层账本 + 三视图隔离）
  → ⑦ 行中局部变更（周日降雨 5 人临时打车比选 + 确认后递增版本 + 定向通知）
```

---

## 2. 一页验收检查表（全部满足即为 P0 达标）

| 序号 | 检查项 | 验收通过标准 | 自动化验证依据 |
|---:|---|---|---|
| 1 | 需求采集与创建 | 支持核心必填 + “不确定”选项；人数 ≤ 0 或 `endAt <= startAt` 返回 `400`；带时区 ISO 8601 (`+08:00`) | `ai-schemas.test.ts`、`api-contract.test.ts` |
| 2 | 群聊与截图提取 | 每条信号带 `source` / `evidence`（截图带坐标或 `full_image`）；手机号等 PII 入模脱敏；群聊文本注入 100% 不触发工具；支持确认/纠错/拒绝 | `ai-eval-runner.test.ts`（24 文本 + 4 视觉）、`ai-vision.test.ts` |
| 3 | 硬约束与权限隔离 | 硬约束取全员并集；普通成员只改本人信号；**发起人严禁擅自改写他人硬约束（`403`）**；未知项不推定为同意 | `ai-v1-confirmations.test.ts`、`ai-b006-b007-reacceptance.test.ts` |
| 4 | 阻塞冲突与分支确认 | 存在 `blocking` 未解决冲突禁止发布（`409`）；受影响成员逐一确认；任一拒绝保持 `declined` 不可被他人接受覆盖；`warning` 不阻塞 | `ai-rules.test.ts`、`ai-b006-b007-reacceptance.test.ts` |
| 5 | 三方案与可信度透明 | 固定返回 `safe` / `experience` / `budget` 三套；预算型 ≤ 稳妥型 ≤ 体验型（参考取舍）；Mock 数据禁标 `live` 实时价 | `ai-eval-runner.test.ts`、`ai-pipeline-gaps.test.ts` |
| 6 | 共同主干与分层账本 | 共同主干与个人返程分支同源；`shared` / `branch` / `personal` 整数分均摊余数守恒，**团队总额 === 个人总费用之和**；个人预算上限 `maxBudgetCents` 仅本人可见 | `ai-rules.test.ts`、`b005-cost-ledger.test.ts` |
| 7 | 五人打车与人工确认 | 普通五座车严禁 > 4 人；5 人依次比较七座(max6)/两辆车(分车明细)/部分打车+公交/公交/调整集合；订单草稿不派车；确认前强制复价校验，令牌单次使用后防重放 | `b006-travel-options.test.ts`、`ai-b006-b007-reacceptance.test.ts` |
| 8 | 行中局部变更与版本 | 雨天只改受影响段，未受影响去程与返程分支不动；仅受影响成员确认并接收定向通知；发布递增版本号且旧版本只读；`completed` 后锁定 | `b007-change-notifications.test.ts`、`ai-b006-b007-reacceptance.test.ts` |
