# API 契约 v0.1

> 状态：C 第一阶段可联调版本
>
> 维护人：B
>
> 消费方：C
>
> 业务字段确认：A
>
> 更新时间：2026-11-30

## 1. 目标

本契约用于打通C第一阶段的四个页面：

```text
填写旅行需求
  → 查看共识板
  → 比较三种方案
  → 查看最终行程
```

第一阶段全部使用Mock数据，不连接真实AI、交通、住宿、地图或打车服务。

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
    "requestId": "req_001",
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
| `PLAN_NOT_FOUND` | 方案不存在 |
| `PLAN_NOT_SELECTABLE` | 方案存在未解决冲突，不能选择 |
| `UNRESOLVED_HARD_CONSTRAINT` | 硬约束未解决 |
| `USER_CONFIRMATION_REQUIRED` | 缺少用户确认 |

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

### 3.4 约束强度

```text
hard     不可违反
soft     可以协商
unknown  仍需确认
```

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

## 4. 固定演示场景

### 4.1 成员

| 成员ID | 姓名 | 预算 | 关键条件 |
|---|---|---:|---|
| `member-a` | 小张 | 400元 | 预算控制 |
| `member-b` | 小王 | 600元 | 周日20:00前必须到家 |
| `member-c` | 小李 | 800元 | 希望住宿舒适；21:00后才能返程 |
| `member-d` | 小陈 | 500元 | 接受骑行或打车 |
| `member-e` | 小周 | 500元 | 希望与大家共同抵达景点 |

### 4.2 演示冲突

```text
小王必须周日20:00前到家
小李周日21:00后才能返程
```

### 4.3 演示解决方案

```text
共同行程在周日17:30结束
小王乘坐18:10车次返程
小李乘坐21:20车次返程
其他成员根据最终方案选择共同返程
```

## 5. 接口总览

| 页面 | 方法 | 路径 | 用途 |
|---|---|---|---|
| 填写旅行需求 | `POST` | `/api/trips` | 创建旅行 |
| 查看共识板 | `GET` | `/api/trips/{tripId}/workspace` | 返回旅行、成员、信号和共识 |
| 纠正约束 | `PATCH` | `/api/trips/{tripId}/signals/{signalId}` | 确认、修改或否定一条信号 |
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
        "maxBudgetCents": 40000
      },
      {
        "id": "member-b",
        "name": "小王",
        "role": "member",
        "maxBudgetCents": 60000
      },
      {
        "id": "member-c",
        "name": "小李",
        "role": "member",
        "maxBudgetCents": 80000
      },
      {
        "id": "member-d",
        "name": "小陈",
        "role": "member",
        "maxBudgetCents": 50000
      },
      {
        "id": "member-e",
        "name": "小周",
        "role": "member",
        "maxBudgetCents": 50000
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
          "resolutionStatus": "unresolved"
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
- `blocking`冲突必须高亮；
- `resolutionStatus=unresolved`时不能显示“方案已确认”；
- `nextPage`仅作为下一步入口，不强制自动跳转。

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
    "plans": [
      {
        "id": "plan-safe",
        "type": "safe",
        "title": "稳妥型",
        "destination": "近郊古镇",
        "summary": "交通简单，返程时间宽裕，适合优先降低变化风险。",
        "estimatedTotalCostCents": 178000,
        "estimatedPerPersonRangeCents": {
          "min": 32000,
          "max": 38000
        },
        "durationText": "高铁往返约3小时",
        "hardConstraintStatus": "passed",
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
          "max": 52000
        },
        "durationText": "高铁往返约4小时",
        "hardConstraintStatus": "needs_confirmation",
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
          "min": 28000,
          "max": 34000
        },
        "durationText": "高铁往返约5小时",
        "hardConstraintStatus": "passed",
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
    "requestId": "req_004",
    "updatedAt": "2026-11-30T10:07:00+08:00"
  }
}
```

### 9.3 方案字段稳定性

以下字段为v0.1稳定字段：

- `id`
- `type`
- `title`
- `destination`
- `summary`
- `estimatedTotalCostCents`
- `estimatedPerPersonRangeCents`
- `durationText`
- `hardConstraintStatus`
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

- `selectedByMemberId`必须是当前旅行成员；
- `userConfirmed`必须为`true`；
- 方案必须存在；
- 方案不能处于`failed`状态。

### 10.2 成功响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "selectedPlanId": "plan-experience",
    "status": "confirmed",
    "nextPage": "/trips/demo-five-person/plan"
  },
  "meta": {
    "requestId": "req_005",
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

如果选择体验型方案但尚未确认分批返程，应返回`409`。

## 11. 获取最终行程

### 11.1 请求

```text
GET /api/trips/{tripId}/final
```

### 11.2 响应

```json
{
  "data": {
    "tripId": "demo-five-person",
    "planId": "plan-experience",
    "title": "青岛海边周末",
    "status": "confirmed",
    "version": 1,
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
    "requestId": "req_006",
    "updatedAt": "2026-11-30T10:10:00+08:00"
  }
}
```

### 11.3 费用数据要求

- 共同费用使用`scope=shared`；
- 独立打车、返程和房型升级使用`scope=branch`或`scope=personal`；
- `participantIds`表示实际受益或承担人员；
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

## 14. C的联调顺序

1. 创建旅行表单；
2. 调用`POST /api/trips`并跳转`nextPage`；
3. 共识板调用`GET /workspace`；
4. 为每条信号增加确认、修改和否定操作；
5. 方案页调用`GET /plans`；
6. 选择方案时调用`POST /select`；
7. 最终页调用`GET /final`；
8. 读取`isDemo`并显示“演示数据”标识。

## 15. A需要确认的字段

以下字段在v0.1中可用，但仍需A确认业务含义：

- `hardConstraintStatus=needs_confirmation`是否允许选择方案；
- 冲突`severity=blocking`是否必须全成员确认；
- 共同返程费用如何分摊；
- 成员预算是否默认对其他成员可见；
- `source.type`是否需要增加截图和OCR位置；
- 方案选择是发起人决定还是所有成员确认；
- 最终方案发布是否要求全体成员确认。

确认结果通过新版本更新本契约，不在页面联调期间直接改名。

## 16. 测试清单

### 16.1 创建旅行

- 合法请求返回`201`和`tripId`；
- 人数为0返回`400`；
- 返回时间早于出发时间返回`400`。

### 16.2 共识板

- 固定`tripId`返回5名成员；
- 返回硬约束、偏好、冲突和未知项；
- 未知`tripId`返回`404`。

### 16.3 修改信号

- `confirm`更新状态；
- `edit`更新内容和来源；
- `reject`将状态设为`rejected`；
- 未知信号返回`404`。

### 16.4 方案

- 固定返回三个方案；
- 每个方案字段结构一致；
- 所有价格标记为`mock`。

### 16.5 选择方案

- `userConfirmed=false`返回`400`；
- 不存在的方案返回`404`；
- 未解决硬约束返回`409`；
- 成功时返回最终页地址。

### 16.6 最终行程

- 包含共同行程；
- 包含两条个人返程分支；
- 包含共同、分支和个人费用；
- 团队总费用等于个人费用之和；
- 返回方案版本和风险。

## 17. 版本管理

- 当前版本：`v0.1`
- 稳定字段：本文标注为“稳定字段”的内容
- 临时字段：需A确认的内容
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
curl http://localhost:3000/api/trips/demo-five-person/final
```

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/api/trips/demo-five-person/plans"
```
