# API 契约 v0.5

> 状态：C 第一阶段Mock接口已可实现
>
> 维护人：B
>
> 消费方：C
>
> 业务字段确认：A（见 [ROLE_A_CONFIRMATION.md](ROLE_A_CONFIRMATION.md)）
>
> 更新时间：2026-12-01

## 1. 目标

本契约用于打通C第一阶段的四个页面：

```text
填写旅行需求
  → 查看共识板
  → 比较三种方案
  → 查看最终行程
```

第一阶段全部使用Mock数据，不连接真实AI、交通、住宿、地图或打车服务。

本版本已合并 A 对硬约束、冲突、方案选择、费用归属和最终行程的最低要求。A 的完整确认记录见 [ROLE_A_CONFIRMATION.md](ROLE_A_CONFIRMATION.md)。

B-003计划新增的邀请、会话、共享状态和版本冲突接口尚未冻结，草案见 [API_CONTRACT_V0_4_DRAFT.md](API_CONTRACT_V0_4_DRAFT.md)。

固定演示旅行：

```text
tripId = demo-five-person
```

固定方案：

```text
plan-safe
plan-experience
plan-budget
```

## 2. 通用约定

### 2.1 基础规则

- API基础路径：`/api`
- 请求和响应均为`application/json`
- 时间使用ISO 8601并包含时区
- 金额使用整数“分”，字段名以`Cents`结尾
- 人数使用正整数
- 所有ID均由服务端生成或使用固定演示ID
- 第一版不要求登录和鉴权
- 第一版允许固定演示数据多次读取和重复写入

### 2.2 成功响应

```json
{
  "data": {},
  "meta": {
    "requestId": "req_example",
    "updatedAt": "2026-11-30T10:00:00+08:00"
  }
}
```

### 2.3 错误响应

```json
{
  "error": {
    "code": "TRIP_NOT_FOUND",
    "message": "找不到该旅行",
    "field": "tripId"
  }
}
```

`field`可选。

### 2.4 状态码

| 状态码 | 用途 |
|---|---|
| `200` | 查询或更新成功 |
| `201` | 创建成功 |
| `400` | 请求字段不合法 |
| `403` | 当前成员无权执行该操作 |
| `404` | 旅行、信号或方案不存在 |
| `409` | 当前状态不允许该操作 |
| `500` | 未处理的服务端错误 |

### 2.5 错误码

| 错误码 | 含义 |
|---|---|
| `INVALID_REQUEST` | 请求结构不合法 |
| `INVALID_MEMBER_COUNT` | 人数不合法 |
| `INVALID_DATE_RANGE` | 返回时间早于出发时间 |
| `INVALID_BUDGET` | 预算不合法 |
| `TRIP_NOT_FOUND` | 旅行不存在 |
| `SIGNAL_NOT_FOUND` | 信号不存在 |
| `CONFLICT_NOT_FOUND` | 冲突不存在 |
| `PLAN_NOT_FOUND` | 方案不存在 |
| `PLAN_NOT_SELECTABLE` | 方案存在未解决冲突，不能选择 |
| `UNRESOLVED_HARD_CONSTRAINT` | 硬约束未解决 |
| `PLAN_NOT_SELECTED` | 尚未选择最终方案 |
| `USER_CONFIRMATION_REQUIRED` | 缺少用户确认 |
| `FORBIDDEN` | 当前成员无权执行该操作 |
| `INTERNAL_ERROR` | 未处理的服务端错误 |

## 3. 枚举

### 3.1 旅行状态

```text
draft       草稿
collecting  正在收集成员与需求
planning    正在生成或比较方案
confirmed   已确定方案
traveling   旅行进行中
completed   已完成
```

### 3.2 信号类型

```text
hard_constraint  硬约束
preference       偏好
budget           预算
availability     可用时间
inspiration      灵感地点
question         未解决问题
```

### 3.3 信号状态

```text
pending    待确认
confirmed  已确认
rejected   已否定
```

状态语义：

- `pending`只提示用户核对，不直接否决方案；
- `confirmed`参与硬约束、预算和冲突计算；
- `rejected`立即移出计算，并解除关联冲突。

### 3.4 约束强度

```text
hard     不可违反
soft     可以协商
unknown  仍需确认
```

个人预算上限按`hard`处理。已确认的硬约束取全员并集，不能用多数票覆盖。

### 3.5 方案类型

```text
safe         稳妥型
experience   体验型
budget       预算型
```

### 3.6 硬约束检查结果

```text
passed              全部满足
needs_confirmation  需要成员确认
failed               违反硬约束
```

### 3.7 费用类型

```text
shared    共同费用
branch    分支费用
personal  个人费用
```

### 3.8 数据可信度

```text
live        实时报价
cached      缓存价格
estimated   估算价格
mock        演示数据
```

第一阶段所有价格与费用必须标记为`mock`，页面不得显示为实时价格。

### 3.9 信号来源

```text
chat             群聊或聊天文本
member_input     成员主动补充
screenshot       截图证据
ocr              OCR识别结果
user_correction  成员修改或确认
```

