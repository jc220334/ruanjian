# B2-03 / B2-04 候选方案与最终行程

> 规则来源：[ROLE_A_TASK2_RULES.md](ROLE_A_TASK2_RULES.md)

## 1. B2-03 候选方案持久化

```text
POST /api/trips/{tripId}/ai/plans/generate
```

数据库模式下，AI生成完成后会保存三套候选：

- `safe`
- `experience`
- `budget`

候选按 `tripId + type` 幂等更新。响应中的：

```json
{
  "savedToCandidates": true
}
```

表示可以立即调用 `GET /api/trips/{tripId}/plans` 获取候选列表。

候选保存不等于生成最终行程，也不等于发布版本。

## 2. B2-04 生成并保存最终行程

```text
POST /api/trips/{tripId}/plans/{planId}/finalize
```

请求可携带当前的版本号：

```json
{
  "baseVersion": 0
}
```

接口会：

1. 读取已保存的候选方案；
2. 校验成员、日期、硬约束、冲突和报价来源；
3. 生成共同行程段、个人分支、费用、风险和任务；
4. 校验团队费用等于个人费用之和；
5. 将完整 `TripPlan` 写入 `Plan.finalPayloadJson`；
6. 返回发布前确认摘要。

该接口固定：

```json
{
  "savedToPlan": true,
  "autoPublished": false
}
```

它不会自动发布、购票、支付或派车。

## 3. 成功响应

```json
{
  "ok": true,
  "savedToPlan": true,
  "autoPublished": false,
  "finalPlan": {
    "tripId": "trip-id",
    "planId": "plan-id",
    "sharedSegments": [],
    "branches": [],
    "costItems": [],
    "totals": {
      "teamTotalCents": 0,
      "memberTotals": []
    },
    "risks": [],
    "tasks": []
  },
  "publishable": true,
  "blockingConflictIds": [],
  "confirmationSummary": {}
}
```

`publishable=false` 表示可以查看最终行程预览，但还不能发布。

## 4. 发布

最终行程保存后，发起人仍需调用：

```text
POST /api/trips/{tripId}/plans/{planId}/select
```

并提交 `userConfirmed=true` 和当前 `baseVersion`。发布服务会：

- 再次校验阻塞冲突；
- 检查 `finalPayloadJson` 存在；
- 生成不可变版本快照；
- 更新当前版本；
- 将方案同步到最终页。

## 5. 主要错误

| 状态 | 错误码 | 含义 |
|---|---|---|
| `400` | `INVALID_REQUEST` | 参数不合法 |
| `403` | `FORBIDDEN` | 当前成员无权操作 |
| `404` | `PLAN_NOT_FOUND` | 找不到候选方案 |
| `409` | `VERSION_CONFLICT` | 基准版本已过期 |
| `409` | `UNRESOLVED_HARD_CONSTRAINT` | 候选方案违反硬约束 |
| `409` | `QUOTE_EXPIRED` | 引用报价已过期 |
| `409` | `TRIP_COMPLETED_LOCKED` | 旅行已完成锁定 |
| `422` | `FINALIZATION_FAILED` | 最终行程最低字段或费用校验失败 |

## 6. C 端接入顺序

```text
生成三套方案
  → 刷新候选列表
  → 用户选择候选方案
  → 调用 finalize
  → 展示最终行程和 confirmationSummary
  → 发起人确认并发布
  → 跳转最终页
```

如果 `publishable=false`，页面应展示 `blockingReasons`，并提供返回共识板处理冲突的入口。
