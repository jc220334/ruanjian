# B-003 与 A 的确认草案

> 状态：按 B 的建议起草，待 A 确认
>
> 基线：[API_CONTRACT.md](API_CONTRACT.md) v0.3
>
> 目的：在进入成员加入、共享状态和方案版本开发前，确认业务权限与发布规则
>
> 确认后：更新为 `API_CONTRACT.md v0.4`

## 1. 确认范围

本轮只确认 B-003 所需的业务规则：

- 分享链接和成员加入；
- 成员身份与修改权限；
- 方案选择和发布；
- 方案版本；
- 最终页读取规则；
- 预算可见性。

不在本轮确认：

- 正式账号密码和第三方登录；
- 实时多人协作；
- 成员退出和账号注销；
- 短信通知；
- 真实票务和支付。

## 2. 分享与成员加入

### B建议

1. 只有发起人可以生成分享链接；
2. 分享链接可以重复打开和重复使用；
3. 第一版不设置分享链接过期时间；
4. 成员通过昵称加入，不要求正式注册；
5. 成员可以暂不填写预算，稍后补充；
6. 发起人不直接替其他成员创建成员记录，成员通过分享链接加入；
7. 成员首次加入后获得独立成员令牌，后续操作使用该身份；
8. 同一成员身份不能被另一个浏览器直接冒用。

### 建议接口

```text
POST /api/trips/{tripId}/members
```

请求：

```json
{
  "shareToken": "demo-invite-token",
  "name": "小王",
  "maxBudgetCents": 60000
}
```

响应：

```json
{
  "data": {
    "memberId": "member-b",
    "memberToken": "opaque-member-token",
    "role": "member"
  },
  "meta": {
    "requestId": "req_member_join",
    "updatedAt": "2026-12-01T15:00:00+08:00"
  }
}
```

### 待A确认

- [ ] 同意只有发起人生成分享链接；
- [ ] 同意链接可重复使用且第一版不过期；
- [ ] 同意预算可以稍后补充；
- [ ] 同意成员通过分享链接加入，不能由发起人直接伪造成员身份。

## 3. 成员身份与修改权限

### B建议

| 操作 | 发起人 | 普通成员 |
|---|---|---|
| 查看共享旅行 | 允许 | 允许 |
| 生成分享链接 | 允许 | 拒绝 |
| 填写或修改自己的时间和偏好 | 允许 | 允许 |
| 修改自己的预算 | 允许 | 允许 |
| 修改他人的信号 | 允许查看，但不能静默改写 | 拒绝 |
| 修改他人的硬约束 | 拒绝 | 拒绝 |
| 确认自己涉及的冲突 | 允许 | 允许 |
| 确认他人涉及的冲突 | 拒绝 | 拒绝 |
| 查看全部候选方案 | 允许 | 允许 |
| 选择并发布最终方案 | 允许 | 拒绝 |
| 查看其他成员的预算金额 | 拒绝 | 拒绝 |

发起人不能代替其他成员放宽硬约束。需要修改他人硬约束时，必须由约束提出人本人确认。

### 待A确认

- [ ] 同意普通成员只能修改自己的信号；
- [ ] 同意发起人也不能静默改写他人的硬约束；
- [ ] 同意冲突确认只能由受影响成员本人完成；
- [ ] 同意发起人只能查看他人的预算状态，不查看具体金额。

## 4. 方案选择与发布

### B建议

1. 所有成员可以查看三个候选方案和方案说明；
2. 所有成员可以表达偏好或提出修改；
3. 只有发起人选择和发布最终方案；
4. 发布前必须解决所有阻塞级冲突；
5. 提示级冲突可以保留，不阻止发布；
6. 普通成员不需要全部确认后才能发布；
7. 发起人不能发布违反任何已确认硬约束的方案；
8. 发布动作必须由用户明确确认，系统不能自动发布。

### 状态流

```text
candidate
  → organizer_confirmed
  → published
  → superseded
```

状态含义：

| 状态 | 含义 |
|---|---|
| `candidate` | 候选方案，可查看和讨论 |
| `organizer_confirmed` | 发起人已确认选择，尚未发布 |
| `published` | 已发布，当前最终页使用该版本 |
| `superseded` | 已被新版本替代，只读保留 |

### 版本冲突控制

发布方案时请求必须携带操作基准版本：

```json
{
  "selectedByMemberId": "member-a",
  "userConfirmed": true,
  "baseVersion": 0
}
```

- 尚未发布时`baseVersion=0`；
- 当前为v1时`baseVersion=1`；
- 请求基准版本与当前版本不一致时返回`409 VERSION_CONFLICT`；
- C保留未提交输入并加载最新版本，不自动重提。

### 待A确认

- [ ] 同意所有人可查看候选方案；
- [ ] 同意只有发起人可以发布；
- [ ] 同意阻塞冲突未解决时不能发布；
- [ ] 同意提示级冲突不阻止发布；
- [ ] 同意普通成员无需全部确认后才能发布；
- [ ] 同意旧页面不能覆盖已发布的新版本。

