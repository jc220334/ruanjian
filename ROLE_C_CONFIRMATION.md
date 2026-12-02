# C 前端接口确认

> 状态：C 已确认第一阶段页面行为
>
> 基线：[API_CONTRACT.md](API_CONTRACT.md) v0.3
>
> 下一版草案：[API_CONTRACT_V0_4_DRAFT.md](API_CONTRACT_V0_4_DRAFT.md)

## 1. 身份保存与切换

### Mock阶段

- C使用`sessionStorage`按`tripId`保存演示成员ID；
- 请求携带`X-Demo-Member-Id`；
- 刷新页面保持演示身份；
- 不要求跨标签页共享；
- 页面明确显示当前模拟成员；
- 页面提供“演示身份切换”入口；
- 切换后清空旧成员页面缓存和待提交操作，重新获取数据。

### 正式身份

- B通过HttpOnly Cookie管理成员令牌；
- 前端不读取成员令牌；
- 邀请链接中的`shareToken`只用于加入旅行，不能直接作为成员身份；
- 退出时调用后端清理会话。

## 2. 成员加入页面

路由：

```text
/trips/{tripId}/join?invite={shareToken}
```

页面先展示：

- 旅行名称；
- 日期；
- 发起人；
- 演示数据标识。

未加入前不展示个人预算、成员约束和候选方案。

第一版填写昵称即可加入，预算、时间和偏好进入共识板后补充。加入成功后跳转：

```text
/trips/{tripId}/collaborate
```

重复加入规则：

- 已有有效成员身份时直接进入共识板；
- 后端不能只按昵称判断是否为同一个人；
- 邀请失效时显示失败原因和“请联系发起人获取新链接”。

## 3. 共享状态

C确认`workspace`增加`sharedState`：

```ts
sharedState: {
  currentPlanId: string | null;
  currentVersion: number;
  publishedByMemberId: string | null;
  publishedAt: string | null;
  lastUpdatedAt: string;
  pendingConflictMemberIds: string[];
  unresolvedBlockingConflictIds: string[];
}
```

页面展示：

- 当前方案；
- 当前版本；
- 发布人；
- 发布时间；
- 最后更新时间；
- 待确认冲突成员；
- 未解决阻塞冲突。

未发布时显示“尚未发布”，不能显示成“已确认”。待确认成员和阻塞冲突优先复用`consensus.conflicts`，共享状态字段用于便捷展示。

## 4. 版本交互

- 候选方案显示“候选方案”，不显示版本号；
- 只有后端建立已发布版本后才显示`vN`；
- 最终页明确显示“当前版本 vN”；
- 新版本差异以服务端返回结果为准；
- 差异至少包括受影响时间、成员、费用和分支；
- 版本记录入口只读取后端历史接口；
- 历史接口未提供时不显示入口；
- 修改或发布请求必须携带操作基准版本。

C确认由B统一字段名，当前采用：

```text
baseVersion
```

## 5. 错误处理

| 状态 | 前端行为 |
|---|---|
| `401` | 提示身份失效，进入身份恢复或重新加入流程，不自动新建成员 |
| `403` | 提示无权操作，保留当前身份和可查看内容 |
| `409 VERSION_CONFLICT` | 留在当前页，保留未提交输入，提示加载最新版本，不自动重提 |
| `409 UNRESOLVED_HARD_CONSTRAINT` | 展示冲突原因，提供返回共识板处理入口 |
| `404` | 显示旅行或方案不存在，提供返回首页或旅行主页入口 |

## 6. 页面开发边界

C接下来可以开始：

- 加入页；
- 当前身份展示；
- 演示身份切换器；
- 版本标识；
- 加载、空状态、错误和重试组件；
- 401、403、409、404交互。

B接下来负责：

- 邀请预览；
- 成员加入和重复加入；
- HttpOnly Cookie签发与清理；
- 当前成员身份解析；
- 权限判断；
- `baseVersion`校验；
- 版本冲突检测；
- 共享状态字段；
- `API_CONTRACT v0.4`。

## 7. 仍由A、B确认

- 谁能发布最终方案；
- 何时产生新版本；
- 成员确认规则；
- 分支方案被拒绝后的业务流。

由A确认业务规则，B负责接口实现，C根据接口结果显示页面。