第一版未接入真实OCR时，`screenshot`和`ocr`作为预留来源类型，不阻塞Mock联调。

### 3.10 冲突级别与解决状态

冲突级别：

```text
blocking  阻塞级，未解决前禁止发布相关方案
warning   提示级，不阻塞方案选择
```

解决状态：

```text
unresolved          尚未解决
partially_resolved  部分受影响成员已确认
resolved            所有受影响成员已确认或约束已撤回
declined            受影响成员拒绝该分支方案
```

### 3.11 预算可见状态（临时）

```text
within       预计费用在个人预算内
at_risk      接近个人预算上限
over         预计费用超过个人预算
not_shared   尚未填写或不公开
```

该枚举用于共享视图，不包含具体预算金额。字段名称和最终取值待A、C在联调中确认。

## 4. 固定演示场景

### 4.1 成员

| 成员ID | 姓名 | 角色 | 预算 | 关键条件 |
|---|---|---|---:|---|
| `member-a` | 小张 | `organizer` | 400元 | 预算敏感，接受短距骑行 |
| `member-b` | 小王 | `member` | 600元 | 硬约束：周日20:00前必须到家 |
| `member-c` | 小李 | `member` | 800元 | 硬约束：21:00后才能返程；住宿舒适差价自担 |
| `member-d` | 小陈 | `member` | 500元 | 接受骑行或打车 |
| `member-e` | 小周 | `member` | 500元 | 希望核心景点共同抵达 |

### 4.2 演示冲突

```text
小王必须周日20:00前到家
小李周日21:00后才能返程
```

冲突级别为`blocking`。只有受直接影响的小王和小李需要确认分批返程，不要求全体成员确认。

### 4.3 演示解决方案

```text
周六去程及周日09:00—17:30为共同主干
共同行程在周日17:30结束
小王乘坐18:10车次返程
小李乘坐21:20车次返程
其余三人按常规返程分支共同返程
```

`endAt=2026-12-06T20:00:00+08:00`表示团队常规返程上限。个人晚班分支可以晚于`endAt`，但必须满足该成员自身的硬约束。

## 5. 接口总览

| 页面 | 方法 | 路径 | 用途 |
|---|---|---|---|
| 填写旅行需求 | `POST` | `/api/trips` | 创建旅行 |
| 查看共识板 | `GET` | `/api/trips/{tripId}/workspace` | 返回旅行、成员、信号和共识 |
| 纠正约束 | `PATCH` | `/api/trips/{tripId}/signals/{signalId}` | 确认、修改或否定一条信号 |
| 确认冲突分支 | `POST` | `/api/trips/{tripId}/conflicts/{conflictId}/confirm` | 受影响成员接受或拒绝分支 |
| 比较方案 | `GET` | `/api/trips/{tripId}/plans` | 返回三个候选方案 |
| 选择方案 | `POST` | `/api/trips/{tripId}/plans/{planId}/select` | 选择最终方案 |
| 查看最终行程 | `GET` | `/api/trips/{tripId}/final` | 返回共同行程、分支和费用 |

## 6. 创建旅行

### 6.1 请求

```text
POST /api/trips
```

```json
{
  "title": "五个人周末去青岛",
  "origin": "北京",
  "destinationPreference": "海边",
  "expectedMemberCount": 5,
  "startAt": "2026-12-05T14:00:00+08:00",
  "endAt": "2026-12-06T20:00:00+08:00",
  "organizer": {
    "name": "小张",
    "maxBudgetCents": 40000
  },
  "sharedPreferences": [
    "看海",
    "拍照",
    "不想爬太多山"
  ],
  "initialConstraints": [
    {
      "memberName": "小王",
      "content": "周日20:00前必须到家",
      "hardness": "hard"
    }
  ],
  "mustTravelTogether": false
}
```

### 6.2 必填字段

- `title`
- `origin`
- `expectedMemberCount`
- `startAt`
- `endAt`
- `organizer.name`

### 6.3 校验

- `expectedMemberCount`必须为正整数；
- `endAt`必须晚于`startAt`；
- `maxBudgetCents`必须为非负整数；
- `mustTravelTogether`默认为`false`；
- 不传目的地偏好时表示目的地开放。

