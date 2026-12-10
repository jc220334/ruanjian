# B2-02 材料确认后写回

> 状态：数据库模式与演示模式均已实现
>
> 规则来源：[ROLE_A_TASK2_RULES.md](ROLE_A_TASK2_RULES.md)

## 1. 接口

```text
POST /api/trips/{tripId}/materials/apply
```

只处理用户已经逐条核对过的提取结果。调用该接口不会自动确认模型生成的候选；
`skip` 条目保持未写入，`reject` 条目以否定状态保留来源。

## 2. 请求

```json
{
  "idempotencyKey": "material-run-001-confirmed",
  "expectedWorkspaceUpdatedAt": "2026-12-04T10:00:00+08:00",
  "retainRawMedia": false,
  "decisions": [
    {
      "candidateId": "candidate-return-time",
      "action": "confirm",
      "targetMemberId": "member-id",
      "kind": "hard_constraint",
      "polarity": "negative",
      "hardness": "hard",
      "content": "周日20:00前必须到家",
      "confidence": 0.94,
      "source": {
        "type": "chat",
        "label": "群聊原文",
        "quote": "我周日20点前必须到家",
        "sourceId": "chat-source-1"
      },
      "evidence": [
        {
          "sourceId": "chat-source-1",
          "quote": "我周日20点前必须到家"
        }
      ],
      "securityFlags": []
    }
  ]
}
```

`action` 可为：

- `confirm`：确认并写入；
- `edit`：按用户修改内容写入；
- `reject`：保留否定记录；
- `skip`：本次忽略，不写入共识板。

## 3. 权限与隐私

- 普通成员只能写入归属自己的信号。
- 发起人不能代其他成员确认、修改或写入硬约束。
- 成员个人预算上限只能由本人确认。
- 响应中的 `updatedMemberBudgets` 只返回当前调用者的预算。
- 原始截图不上传持久化存储，`retainRawMedia` 必须为 `false`。

## 4. 一致性与幂等

- 同一 `idempotencyKey` 重复提交返回 `idempotentReplay=true`，不重复创建信号。
- `expectedWorkspaceUpdatedAt` 落后于最新旅行状态时返回
  `409 MATERIAL_APPLY_CONFLICT`。
- 数据库模式在单个事务中保存信号、冲突、共识和成员预算。
- 重复信号按成员、类型、极性和规范化内容合并，并累计来源证据。

## 5. 响应

响应包含：

- `appliedSignalIds`：新建信号；
- `mergedSignalIds`：合并到已有信号；
- `rejectedSignalIds`：否定信号；
- `skippedCandidateIds`：本次忽略；
- `updatedSignals`：写回后的完整信号列表；
- `consensus`：重新计算的共识、冲突和未知项；
- `lastUpdatedAt`：用于下一次乐观并发校验。

## 6. C 端接入顺序

1. 调用 `/extract` 获取待核对信号。
2. 展示来源、硬约束、预算和低置信度警告。
3. 用户逐条选择确认、修改、否定或忽略。
4. 携带工作区 `lastUpdatedAt` 调用本接口。
5. 成功后刷新 `/workspace`；失败时保留当前输入。

## 7. 主要错误

| 状态 | 错误码 | 含义 |
|---|---|---|
| `400` | `INVALID_REQUEST` | 请求结构或信号内容不合法 |
| `403` | `FORBIDDEN` | 尝试写入他人信号或预算 |
| `409` | `UNRESOLVED_HARD_CONSTRAINT` | 发起人尝试代写他人硬约束 |
| `409` | `MATERIAL_APPLY_CONFLICT` | 共识板已更新，需要刷新 |
| `409` | `TRIP_COMPLETED_LOCKED` | 旅行已完成并锁定 |
