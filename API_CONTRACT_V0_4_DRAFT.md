# API 契约 v0.4 草案

> 状态：A已确认八条核心规则，核心后端接口已实现，待C联调
>
> 稳定基线：[API_CONTRACT.md](API_CONTRACT.md) v0.3
>
> 维护人：B
>
> 消费方：C
>
> 业务确认：A（八条核心规则已确认，见 [ROLE_A_B003_CONFIRMATION.md](ROLE_A_B003_CONFIRMATION.md)）

## 1. 使用说明

本文件只记录v0.4计划新增的接口和字段：

- 分享邀请和成员加入；
- HttpOnly Cookie成员身份；
- 共享状态；
- 版本冲突检测。

### 1.1 A已确认的核心规则

A已确认：

1. 只有发起人可以生成分享链接；
2. 分享链接可重复使用，第一版不设置过期时间；
3. 普通成员只能修改自己的信号；
4. 发起人不能静默修改他人的硬约束；
5. 只有发起人可以发布方案；
6. 阻塞冲突未解决时不能发布方案；
7. 每次发布生成新的方案版本；
8. 个人预算金额只对本人可见。

其他邀请失效、版本历史展示、提示级冲突和费用公开细节仍待后续确认。

### 1.2 当前执行边界

- C继续使用v0.3的Mock接口；
- B可以开始实现数据库、成员加入、权限、共享状态和版本逻辑；
- v0.4未确认字段在实现和联调前不冻结；
- 本文件中的接口不得被描述为已上线能力。

## 2. 身份与会话

### 2.1 Mock身份

C在`sessionStorage`中按`tripId`保存演示成员ID，并携带：

```text
X-Demo-Member-Id: member-a
```

该请求头只在`TRIP_DATA_MODE=mock`时生效。

### 2.2 正式身份

B使用HttpOnly Cookie保存成员会话：

```text
Set-Cookie: trip_member_session=<opaque-token>; HttpOnly; SameSite=Lax; Path=/
```

要求：

- 前端不能读取Cookie内容；
- Cookie只保存不透明会话令牌；
- 数据库保存令牌哈希；
- 退出时清空Cookie和服务端会话；
- `shareToken`只用于加入旅行，不能直接作为成员身份；
- 正式环境必须启用`Secure`。

### 2.3 创建旅行扩展

数据库模式的`POST /api/trips`在原有响应基础上增加：

```json
{
  "shareToken": "opaque-share-token",
  "isDemo": false
}
```

并同时设置发起人的HttpOnly成员Cookie。`shareToken`只返回给发起人，用于生成邀请链接。

## 3. 邀请预览

### 3.1 请求

```text
GET /api/trips/{tripId}/invitations/{shareToken}
```