### 6.4 响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "title": "五个人周末去青岛",
    "status": "collecting",
    "isDemo": true,
    "nextPage": "/trips/demo-five-person/collaborate"
  },
  "meta": {
    "requestId": "req_001",
    "updatedAt": "2026-11-30T10:00:00+08:00"
  }
}
```

第一阶段Mock行为：

- 无论提交内容如何，都返回固定`demo-five-person`；
- 页面直接用响应中的`nextPage`跳转；
- `isDemo=true`用于UI显示演示标识。

## 7. 获取共识板

### 7.1 请求

```text
GET /api/trips/{tripId}/workspace
```

示例：

```text
GET /api/trips/demo-five-person/workspace
```

### 7.2 响应

```json
{
  "data": {
    "trip": {
      "id": "demo-five-person",
      "title": "五个人周末去青岛",
      "origin": "北京",
      "destinationPreference": "海边",
      "expectedMemberCount": 5,
      "startAt": "2026-12-05T14:00:00+08:00",
      "endAt": "2026-12-06T20:00:00+08:00",
      "status": "collecting",
      "isDemo": true
    },
    "members": [
      {
        "id": "member-a",
        "name": "小张",
        "role": "organizer",
        "budgetStatus": "within"
      },
      {
        "id": "member-b",
        "name": "小王",
        "role": "member",
        "budgetStatus": "within"
      },
      {
        "id": "member-c",
        "name": "小李",
        "role": "member",
        "budgetStatus": "within"
      },
      {
        "id": "member-d",
        "name": "小陈",
        "role": "member",
        "budgetStatus": "within"
      },
      {
        "id": "member-e",
        "name": "小周",
        "role": "member",
        "budgetStatus": "within"
      }
    ],
    "signals": [
      {
        "id": "signal-hard-arrival",
        "memberId": "member-b",
        "kind": "hard_constraint",
        "hardness": "hard",
        "status": "confirmed",
        "content": "周日20:00前必须到家",
        "source": {
          "type": "chat",
          "label": "群聊原文",
          "quote": "我周日晚上八点前必须到家"
        }
      },
      {
        "id": "signal-late-return",
        "memberId": "member-c",
        "kind": "hard_constraint",
        "hardness": "hard",
        "status": "confirmed",
        "content": "周日21:00后才能返程",
        "source": {
          "type": "chat",
          "label": "群聊原文",
          "quote": "我周日下午有安排，九点前走不了"
        }
      },
      {
        "id": "signal-comfort-hotel",
        "memberId": "member-c",
        "kind": "preference",
        "hardness": "soft",
        "status": "pending",
        "content": "希望住宿舒适一些",
        "source": {
          "type": "chat",
          "label": "群聊原文",
          "quote": "住宿别太将就吧"
        }
      },
      {
        "id": "signal-bike",
        "memberId": "member-a",
        "kind": "preference",
        "hardness": "soft",
        "status": "confirmed",
        "content": "短距离可以骑行，节约交通费",
        "source": {
          "type": "member_input",
          "label": "成员补充",
          "quote": "能骑共享单车就骑车"
        }
      }
    ],
    "consensus": {
      "agreed": [
        "大家想看海和拍照",
        "可以接受高铁出行",
        "5人共同出发"
      ],
      "conflicts": [
        {
          "id": "conflict-return-time",
          "severity": "blocking",
          "title": "返程时间冲突",
          "description": "小王要求20:00前到家，小李21:00后才能返程。",
          "memberIds": [
            "member-b",
            "member-c"
          ],
          "resolutionStatus": "unresolved",
          "confirmedByMemberIds": []
        }
      ],
      "unknowns": [
        {
          "id": "unknown-split-return",
          "question": "是否接受分两批返程？",
          "affectedMemberIds": [
            "member-b",
            "member-c"
          ]
        }
      ]
    },
    "nextPage": "/trips/demo-five-person/plans"
  },
  "meta": {
    "requestId": "req_002",
    "updatedAt": "2026-11-30T10:02:00+08:00"
  }
}
```

### 7.3 C的展示要求

- 按`agreed`、`conflicts`、`unknowns`分区；
- 每条信号显示状态与来源；
- 共享视图只显示`budgetStatus`，不得展示其他成员的预算金额；
- `blocking`冲突必须高亮；
- `resolutionStatus=unresolved`时不能显示“方案已确认”；
- `warning`冲突可以提示，但不阻止方案选择；
- `nextPage`仅作为下一步入口，不强制自动跳转。

个人预算金额仅由本人视图和服务端预算校验使用。第一版Mock可以为本人视图增加私有接口，但不得把所有人的`maxBudgetCents`放入共享`workspace`响应。

## 8. 纠正信号

### 8.1 确认AI理解

```text
PATCH /api/trips/{tripId}/signals/{signalId}
```

```json
{
  "action": "confirm"
}
```

### 8.2 修改信号

```json
{
  "action": "edit",
  "content": "周日20:30前必须到家",
  "hardness": "hard"
}
```

### 8.3 否定错误信号

```json
{
  "action": "reject",
  "reason": "成员没有表达该要求"
}
```

### 8.4 响应

```json
{
  "data": {
    "signal": {
      "id": "signal-hard-arrival",
      "memberId": "member-b",
      "kind": "hard_constraint",
      "hardness": "hard",
      "status": "confirmed",
      "content": "周日20:30前必须到家",
      "source": {
        "type": "user_correction",
        "label": "成员修改",
        "quote": "对，最晚八点半"
      },
      "updatedAt": "2026-11-30T10:05:00+08:00"
    }
  },
  "meta": {
    "requestId": "req_003",
    "updatedAt": "2026-11-30T10:05:00+08:00"
  }
}
```

Mock阶段允许使用服务端内存保存修改，重启后可恢复固定演示数据。

### 8.5 确认冲突分支

受影响成员需要确认接受或拒绝与自己相关的阻塞冲突。

```text
POST /api/trips/{tripId}/conflicts/{conflictId}/confirm
```

```json
{
  "memberId": "member-b",
  "decision": "accept",
  "comment": "可以接受18:10先返程"
}
```

`decision`可选值：

```text
accept   接受该分支方案
decline  拒绝该分支方案
```

响应：

```json
{
  "data": {
    "conflict": {
      "id": "conflict-return-time",
      "severity": "blocking",
      "resolutionStatus": "partially_resolved",
      "memberIds": [
        "member-b",
        "member-c"
      ],
      "confirmedByMemberIds": [
        "member-b"
      ]
    }
  },
  "meta": {
    "requestId": "req_004",
    "updatedAt": "2026-12-01T10:05:00+08:00"
  }
}
```

状态规则：

- 所有`memberIds`都接受后，`resolutionStatus=resolved`；
- 任一受影响成员拒绝后，`resolutionStatus=declined`；
- 只完成部分确认时为`partially_resolved`；
- 约束提出方修改或撤回`confirmed`硬约束时，系统可解除关联冲突；
- 不在`memberIds`中的成员无权确认该冲突。

## 9. 获取三种方案

### 9.1 请求

```text
GET /api/trips/{tripId}/plans
```

### 9.2 响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "isDemo": true,
    "plans": [
      {
        "id": "plan-safe",
        "type": "safe",
        "title": "稳妥型",
        "destination": "近郊古镇",
        "summary": "交通简单，返程时间宽裕，适合优先降低变化风险。",
        "estimatedTotalCostCents": 178000,
        "estimatedPerPersonRangeCents": {
          "min": 28000,
          "max": 48000
        },
        "memberCosts": [
          {
            "memberId": "member-a",
            "estimatedCostCents": 28000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-b",
            "estimatedCostCents": 46000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-c",
            "estimatedCostCents": 48000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-d",
            "estimatedCostCents": 28000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-e",
            "estimatedCostCents": 28000,
            "budgetStatus": "within"
          }
        ],
        "durationText": "高铁往返约3小时",
        "hardConstraintStatus": "passed",
        "blockingConflictIds": [],
        "dataConfidence": "mock",
        "highlights": [
          "换乘少",
          "返程选择多"
        ],
        "tradeoffs": [
          "海边体验不如体验型方案"
        ],
        "risks": [
          "古镇周末游客可能较多"
        ],
        "unknowns": []
      },
      {
        "id": "plan-experience",
        "type": "experience",
        "title": "体验型",
        "destination": "青岛",
        "summary": "海边体验最完整，通过个人返程分支解决时间冲突。",
        "estimatedTotalCostCents": 198000,
        "estimatedPerPersonRangeCents": {
          "min": 33000,
          "max": 51000
        },
        "memberCosts": [
          {
            "memberId": "member-a",
            "estimatedCostCents": 33000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-b",
            "estimatedCostCents": 48000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-c",
            "estimatedCostCents": 51000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-d",
            "estimatedCostCents": 33000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-e",
            "estimatedCostCents": 33000,
            "budgetStatus": "within"
          }
        ],
        "durationText": "高铁往返约4小时",
        "hardConstraintStatus": "needs_confirmation",
        "blockingConflictIds": [
          "conflict-return-time"
        ],
        "dataConfidence": "mock",
        "highlights": [
          "海边拍照",
          "共同体验完整"
        ],
        "tradeoffs": [
          "小王和小李需要分批返程"
        ],
        "risks": [
          "周日下午可能下雨"
        ],
        "unknowns": [
          "是否接受分两批返程"
        ]
      },
      {
        "id": "plan-budget",
        "type": "budget",
        "title": "预算型",
        "destination": "秦皇岛",
        "summary": "总费用较低，但需要更早出发并缩短部分活动。",
        "estimatedTotalCostCents": 156000,
        "estimatedPerPersonRangeCents": {
          "min": 26000,
          "max": 39000
        },
        "memberCosts": [
          {
            "memberId": "member-a",
            "estimatedCostCents": 26000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-b",
            "estimatedCostCents": 39000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-c",
            "estimatedCostCents": 39000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-d",
            "estimatedCostCents": 26000,
            "budgetStatus": "within"
          },
          {
            "memberId": "member-e",
            "estimatedCostCents": 26000,
            "budgetStatus": "within"
          }
        ],
        "durationText": "高铁往返约5小时",
        "hardConstraintStatus": "passed",
        "blockingConflictIds": [],
        "dataConfidence": "mock",
        "highlights": [
          "总费用最低",
          "海边活动可保留"
        ],
        "tradeoffs": [
          "周六出发时间较早"
        ],
        "risks": [
          "行程紧凑，现场缓冲较少"
        ],
        "unknowns": []
      }
    ],
    "nextPageAfterSelection": "/trips/demo-five-person/plan"
  },
  "meta": {
    "requestId": "req_005",
    "updatedAt": "2026-11-30T10:07:00+08:00"
  }
}
```

