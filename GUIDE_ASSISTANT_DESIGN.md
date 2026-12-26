# 漫游小海鸥（小鸥）桌面向导助手 — 详细设计文档

> 本文为本次迭代开发的轻量化详细设计，聚焦解决「组织者抓不住主线、参与者觉得页面过于繁重」的痛点。零数据库改动、零新增后端接口、纯前端增量接入。

## 1. 模块布局与文件清单

| 模块层级 | 文件路径 | 职责 |
| :--- | :--- | :--- |
| 共享类型与常量 | `lib/assistant/types.ts` | 路由枚举、情绪状态、任务/阶段视图模型、事件名与存储键 |
| 纯函数规则引擎 | `lib/assistant/guide-engine.ts` | 路由解析 `parseAssistantRoute` + 角色分流与状态机 `buildGuideSnapshot` |
| 聚光定位工具 | `lib/assistant/spotlight.ts` | 自动展开祖先 `<details>`、平滑滚动、2.4s 脉冲描边、跨页 `sessionStorage` 交接与刷新事件 |
| 数据采集 Hook | `components/assistant/useAssistantContext.ts` | 双模式兼容（DB 会话 + Demo `demo-five-person`），并发读取既有只读接口，事件驱动同步 |
| 原创 SVG 宠物 | `components/assistant/SeagullMascot.tsx` | 原创矢量「漫游小鸥」：探险遮阳帽、主题色帽带与金色指南针徽章、飘动珊瑚领巾、复古斜挎小相机与闪光灯、6 种情绪/互动动效 |
| 样式与动效 | `components/assistant/assistant.module.css` | 玻璃态卡片、气泡尾标、移动端避让、亮暗色适配、60fps SVG 关键帧与 `prefers-reduced-motion` |
| 主交互容器 | `components/assistant/TripGuideAssistant.tsx` | 拖拽贴边吸附、单次高优气泡去重、向导面板、参与者专注模式开关与悬浮退出条、戳一戳彩蛋 |
| 全局挂载与锚点 | `app/layout.tsx`, `styles/workspace.css`, `components/app-shell.tsx`, `TripCollaborateView.tsx`, `QuickDecisionBoard.tsx`, `TripPlansView.tsx`, `TripFinalView.tsx`, `member-workspace.tsx`, `negotiation.tsx`, `travel-app.tsx` | 无侵入挂载、`data-guide-target` 聚光锚点、`data-focus-hide="participant"` 专注模式标记、操作后触发 `notifyGuideRefresh()` |
| 单元测试 | `tests/unit/guide-assistant.test.ts` | 覆盖路由解析、分享页隐藏、未加入态、组织者/参与者全生命周期、Demo 降级、静音态 |

## 2. 核心数据结构

- `AssistantPageType`：`home` / `new` / `join` / `collaborate` / `materials` / `negotiation` / `map` / `plans` / `plan` / `live` / `transport` / `canvas` / `share` / `other`
- `PetMood`：`idle`（待机呼吸眨眼）/ `todo`（挥翅提醒 + 角标）/ `celebrate`（双翅欢呼 + 小星星）/ `sleep`（闭眼打盹 + 浮起 Z）
- `GuideSnapshot`：包含 `visible`、`role`、`roleLabel`、`mood`、`pendingCount`、`allDoneForRole`、`celebrationBanner`、`pageTitle`、`pageTip`、`stages`（5 阶段）、`primaryTask`（唯一主推动作）、`tasks`（精简清单，最多 4 项）、`bubbleKey`、`bubbleText`、`quickLinks`。
- 存储键：
  - `localStorage`: `wander-journal:guide-prefs:v1`（`muted`, `participantFocus`）、`wander-journal:guide-dock:v1`（`side`, `offsetY`）
  - `sessionStorage`: `wander-journal:guide-bubbles-dismissed:v1`（本会话已关闭/看过的气泡键）、`wander-journal:guide-spotlight:v1`（跨页待聚光目标）

## 3. 五阶段行程模型与角色分流矩阵

5 个统一阶段：`收集需求 → 住宿与景点 → 方案投票 → 最终行程 → 行中协作`

### 3.1 组织者（`organizer`）
1. **人数未齐**（`normal`）：提示复制邀请链接（`collaborate#consensus-panel`），也可不等全员直接规划。
2. **有阻塞冲突 / 待本人确认信号 / 待处理快速决策**（`high`）：直达对应冲突或确认面板。
3. **尚未设置住宿锚点**（`normal`，定稿前展示）：定位至共同住宿地点卡片。
4. **未生成候选方案**（`high`，`currentVersion === 0`）：直达 `/plans#generate-plans` 生成三套方案。
5. **已有方案但未发布**（`high`，`currentVersion === 0`）：显示已表态人数，直达 `/plans#recommended-plan` 预览定稿。
6. **已发布且有未读通知**（`high`）：直达 `/live#live-changes` 处理行中变更。
7. **已发布且无未读通知**（`normal`）：进入 `celebrate` 庆祝态，保留最终行程单入口。