### 3.2 响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "title": "五个人周末去青岛",
    "startAt": "2026-12-05T14:00:00+08:00",
    "endAt": "2026-12-06T20:00:00+08:00",
    "organizerName": "小张",
    "isDemo": true
  },
  "meta": {
    "requestId": "req_invite_preview",
    "updatedAt": "2026-12-02T22:20:00+08:00"
  }
}
```

### 3.3 隐私

邀请预览只能返回：

- 旅行名称；
- 日期；
- 发起人公开昵称；
- 演示标识。

不得返回：

- 成员预算；
- 成员列表；
- 硬约束；
- 候选方案；
- 任何订单和个人联系方式。

### 3.4 错误

| 状态 | 错误码 | 含义 |
|---|---|---|
| `404` | `TRIP_NOT_FOUND` | 旅行不存在 |
| `410` | `INVITE_EXPIRED` | 邀请已失效 |

`410 INVITE_EXPIRED`为v0.4计划状态码。第一版邀请不过期时可暂不启用。

## 4. 加入旅行

### 4.1 请求

```text
POST /api/trips/{tripId}/members
```

```json
{
  "shareToken": "demo-invite-token",
  "name": "小王"
}
```

### 4.2 响应

```json
{
  "data": {
    "member": {
      "memberId": "member-b",
      "name": "小王",
      "role": "member",
      "budgetStatus": "not_shared"
    },
    "nextPage": "/trips/demo-five-person/collaborate"
  },
  "meta": {
    "requestId": "req_member_join",
    "updatedAt": "2026-12-02T22:22:00+08:00"
  }
}
```

同时通过`Set-Cookie`写入成员会话。

### 4.3 重复加入

- 请求已有有效成员Cookie且成员属于当前旅行时，返回现有成员；
- 返回状态为`200`，不能重复创建成员；
- 不能只按昵称判断成员身份；
- 同一浏览器更换昵称时，第一版仍沿用当前有效成员身份；
- 没有有效Cookie时，使用邀请和昵称创建新成员；
- C收到成功后进入共识板。

### 4.4 请求字段

| 字段 | 必填 | 规则 |
|---|---|---|
| `shareToken` | 是 | 必须属于当前旅行 |
| `name` | 是 | 1—20个可见字符 |

预算、时间和偏好在加入后补充，不放入加入请求。

## 5. 当前成员身份

### 5.1 请求

```text
GET /api/session?tripId={tripId}
```

### 5.2 响应

```json
{
  "data": {
    "member": {
      "memberId": "member-b",
      "name": "小王",
      "role": "member",
      "budgetStatus": "within"
    }
  },
  "meta": {
    "requestId": "req_session",
    "updatedAt": "2026-12-02T22:23:00+08:00"
  }
}
```

### 5.3 规则

- 只返回当前成员公开信息；
- 不返回成员令牌；
- Cookie无效或不属于该旅行时返回`401 SESSION_INVALID`；
- C不能自动创建新成员，只能引导重新加入。

## 6. 退出会话

```text
DELETE /api/session
```

响应：

```json
{
  "data": {
    "signedOut": true
  },
  "meta": {
    "requestId": "req_sign_out",
    "updatedAt": "2026-12-02T22:24:00+08:00"
  }
}
```

服务端清除Cookie和会话。C清除当前旅行相关页面缓存和待提交操作。

## 7. 共享状态

`GET /api/trips/{tripId}/workspace`计划增加：

```json
{
  "data": {
    "sharedState": {
      "currentPlanId": "plan-experience",
      "currentVersion": 1,
      "publishedByMemberId": "member-a",
      "publishedAt": "2026-12-02T22:30:00+08:00",
      "lastUpdatedAt": "2026-12-02T22:31:00+08:00",
      "pendingConflictMemberIds": [
        "member-c"
      ],
      "unresolvedBlockingConflictIds": [
        "conflict-return-time"
      ]
    }
  }
}
```

字段说明：

| 字段 | 含义 |
|---|---|
| `currentPlanId` | 当前已发布方案，未发布为`null` |
| `currentVersion` | 当前版本，未发布为`0` |
| `publishedByMemberId` | 发布人，未发布为`null` |
| `publishedAt` | 发布时间，未发布为`null` |
| `lastUpdatedAt` | 共享状态最后变更时间 |
| `pendingConflictMemberIds` | 尚未确认受影响冲突的成员 |
| `unresolvedBlockingConflictIds` | 尚未解决的阻塞冲突 |

未发布示例：

```json
{
  "sharedState": {
    "currentPlanId": null,
    "currentVersion": 0,
    "publishedByMemberId": null,
    "publishedAt": null,
    "lastUpdatedAt": "2026-12-02T22:25:00+08:00",
    "pendingConflictMemberIds": [
      "member-b",
      "member-c"
    ],
    "unresolvedBlockingConflictIds": [
      "conflict-return-time"
    ]
  }
}
```

C页面规则：

- 未发布时显示“尚未发布”；
- 不把候选方案显示为“已确认”；
- 当前版本标识来自`sharedState.currentVersion`；
- 显示发布人和发布时间；
- 待确认成员显示为名字和头像，不显示预算；
- 冲突明细仍以`consensus.conflicts`为准。

## 8. 方案发布与版本

### 8.1 请求

```text
POST /api/trips/{tripId}/plans/{planId}/select
```

```json
{
  "selectedByMemberId": "member-a",
  "userConfirmed": true,
  "baseVersion": 0
}
```

字段：

| 字段 | 必填 | 含义 |
|---|---|---|
| `selectedByMemberId` | 是 | 必须与当前发起人身份一致 |
| `userConfirmed` | 是 | 必须为`true` |
| `baseVersion` | 是 | 客户端开始操作时的当前版本 |

`baseVersion`规则：

- 尚未发布方案时为`0`；
- 当前版本为v1时提交`1`；
- 当前版本必须与`baseVersion`一致；
- 不一致时禁止发布并返回`409 VERSION_CONFLICT`。

### 8.2 成功响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "selectedPlanId": "plan-experience",
    "status": "published",
    "newVersion": 1,
    "publishedAt": "2026-12-02T22:30:00+08:00",
    "isDemo": true,
    "nextPage": "/trips/demo-five-person/plan"
  },
  "meta": {
    "requestId": "req_publish_plan",
    "updatedAt": "2026-12-02T22:30:00+08:00"
  }
}
```