### 9.3 方案字段稳定性

以下字段为v0.3稳定字段：

- `id`
- `type`
- `title`
- `destination`
- `summary`
- `estimatedTotalCostCents`
- `estimatedPerPersonRangeCents`
- `memberCosts`
- `durationText`
- `hardConstraintStatus`
- `blockingConflictIds`
- `dataConfidence`
- `highlights`
- `tradeoffs`
- `risks`
- `unknowns`

## 10. 选择方案

### 10.1 请求

```text
POST /api/trips/{tripId}/plans/{planId}/select
```

```json
{
  "selectedByMemberId": "member-a",
  "userConfirmed": true
}
```

必需条件：

- `selectedByMemberId`必须是当前旅行的发起人`organizer`；
- `userConfirmed`必须为`true`；
- 方案必须存在；
- 方案不能处于`failed`状态；
- 方案引用的所有`blockingConflictIds`必须已解决；
- 普通成员无权直接选定或发布最终方案。

### 10.2 成功响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "selectedPlanId": "plan-experience",
    "status": "confirmed",
    "isDemo": true,
    "nextPage": "/trips/demo-five-person/plan"
  },
  "meta": {
    "requestId": "req_006",
    "updatedAt": "2026-11-30T10:08:00+08:00"
  }
}
```

### 10.3 未解决冲突

```json
{
  "error": {
    "code": "UNRESOLVED_HARD_CONSTRAINT",
    "message": "返程时间冲突尚未由相关成员确认",
    "field": "conflicts"
  }
}
```

如果选择体验型方案但尚未确认分批返程，应返回`409`。受影响成员通过冲突确认接口接受分支后，发起人才能发布方案。

## 11. 获取最终行程

### 11.1 请求

```text
GET /api/trips/{tripId}/final
```

最终行程必须取自当前已选定并发布的方案。第一阶段支持：

```text
plan-safe          → 近郊古镇最终行程
plan-experience    → 青岛最终行程
plan-budget        → 秦皇岛最终行程
```

未选择方案时返回`409 PLAN_NOT_SELECTED`，不能默认返回体验型或任何其他方案。

### 11.2 响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "planId": "plan-experience",
    "title": "青岛海边周末",
    "status": "confirmed",
    "version": 1,
    "isDemo": true,
    "sharedSegments": [
      {
        "id": "shared-saturday-arrival",
        "startAt": "2026-12-05T14:35:00+08:00",
        "endAt": "2026-12-05T17:02:00+08:00",
        "title": "北京南 → 青岛",
        "location": "G1234",
        "participantIds": [
          "member-a",
          "member-b",
          "member-c",
          "member-d",
          "member-e"
        ],
        "status": "planned"
      },
      {
        "id": "shared-sunday-activity",
        "startAt": "2026-12-06T09:00:00+08:00",
        "endAt": "2026-12-06T17:30:00+08:00",
        "title": "海边拍照与共同午餐",
        "location": "青岛",
        "participantIds": [
          "member-a",
          "member-b",
          "member-c",
          "member-d",
          "member-e"
        ],
        "status": "planned"
      }
    ],
    "branches": [
      {
        "id": "branch-early-return",
        "kind": "return_transport",
        "title": "小王提前返程",
        "participantIds": [
          "member-b"
        ],
        "startAt": "2026-12-06T18:10:00+08:00",
        "endAt": "2026-12-06T19:34:00+08:00",
        "detail": "G1234二等座",
        "status": "planned"
      },
      {
        "id": "branch-late-return",
        "kind": "return_transport",
        "title": "小李晚班返程",
        "participantIds": [
          "member-c"
        ],
        "startAt": "2026-12-06T21:20:00+08:00",
        "endAt": "2026-12-06T22:44:00+08:00",
        "detail": "G1250二等座",
        "status": "planned"
      }
    ],
    "costItems": [
      {
        "id": "cost-shared-train",
        "title": "共同返程高铁",
        "amountCents": 100000,
        "scope": "shared",
        "participantIds": [
          "member-a",
          "member-b",
          "member-c",
          "member-d",
          "member-e"
        ],
        "source": "mock"
      },
      {
        "id": "cost-shared-hotel",
        "title": "民宿",
        "amountCents": 35000,
        "scope": "shared",
        "participantIds": [
          "member-a",
          "member-b",
          "member-c",
          "member-d",
          "member-e"
        ],
        "source": "mock"
      },
      {
        "id": "cost-shared-activities",
        "title": "共同门票与活动",
        "amountCents": 30000,
        "scope": "shared",
        "participantIds": [
          "member-a",
          "member-b",
          "member-c",
          "member-d",
          "member-e"
        ],
        "source": "mock"
      },
      {
        "id": "cost-branch-b-taxi",
        "title": "小王单独打车",
        "amountCents": 15000,
        "scope": "branch",
        "participantIds": [
          "member-b"
        ],
        "source": "mock"
      },
      {
        "id": "cost-branch-c-taxi",
        "title": "小李单独打车",
        "amountCents": 18000,
        "scope": "branch",
        "participantIds": [
          "member-c"
        ],
        "source": "mock"
      }
    ],
    "totals": {
      "teamTotalCents": 198000,
      "memberTotals": [
        {
          "memberId": "member-a",
          "costCents": 33000
        },
        {
          "memberId": "member-b",
          "costCents": 48000
        },
        {
          "memberId": "member-c",
          "costCents": 51000
        },
        {
          "memberId": "member-d",
          "costCents": 33000
        },
        {
          "memberId": "member-e",
          "costCents": 33000
        }
      ]
    },
    "risks": [
      {
        "id": "risk-rain",
        "severity": "medium",
        "title": "周日下午可能下雨",
        "description": "户外拍照活动可能需要切换为室内展馆。"
      }
    ],
    "tasks": [
      {
        "id": "task-book-hotel",
        "title": "确认民宿订单",
        "ownerMemberId": "member-a",
        "dueAt": "2026-12-02T20:00:00+08:00",
        "status": "todo"
      }
    ]
  },
  "meta": {
    "requestId": "req_007",
    "updatedAt": "2026-11-30T10:10:00+08:00"
  }
}
```

