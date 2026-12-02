# B-005 费用账本服务

> 状态：核心实现完成
>
> 分支：`feature/backend-core`

## 1. 已实现能力

- 共同、分支和个人费用分类；
- 整数“分”均摊；
- 余数按参与成员顺序分配；
- 返程分组费用按实际群体承担；
- 团队总费用汇总；
- 每位成员个人费用汇总；
- 个人预算风险校验；
- 预算金额隐私过滤；
- Mock与数据库两种模式；
- 费用新增、修改和删除。

核心规则来自A：

```text
ai/rules/cost-ledger.ts
```

B不再重新实现分摊公式，而是在费用服务中复用：

```text
computeCostLedger
buildBudgetVisibilityView
```

## 2. 接口

```text
GET    /api/trips/{tripId}/costs
POST   /api/trips/{tripId}/costs
PATCH  /api/trips/{tripId}/costs/{costId}
DELETE /api/trips/{tripId}/costs/{costId}
```

演示旅行：

```text
GET /api/trips/demo-five-person/costs
```

Mock身份：

```text
X-Demo-Member-Id: member-a
```

数据库模式：

```env
TRIP_DATA_MODE=db
```

身份使用HttpOnly成员Cookie。

## 3. 新增费用

请求：

```json
{
  "title": "共同高铁费用",
  "category": "transport",
  "amountCents": 10000,
  "scope": "shared",
  "participantIds": [
    "member-a",
    "member-b",
    "member-c",
    "member-d",
    "member-e"
  ],
  "source": "mock",
  "status": "estimated"
}
```

允许的`scope`：

```text
shared    共同费用
branch    分支费用
personal  个人费用
```

允许的`status`：

```text
estimated
confirmed
paid
```

## 4. 权限

| 操作 | 规则 |
|---|---|
| 添加共同费用 | 仅发起人 |
| 添加分支费用 | 创建人必须属于该分支 |
| 添加个人费用 | 只能绑定本人 |
| 修改共同费用 | 仅发起人 |
| 修改分支或个人费用 | 必须属于相关成员 |
| 删除费用 | 与修改权限相同 |

发起人不能静默修改其他人的个人或分支费用。

## 5. 分摊规则

共同费用：

```text
每位成员费用 = 总金额 / 参与人数
余数按participantIds顺序依次多1分
```

分支费用：

```text
只由该分支participantIds承担
```

个人费用：

```text
只由本人承担
```

验收条件：

```text
团队总费用 === 所有成员个人费用之和
```

## 6. 预算隐私

查看费用账本时：

- 所有成员可以看到团队总费用和共享费用；
- 每名成员可以看到自己的预算、分摊和个人费用；
- 其他成员的预算金额、分摊金额和个人总费用返回`null`；
- 其他成员只显示：

```text
within
at_risk
over
not_shared
```

发起人也不能查看其他成员的预算金额。

## 7. 响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "isDemo": true,
    "items": [],
    "teamTotalCents": 198000,
    "memberBudgets": [
      {
        "memberId": "member-a",
        "maxBudgetCents": 40000,
        "sharedCents": 33000,
        "branchCents": 0,
        "personalCents": 0,
        "totalCents": 33000,
        "withinBudget": true,
        "budgetRiskStatus": "within",
        "isRedactedForViewer": false
      }
    ],
    "overBudgetMemberIds": []
  }
}
```

其他人的金额字段返回`null`。

## 8. 数据模型

新增Prisma对象：

```text
CostItem
```

保存：

- 旅行；
- 标题和分类；
- 金额分；
- 费用范围；
- 承担成员；
- 付款人；
- 数据可信度；
- 结算状态。

`participantIds`以JSON字符串保存，读取时解析。

## 9. 测试

已覆盖：

- 团队总额与个人合计；
- 其他成员预算脱敏；
- 普通成员不能创建共同费用；
- 个人费用只能绑定本人；
- 成员可以更新自己的费用；
- 删除后重新计算；
- 数据库101分两人分摊为51分和50分；
- 数据库成员权限隔离。

## 10. 后续接入

- C最终页接入`GET /costs`；
- 方案页展示个人费用时继续使用脱敏后的视图；
- 订单支付后更新`status=paid`；
- B-007变更后统一重算费用；
- 正式产品接入支付和退款流水。