## 5. 方案版本

### B建议

1. 每次发布生成新的方案版本；
2. 第一版为`version=1`；
3. 只有一个`published`当前版本；
4. 旧版本标记为`superseded`；
5. 旧版本只读保留，用于查看历史；
6. 最终页默认读取当前发布版本；
7. 未发布修改不覆盖当前版本；
8. 旅行完成后进入锁定状态，不再发布新版本；
9. 新版本如果新增硬约束冲突，必须重新确认。

### 建议版本结构

```json
{
  "versionId": "version-2",
  "tripId": "demo-five-person",
  "planId": "plan-experience",
  "version": 2,
  "status": "published",
  "publishedByMemberId": "member-a",
  "publishedAt": "2026-12-01T15:30:00+08:00"
}
```

### 待A确认

- [ ] 同意每次发布生成新版本；
- [ ] 同意旧版本只读保留；
- [ ] 同意最终页读取当前发布版本；
- [ ] 同意旅行完成后不再发布新版本；
- [ ] 同意新增硬约束冲突后需要重新确认。

## 6. 最终页读取规则

### B建议

- 最终页只展示当前`published`版本；
- 未选择或未发布时返回`409 PLAN_NOT_SELECTED`；
- 最终页顶部展示版本号和发布时间；
- 共同行程和个人分支来自同一版本快照；
- 方案修改但未发布时，最终页保持不变；
- 发布新版本后，最终页整体切换到新版本；
- 页面显示“演示数据”时，使用`isDemo=true`。

### 待A确认

- [ ] 同意未发布修改不影响最终页；
- [ ] 同意新版本发布后最终页整体切换；
- [ ] 同意最终页明确展示版本号和演示标识。

## 7. 预算与费用可见性

### B建议

个人预算金额是敏感信息，第一版按以下规则处理：

| 数据 | 本人 | 发起人 | 其他成员 |
|---|---|---|---|
| 个人预算金额 | 可见 | 不可见 | 不可见 |
| 预算状态`within/at_risk/over` | 可见 | 可见 | 可见 |
| 个人预计旅行费用 | 可见 | 可见费用，不查看预算上限 | 可见费用，不查看预算上限 |
| 团队总费用 | 可见 | 可见 | 可见 |
| 共同费用明细 | 可见 | 可见 | 可见 |

说明：

- 方案页可以展示每位成员的预计旅行费用，用于比较消费差异；
- 方案页不能展示每位成员的预算上限；
- 团队预算风险由服务端校验后返回状态；
- 正式产品可以在设置中允许成员选择是否公开预算状态。

### 待A确认

- [ ] 同意个人预算金额只对本人可见；
- [ ] 同意发起人只能查看预算风险状态；
- [ ] 同意预计旅行费用可以用于方案比较；
- [ ] 同意预算上限与预计费用不是同一字段。

## 8. 共享状态

### B建议

`GET /api/trips/{tripId}/workspace`增加：

```json
{
  "sharedState": {
    "currentPlanId": "plan-experience",
    "currentVersion": 1,
    "publishedByMemberId": "member-a",
    "publishedAt": "2026-12-01T15:30:00+08:00",
    "lastUpdatedAt": "2026-12-01T15:30:00+08:00",
    "pendingConflictMemberIds": [],
    "unresolvedBlockingConflictIds": []
  }
}
```

当没有已发布方案时：

```json
{
  "sharedState": {
    "currentPlanId": null,
    "currentVersion": 0,
    "publishedByMemberId": null,
    "publishedAt": null,
    "lastUpdatedAt": "2026-12-01T15:30:00+08:00",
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

### 待A确认

- [ ] 同意共享状态只暴露当前方案和版本信息；
- [ ] 同意不向普通成员暴露其他成员的预算上限；
- [ ] 同意所有成员看到同一个当前发布版本。

## 9. 接口影响

确认后，B-003需要增加或扩展：

```text
POST /api/trips/{tripId}/members
GET  /api/trips/{tripId}/invitations/{shareToken}
GET  /api/session?tripId={tripId}
DELETE /api/session
GET  /api/trips/{tripId}/workspace
GET  /api/trips/{tripId}/versions
POST /api/trips/{tripId}/plans/{planId}/select
POST /api/trips/{tripId}/plans/{planId}/publish
GET  /api/trips/{tripId}/final
```

数据库计划新增：

```text
MemberToken
Plan
PlanVersion
ConflictConfirmation
SharedState
```

## 10. A确认方式

A可以按以下格式回复：

```text
B-003确认结果：
分享链接：同意/修改
成员权限：同意/修改
方案发布：同意/修改
版本规则：同意/修改
预算可见性：同意/修改
最终页规则：同意/修改

修改意见：
...
```

在所有待确认项完成前：

- 现有`API_CONTRACT v0.3`和Mock接口保持不变；
- B可以继续开发数据库结构，但不冻结v0.4字段；
- C继续使用现有四页Mock接口，不需要等待成员登录和版本功能。