### 11.3 费用数据要求

- 共同费用使用`scope=shared`；
- 独立打车、返程和房型升级使用`scope=branch`或`scope=personal`；
- `participantIds`表示实际受益或承担人员；
- 共同费用按实际参与成员均摊，整数分余数按`participantIds`顺序逐人分配；
- 有返程分支时，按实际车次分组承担费用，不把所有成员重新平均；
- 个人预算金额默认只对本人和服务端可见，团队视图只显示预算状态；
- `teamTotalCents`必须等于所有`memberTotals.costCents`之和；
- 个人预算校验不能只看团队人均。

## 12. 页面跳转

```text
/trips/new
  POST /api/trips
  → /trips/demo-five-person/collaborate

/trips/demo-five-person/collaborate
  GET /workspace
  PATCH /signals/{signalId}
  POST /conflicts/{conflictId}/confirm
  → /trips/demo-five-person/plans

/trips/demo-five-person/plans
  GET /plans
  POST /plans/{planId}/select
  → /trips/demo-five-person/plan

/trips/demo-five-person/plan
  GET /final
```

## 13. Mock实现约定

### 13.1 固定数据

建议文件：

```text
lib/mock-data/five-person-trip.ts
```

导出：

```ts
export const demoTrip;
export const demoWorkspace;
export const demoPlans;
export const demoFinalPlan;
```