### 3.2 参与者（`member`）
1. **未填写需求或私密预算**（`high`）：引导在 `whisper-budget` 或 `/negotiation` 填底线。
2. **有涉及本人的待确认信号 / 冲突 / 快速决策**（`high`）：直达对应确认区。
3. **已有方案但未投票且未完成私密评分**（`high`）：直达 `/plans#recommended-plan` 完成 30 秒快决。
4. **已发布且有未读通知**（`high`）：直达 `/live#live-changes` 确认行中调整。
5. **全部核心项已完成**：切换 `celebrate` 庆祝态，展示「你的部分全部搞定啦！接下来交给组织者汇总，安心等出发吧~」。

### 3.3 非协作与特殊页面
- **`/share/[id]`**：`visible: false`，完全隐藏不打扰外部访客。
- **`/trips/[tripId]/join` 或未加入协作页**：`role: "guest"`、`mood: "todo"`，弹出加入引导气泡。
- **`/`、`/trips/new`、`/trip/[id]`**：提供极简白话上手说明，`mood: "idle"`，不主动弹气泡打扰。

## 4. 数据采集与刷新策略

1. 仅在行程相关路由（`collaborate`、`materials`、`negotiation`、`map`、`plans`、`plan`、`live`、`transport`）发起只读请求。
2. 优先请求 `GET /api/session?tripId=...`；若返回 401，仍拉取 `workspace` 检测是否为 `isDemo`，若是则回退读取 `sessionStorage` 中的演示成员身份（`weekend:demo:<tripId>`）并携带 `X-Demo-Member-Id`。
3. 成员就绪后并发 `Promise.allSettled` 拉取 `plans`、`notifications`，非演示模式再拉取 `negotiation`；任何 401/409 均静默降级，不弹全局报错。
4. 监听自定义事件 `wander:refresh-guide`、窗口 `focus`、`visibilitychange` 与 `storage`（150ms 防抖），确保每次保存、投票、发布后小鸥立刻刷新状态。

## 5. 聚光定位（Spotlight）与跨页交接

- 同页定位：匹配 `[data-guide-target="<key>"]` 或 `#<key>`；若目标本身或任一祖先为 `<details>`，自动置 `open = true`；`scrollIntoView({ behavior: "smooth", block: "center" })` 后叠加 `.guide-spotlight-pulse`（2.4s 后移除）。
- 异步挂载容错：未找到节点时每 150ms 重试，最多 12 次。
- 跨页定位：跳转前写入 `sessionStorage`，目标路由挂载后通过 `consumePendingSpotlight()` 消费并触发定位。

## 6. 参与者专注模式

- 通过 `GuidePanel` 内置开关（`role="switch"`）切换，状态持久化至 `localStorage`。
- 开启且处于行程页时，设置 `document.documentElement.dataset.participantFocus = "true"`，通过 CSS 规则隐藏带有 `data-focus-hide="participant"` 的偏组织者/次级卡片（如工具更多下拉、进度环、共议与住宿管理、大家的需求记录、导出与版本对比辅助栏）。
- 同步展示底部居中悬浮条，随时一键退出专注模式；非行程页自动移除 `data-participant-focus` 属性。

## 7. 「漫游小鸥」SVG 视觉与动效设计

使用 `useId()` 为所有渐变与滤镜生成唯一命名空间，确保入口头像与面板头图并存时不冲突。`viewBox="0 0 120 120"` 由 7 层构成：
1. **地面柔影**：随身体弹跳反向缩放。
2. **蓝灰尾羽**：海鸥标志性翼尖/尾羽点缀。
3. **橘色小蹼足**：`idle/todo` 轻盈微动，`dragging` 活泼扑腾，`sleep` 收拢休息。
4. **奶白圆润 chibi 身体**：径向暖阳光高光 + 淡海蓝腹影 + 深青描边（`#23414D`）与柔和白边光晕，明暗主题均清晰立体。
5. **双翼**：`idle` 舒缓轻摆、`todo` 右翅热情挥舞、`celebrate/dragging` 双翅欢快扇动、`sleep` 乖巧收拢。
6. **旅游助手专属装备**：
   - 随风飘动的**珊瑚色旅行领巾**（`var(--branch-accent)`）；
   - 倾斜佩戴的**暖沙帆布探险渔夫帽**，帽带绑定 `var(--accent-destination)`（随 Cobalt/Sand/Maple/Aurora 动态换肤）+ **金色指南针星徽章** + 两撮俏皮呆毛；
   - **复古斜挎迷你相机**（焦糖皮带 + 银奶白机身 + 红快门 + 蓝宝石反光镜头 + 动画闪光星芒，在 `celebrate` / `poked` 态触发闪烁）。
7. **生动表情与彩蛋**：自然眨眼眼睑、高光双眸、柔粉腮红、珊瑚橘圆喙（开心/惊讶可切换张嘴）；`sleep` 浮起 `Z z`，`celebrate` 浮起星星与小爱心；双击入口头像或点击面板内小鸥可触发「戳一戳」Q 弹回弹与随机旅行俏皮话。