### 8.3 版本冲突

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "方案已被更新，请加载最新版本后重试",
    "field": "baseVersion"
  }
}
```

C处理：

- 留在当前页；
- 保留未提交输入；
- 显示“方案已被更新”；
- 提供“加载最新版本”；
- 不自动重新提交。

## 9. 版本历史（后续）

```text
GET /api/trips/{tripId}/versions
```

该接口用于最终页“版本记录”：

- 只读展示历史版本；
- 返回版本号、方案、发布人、发布时间和差异摘要；
- 该接口未实现时，C不展示版本记录入口。

## 10. 新增错误码

| 状态 | 错误码 | 含义 |
|---|---|---|
| `401` | `SESSION_INVALID` | 成员会话无效 |
| `403` | `FORBIDDEN` | 当前成员无权操作 |
| `404` | `TRIP_NOT_FOUND` | 旅行不存在 |
| `404` | `PLAN_NOT_FOUND` | 方案不存在 |
| `409` | `VERSION_CONFLICT` | 操作基准版本已过期 |
| `409` | `UNRESOLVED_HARD_CONSTRAINT` | 阻塞冲突未解决 |
| `409` | `TRIP_VERSION_LOCKED` | 旅行已完成，版本已锁定 |
| `410` | `INVITE_EXPIRED` | 邀请已失效 |

## 11. C页面处理

| 状态 | 页面行为 |
|---|---|
| `401` | 身份失效，进入身份恢复或重新加入，不自动新建成员 |
| `403` | 提示无权操作，保留身份和可查看内容 |
| `409 VERSION_CONFLICT` | 保留输入，加载最新版本，不自动重提 |
| `409 UNRESOLVED_HARD_CONSTRAINT` | 显示冲突，提供返回共识板入口 |
| `404` | 显示不存在，提供返回首页或旅行主页 |

## 12. 实现状态

当前状态：

```text
契约草案：已完成
后端接口：核心链路已实现
数据库模型：已实现
C页面：可开始联调
A业务规则：八条核心规则已确认
```

已实现：

- 邀请预览；
- 成员加入和重复加入识别；
- HttpOnly成员会话；
- 当前身份读取和退出；
- 持久化共享状态；
- 成员权限校验；
- 方案版本发布；
- `baseVersion`版本冲突检测；
- 当前最终版本读取；
- 版本历史查询；
- 数据库模式与Mock模式共存。

待联调与后续增强：

- C页面接入Cookie会话；
- 真实方案生成写入`Plan`和`PlanPayload`；
- 分享链接撤销和过期；
- CSRF和更完整的会话安全策略；
- 数据库迁移文件；
- 生产HTTPS环境Cookie配置验证。

不能修改v0.3已有字段含义。v0.4发布时只做向后兼容扩展。