### 13.2 服务层

建议文件：

```text
lib/mock-services/trip-service.ts
lib/mock-services/signal-service.ts
lib/mock-services/conflict-service.ts
lib/mock-services/plan-service.ts
```

路由只调用服务层，不在`route.ts`中堆放大段JSON。

### 13.3 持久化范围

第一阶段允许：

- 固定数据重复返回；
- 信号修改保存在进程内存；
- 选择方案保存在进程内存；
- 服务重启后恢复固定演示数据。

第一阶段不允许：

- 伪造真实票价；
- 调用真实支付；
- 创建真实打车订单；
- 把Mock数据标记为实时。

### 13.4 演示成员身份

通过请求头模拟当前成员：

```text
X-Demo-Member-Id: member-a
```

未提供时默认使用发起人`member-a`。普通成员演示时必须在请求头中传入自己的成员ID，服务端会校验：

- 只有发起人可以发布方案；
- 成员只能修改自己的信号；
- 只有`conflict.memberIds`中的成员可以确认冲突。

## 14. C的联调顺序

1. 创建旅行表单；
2. 调用`POST /api/trips`并跳转`nextPage`；
3. 共识板调用`GET /workspace`；
4. 为每条信号增加确认、修改和否定操作；
5. 受影响成员通过`POST /conflicts/{conflictId}/confirm`确认分支；
6. 方案页调用`GET /plans`；
7. 发起人选择方案时调用`POST /select`；
8. 最终页调用`GET /final`；
9. 读取`isDemo`并显示“演示数据”标识。

## 15. A确认结果与剩余缺口

以下内容已由A确认并合并进v0.3：

- 五人演示场景、成员角色、预算上限和返程分支；
- `endAt`是团队常规返程上限，个人晚班分支可以晚于该时间；
- 硬约束取全员并集，个人预算按硬上限校验；
- `pending`不阻塞，`confirmed`参与计算，`rejected`移出计算；
- `blocking`必须由受直接影响成员确认，`warning`不阻塞；
- 第一版由组织者选择和发布方案，普通成员只能确认自己相关分支；
- 共同、分支和个人费用分别承担；
- 个人预算金额默认只对本人可见；
- 最终页必须包含共同主干、个人分支、费用、风险和待办；
- 第一版所有价格使用`mock`；
- 时间使用带时区ISO 8601，金额使用整数“分”。

### 15.1 v0.3已补齐

- 冲突确认接口和相关状态更新；
- 方案卡`memberCosts`，包含每人预计费用和预算状态；
- 最终行程根据`selectedPlanId`返回对应方案；
- 方案、选择和最终响应中的`isDemo`标识；
- `warning-rain`提示级冲突样例；
- `budgetStatus`共享预算状态；
- `X-Demo-Member-Id`成员身份模拟；
- 发起人发布方案和普通成员确认冲突的权限测试；
- 团队总费用与个人费用汇总一致性测试。

### 15.2 后续仍需确认

| 缺口 | 负责人 | 建议处理 |
|---|---|---|
| 个人实际费用在真实产品中的可见范围 | A、C | Mock先展示个人预计费用；正式版默认只向本人展示，团队仅展示风险 |
| 分支方案被拒绝后的完整流程 | A、C | 返回方案页并提示重新协商或选择其他方案 |
| 截图/OCR证据结构 | A、B | 接入OCR前增加图片ID和截图区域 |
| 本人预算私有接口 | B | 增加`GET /api/trips/{tripId}/me`，第一版可由前端演示身份替代 |
| Mock身份切换的页面入口 | C | 页面提供演示成员选择器，不进入正式权限系统 |

## 16. 测试清单

### 16.1 创建旅行

- 合法请求返回`201`和`tripId`；
- 人数为0返回`400`；
- 返回时间早于出发时间返回`400`。

### 16.2 共识板

- 固定`tripId`返回5名成员；
- 返回硬约束、偏好、冲突和未知项；
- 共享响应不暴露其他成员的`maxBudgetCents`；
- 未知`tripId`返回`404`。

### 16.3 修改信号

- `confirm`更新状态；
- `edit`更新内容和来源；
- `reject`将状态设为`rejected`；
- 未知信号返回`404`。

### 16.4 方案

- 固定返回三个方案；
- 每个方案字段结构一致；
- 每个方案包含5名成员的`memberCosts`；
- 三个方案的个人费用之和分别等于方案总预算；
- 所有价格标记为`mock`。

### 16.5 选择方案

- `userConfirmed=false`返回`400`；
- 普通成员选择方案返回`403`；
- 不存在的方案返回`404`；
- 未解决硬约束返回`409`；
- 成功时返回最终页地址。

### 16.6 冲突确认

- 非受影响成员确认冲突返回`403`；
- 部分成员确认后返回`partially_resolved`；
- 所有成员接受后返回`resolved`；
- 任一成员拒绝后返回`declined`。

### 16.7 最终行程

- 包含共同行程；
- 包含两条个人返程分支；
- 包含共同、分支和个人费用；
- 团队总费用等于个人费用之和；
- 共同费用余数分摊后总额仍与明细一致；
- 返回方案版本和风险。
- 未选择方案时返回`409`；
- 选择不同方案后返回对应的最终行程；
- 方案、选择和最终响应均包含`isDemo`。

## 17. 版本管理

- 当前版本：`v0.5`
- 兼容基线：v0.3四页面字段保持向后兼容
- 稳定业务规则：A确认内容及本文标注的稳定字段
- 已实现Mock能力：固定五人数据、七个业务接口、权限和冲突确认
- 待确认能力：见第15.2节
- 破坏性修改：必须通知A和C并更新版本号
- C开始联调后，不在原字段上改变含义

## 18. 快速联调示例

```bash
curl http://localhost:3000/api/trips/demo-five-person/workspace
```

```bash
curl http://localhost:3000/api/trips/demo-five-person/plans
```

```bash
# 需要先成功选择方案
curl http://localhost:3000/api/trips/demo-five-person/final
```

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/api/trips/demo-five-person/plans"
```

## 19. v0.5扩展接口

### 19.1 费用账本

```text
GET    /api/trips/{tripId}/costs
POST   /api/trips/{tripId}/costs
PATCH  /api/trips/{tripId}/costs/{costId}
DELETE /api/trips/{tripId}/costs/{costId}
```

详见[B005_COST_LEDGER.md](B005_COST_LEDGER.md)。

### 19.2 交通与打车

```text
POST /api/trips/{tripId}/transport/search
POST /api/trips/{tripId}/rides/quote
POST /api/trips/{tripId}/rides/order-draft
POST /api/trips/{tripId}/rides/order-confirm
GET  /api/trips/{tripId}/rides/orders/{orderId}
```

交通查询请求：

```json
{
  "origin": "北京",
  "destination": "青岛",
  "departDate": "2026-12-05",
  "returnDate": "2026-12-06",
  "passengers": 5,
  "mode": "all"
}
```

打车查询请求：

```json
{
  "origin": "酒店",
  "destination": "景点",
  "passengerCount": 5,
  "departAt": "2026-12-05T18:20:00+08:00"
}
```

响应中的`excludedOptions`说明哪些车型因容量不足被排除，`optionDetails`提供分车列表和每人费用。

确认叫车前必须使用`order-draft`返回的一次性令牌，并提交：

```json
{
  "draftId": "ride-order-id",
  "userConfirmationToken": "signed-token",
  "confirmedPriceCents": 7200
}
```

详见[B006_TRAVEL_ADAPTERS.md](B006_TRAVEL_ADAPTERS.md)。

### 19.3 旅行变更与通知

```text
GET  /api/trips/{tripId}/changes
POST /api/trips/{tripId}/changes
GET  /api/trips/{tripId}/changes/{changeId}
POST /api/trips/{tripId}/changes/{changeId}/confirm
POST /api/trips/{tripId}/changes/{changeId}/publish
GET  /api/trips/{tripId}/notifications
POST /api/trips/{tripId}/notifications/{notificationId}/read
```

变更确认必须绑定具体`optionId`。已发布变更、未解决阻塞冲突、过期基准版本和与返程分支冲突的变更都不能发布。

详见[B007_CHANGE_NOTIFICATIONS.md](B007_CHANGE_NOTIFICATIONS.md)。

### 19.4 v0.4 B 端衔接补口

#### 生成并保存候选方案

```text
POST /api/trips/{tripId}/ai/plans/generate
```

数据库模式下，接口在返回三套AI方案前，会按固定方案类型
`safe`、`experience`、`budget`幂等保存到该旅行的候选列表。重复生成会更新
同类候选，不会产生重复记录。

响应增加：

```json
{
  "savedToCandidates": true
}
```

Mock模式不写数据库，因此返回`false`。保存候选方案不等于生成最终可执行
行程，也不等于发布新版本；仍需完成最终行程生成、冲突检查和发起人确认。

#### 发起人重新获取邀请链接

```text
GET /api/trips/{tripId}/invitation
```

仅接受携带有效成员Cookie的发起人请求。普通成员返回`403 FORBIDDEN`，
缺少或过期会话返回`401 SESSION_INVALID`。

成功响应：

```json
{
  "tripId": "trip-id",
  "shareToken": "opaque-token",
  "invitePath": "/trips/trip-id/join?invite=opaque-token",
  "isDemo": false
}
```

邀请链接可重复使用且第一版不过期。前端应拼接当前站点Origin后复制：
`${location.origin}${invitePath}`，不得把`shareToken`当成员身份使用。

### 19.5 材料确认后写回

```text
POST /api/trips/{tripId}/materials/apply
```

该接口只接受用户已经确认、修改、否定或跳过后的提取信号。数据库模式会在
单个事务中保存信号、证据、冲突、共识和本人预算，并使用
`idempotencyKey` 保证重复提交不会产生重复记录。

关键规则：

- 普通成员只能写入自己的信号；
- 发起人不能代写其他成员硬约束；
- 个人预算金额只返回给本人；
- `expectedWorkspaceUpdatedAt` 过期时返回
  `409 MATERIAL_APPLY_CONFLICT`；
- 原始截图不持久化到服务器。

完整请求、响应和C端联调顺序见[B2_MATERIAL_APPLY.md](B2_MATERIAL_APPLY.md)。

### 19.6 候选方案与最终行程

```text
POST /api/trips/{tripId}/ai/plans/generate
GET  /api/trips/{tripId}/plans
POST /api/trips/{tripId}/plans/{planId}/finalize
POST /api/trips/{tripId}/plans/{planId}/select
```

AI生成接口在数据库模式下保存三套候选。用户选择候选后调用`finalize`
生成完整最终行程并写入`Plan.finalPayloadJson`，但不会自动发布。
发起人仍需使用当前`baseVersion`、`userConfirmed=true`调用发布接口。

完整规则与错误码见[B2_PLAN_FINALIZATION.md](B2_PLAN_FINALIZATION.md)。

### 19.7 地图路线与额度

```text
POST /api/maps/routes
GET  /api/maps/places?tripId=...
GET  /api/maps/geocode?tripId=...
```

路线接口支持`driving`、`walking`、`riding`和`transit`，返回距离、
耗时、路线步骤和坐标轨迹。所有地图接口均要求旅行成员身份，并执行分钟
限流与每日额度。相同路线缓存命中不重复消耗供应商额度。

完整请求与错误码见[B2_MAP_ROUTES.md](B2_MAP_ROUTES.md)。

### 19.8 真实天气

```text
GET /api/weather?tripId=...&districtId=370200
GET /api/weather?tripId=...&location=青岛&startDate=...&endDate=...
```

天气接口使用百度天气服务，返回当前天气、逐日/逐小时预报、生活指数和预警。
结果标记为`weather_forecast`与`estimated`，不得描述为确定事实。接口复用
地图成员鉴权、限流和每日额度，默认缓存20分钟。

完整字段与错误码见[B2_WEATHER.md](B2_WEATHER.md)。

### 19.9 变更、邀请与生产额度

```text
GET    /api/trips/{tripId}/invitation
POST   /api/trips/{tripId}/invitation
DELETE /api/trips/{tripId}/invitation
GET    /api/trips/{tripId}/changes
POST   /api/trips/{tripId}/changes
POST   /api/trips/{tripId}/changes/{changeId}/confirm
POST   /api/trips/{tripId}/changes/{changeId}/publish
```

邀请默认7天有效，支持发起人轮换和撤销。旅行变更可由DeepSeek生成
`LiveChangeProposal`，失败时使用确定性方案降级。

AI、地图和天气接口均有成员鉴权、分钟限流与每日额度。详见：

- [B2_CHANGE_AI.md](B2_CHANGE_AI.md)
- [B2_INVITES.md](B2_INVITES.md)
- [B2_PRODUCTION_SECURITY.md](B2_PRODUCTION_SECURITY.md)
