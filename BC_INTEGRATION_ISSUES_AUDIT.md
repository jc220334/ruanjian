# 后端业务与前后端联调问题排查报告（按 B / C 职责划分）

> **审计基线**：基于 GitHub 远端 `origin/main` 最新提交 `bddaf1a52cd688397edf0707ffad0cc15cdfb597`（含 B 成员后端与 C 成员前端 Task 2 合入及后续 3 个修复提交）。  
> **阅读说明**：本文档仅用于定位与排期修复，按 **环境前置 → B 成员（后端/数据库/AI 运行时）→ C 成员（前端/交互/客户端请求）→ B+C 跨端对齐表** 组织，并标注优先级 `P0`（必现阻塞/崩溃/死锁）、`P1`（高频联调错位/边界踩雷）、`P2`（前后端断层/待完善项）。

---

## 一、环境前置排查（拉取最新代码后首查项）

### [P0] Prisma 数据库结构漂移引发全站 `500 服务暂时不可用`
- **涉及位置**：[prisma/schema.prisma#L17-L19](file:///d:/Desktop/ruanjian/prisma/schema.prisma#L17-L19)、`lib/route-error.ts#L19-L20`
- **现象**：拉取 `origin/main`（`bddaf1a`）后若未同步数据库，创建旅行、查询工作区、生成方案、邀请加入等接口会全部返回 `500 INTERNAL_ERROR`（“服务暂时不可用”）。
- **根因**：`bddaf1a` 在 `Trip` 模型新增了 `shareTokenCreatedAt`、`shareTokenExpiresAt`、`shareTokenRevokedAt` 3 个字段。如果本地未重新生成 Prisma Client 或未推送结构到 SQLite `dev.db`，Prisma 查库报错（`PrismaClientKnownRequestError`）不被 `MockServiceError` 捕获，会被 `handleRouteError` 统一兜底成 `500`。
- **处理**：每次同步远端代码后，第一时间在项目根目录执行 `prisma generate` 与 `prisma db push`（重启前后端 dev 进程）。

---

## 二、B 成员职责问题清单（后端业务 / 数据库 / AI 运行时 / 外部供应商）

### P0 · 必现阻塞 / 死锁 / 数据串库

#### B-01：真实 DB 旅行“候选方案永久无法发布”双重死锁
1. **幽灵冲突死锁（`experience` 方案在真实 DB 旅行中永久卡死）**
   - **涉及位置**：`lib/ai/plan-generation-service.ts#L68-L73`、`lib/mock-data/five-person-trip.ts#L297-L298`、`lib/db-services/plan-service.ts#L76-L77` & `#L191-L207`、[ai/rules/plan-finalization.ts#L154-L162](file:///d:/Desktop/ruanjian/ai/rules/plan-finalization.ts#L154-L162)
   - **现象**：在真实 DB 旅行点击生成三套方案（Mock 模式或 Live DeepSeek 降级时），若点选“体验型（experience）”生成最终行程预览，页面提示不可发布（`publishable: false`），点击“返回共识板处理阻塞项”后，共识板里却没有任何冲突可以确认，导致该方案**永久无法发布**；强行请求发布接口返回 `409 UNRESOLVED_HARD_CONSTRAINT`。
   - **根因**：`plan-generation-service.ts` 降级或 Mock 时直接返回演示常量 `demoPlans`，其中 `experience` 写死了 `hardConstraintStatus: "needs_confirmation"` 与 `blockingConflictIds: ["conflict-return-time"]`；`plan-service.ts` 把它们原样写入真实旅行的 `Plan.payloadJson`。但真实 DB 旅行的共识板里并不存在 `"conflict-return-time"`，既无法确认解决，也导致 `canFinalizeCandidatePlan` 和 `publishDatabasePlan` 永久拦截（Live DeepSeek 若自行输出 `needs_confirmation` 或虚构冲突 ID 同样会死锁）。
   - **建议**：在 `saveGeneratedCandidatePlans`（及上下文规整阶段）将每个候选方案的 `blockingConflictIds` 与真实 `context.conflicts` 取交集过滤；若不存在未解决的真实阻塞冲突且 `hardConstraintStatus === "needs_confirmation"`，自动归正为 `"passed"`。

2. **AI 看不见真实成员预算，紧预算下全方案锁死且报错暴露数据库 ID**
   - **涉及位置**：`lib/ai/plan-context.ts#L47-L52`、`lib/db-services/finalize-service.ts#L124-L130`、[ai/rules/plan-finalization.ts#L590-L594](file:///d:/Desktop/ruanjian/ai/rules/plan-finalization.ts#L590-L594)
   - **现象**：发起人建旅行填写较紧预算（如 400 元）后，AI 生成的方案估价经常超出预算；进入最终行程预览后 `publishable: false`，前端弹出阻塞原因中直接显示 `存在超出个人预算上限的成员 (cmxxxxxxxx...)`（原始数据库 CUID），且用户既无法改预算也无法调费用。
   - **根因**：`buildPlanAgentContext` 传给 AI 的 `members` 只有 `budgetStatus: "within"`，**完全漏传 `maxBudgetCents`（或团队可用预算上限约束）**；而后端校验阶段又拿真实 `Member.maxBudget` 硬拦截发布，同时把 `overBudgetMemberIds`（原始 ID）直接拼进了 `blockingReasons` 文案。
   - **建议**：在不向外泄漏成员具体金额的前提下，向 AI 运行时安全传递预算区间/约束信号（或匿名化每人上限约束），并在前端展示阻塞提示时将 `memberId` 映射为成员昵称或“某成员超预算”。

#### B-02：建旅行留空“目的地偏好”导致 AI 工具调用链全挂
- **涉及位置**：`lib/db-services/trip-service.ts#L134`、`lib/ai/plan-context.ts#L44`、`lib/ai/tool-loop.ts#L103-L131`
- **现象**：创建旅行时若“目的地偏好”留空，生成方案时所有工具调用被拦截，最终回退为硬编码的“北京→青岛”演示方案。
- **根因**：`createTripInDatabase` 使用 `input.destinationPreference ?? null`，对前端传来的空字符串 `""` 无效，于是库里存了 `""`；随后 `plan-context.ts` 用 `workspace.trip.destinationPreference ?? "青岛"` 取值结果仍为 `""`；`runToolLoop` 拿 `destination = ""` 调 `get_weather / search_transport / search_hotels` 时全部触发 Zod `.min(1)` 校验失败并被拦截，触发 `usedFallback`。
- **建议**：在 `createTripInDatabase` 对 `destinationPreference` 做 `.trim() || null`；同时在 `buildPlanAgentContext` 使用 `workspace.trip.destinationPreference?.trim() || "青岛"`（或基于 `origin` 推导默认周边目的地）。

#### B-03：行中变更（Live Changes）3 个核心后端缺陷
1. **全局主键 `CostItem.id` 未绑定旅行，引发跨旅行串库覆写**
   - **涉及位置**：`lib/services/change-service.ts#L1001-L1027`、[prisma/schema.prisma#L123-L137](file:///d:/Desktop/ruanjian/prisma/schema.prisma#L123-L137)
   - **现象**：在两个不同真实旅行中发布 Live DeepSeek 生成的带增项费用变更时，可能出现前一个旅行的费用条目莫名被改成后一个旅行的数据。
   - **根因**：`publishChange` 直接用 AI 返回的 `cost.id` 执行 `tx.costItem.upsert({ where: { id: cost.id } ... })`，但 `CostItem.id` 是全局唯一主键且 `update` 分支不限制 `tripId`。只要模型在两次变更里都产出 `"cost-1"`，第二次发布就会直接覆写第一次在其他旅行写下的 `CostItem` 记录。
   - **建议**：写入数据库前为 AI 生成的增量费用生成带 `tripId` / `changeId` 前缀或 `crypto.randomUUID()` 的唯一 ID（同步更新 `updatedPlan.costItems`），不要直接把未经命名空间隔离的模型 ID 当数据库主键。

2. **Live DeepSeek 变更提案在创建阶段跳过时间冲突与预算校验，导致全员确认完才在发布时炸 `409`**
   - **涉及位置**：`lib/services/change-service.ts#L578-L582` & `#L922-L976`
   - **现象**：发起人报告变化成功，受影响成员全部点“我接受”，最后发布变更时才失败报 `409 CHANGE_TIME_CONFLICT` 或 `409 CHANGE_NOT_APPLICABLE`（超预算）。
   - **根因**：`createChange` 只对本地兜底函数 `buildOptions` 过滤了个人分支时间冲突，拿到 Live DeepSeek 返回的 `aiResult.proposal` 后，未运行 `validateOptionTimeConflicts` 过滤冲突选项，也未预检预算可应用性，直接存库并通知成员确认。
   - **建议**：在 `createChange` 保存 `aiResult.proposal` 前，逐条运行 `validateOptionTimeConflicts` 与预演检查，剔除冲突/超预算不可用选项（若全不可用再回退或返回明确原因）。

3. **兜底选项先验拦截导致直接跳过 Live DeepSeek**
   - **涉及位置**：`lib/services/change-service.ts#L557-L564`
   - **现象**：部分接近个人返程分支的片段上报变更时，后端直接返回 `409 NO_SAFE_CHANGE_OPTION`，Live DeepSeek 根本没机会给出更聪明的替代时间或地点。
   - **根因**：`createChange` 在调用 `generateLiveChangeProposal` 之前先用固定规则（加 30 分钟/室内替换）算 `buildOptions`，只要这 2 个固定兜底撞上个人分支就直接 `throw 409`。
   - **建议**：Live 模式下先尝试 `generateLiveChangeProposal`，仅当 Live 未启用、失败或 Live 与兜底均无可用安全选项时再返回 `409 NO_SAFE_CHANGE_OPTION`。

---

### P1 · 高频联调错位 / 边界踩雷

#### B-04：团队共性信号（`memberId === null`）写入共识板后沦为“死记录”
- **涉及位置**：`lib/db-services/trip-service.ts#L460-L477`
- **现象**：材料核对时按“团队共性 / 待归属”写入共识板的信号，进入 `/collaborate` 页面后，无论是普通成员还是发起人都无法编辑或否定（后端必拒 `403`）。
- **根因**：`updateDatabaseSignal` 规定普通成员只能改 `signal.memberId === context.member.id`，同时第 471 行又要求 `context.member.role === "organizer" && signal.memberId !== context.member.id` 全部抛 `403`（“发起人不能静默修改他人的硬约束”），未对 `signal.memberId === null`（无特定归属人的团队共性信号）或非硬约束留出口。
- **建议**：统一复用 [ai/rules/permissions.ts](file:///d:/Desktop/ruanjian/ai/rules/permissions.ts) 中的 `canMutateMemberSignal` 权限规则，允许发起人维护 `signal.memberId === null` 的信号。

#### B-05：视觉 Mock 模式在真实 DB 旅行返回不匹配的演示成员 ID
- **涉及位置**：`lib/ai/vision-service.ts#L131-L150`
- **现象**：在 `VISION_PROVIDER_MODE=mock` 下，于真实 DB 创建的旅行里上传截图提取，提取结果中的 `memberId` 仍出现 `MOCK_VISION_RESPONSES_BY_SOURCE_ID["src-vision-chat"]` 中的硬编码演示成员 ID（如 `member-lin` / `member-chen` 等），导致前端归属人匹配错位或写回失败。
- **根因**：`buildAdaptiveMockResponder` 只重写了 `sourceId`，没有将模板输出中的 `memberId` / `participantIds` 映射到本次请求传入的 `knownMembers`。
- **建议**：在 `buildAdaptiveMockResponder` 中将模板内的演示成员 ID 按 `knownMembers` 顺序映射（无匹配时设为 `null`），并同步更新证据中的成员映射。

#### B-06：单全局 Cookie 会话互踢 & `Trip.updatedAt` 版本锁既漏防又误伤
1. **单浏览器全局 Cookie 串号/互踢**：`lib/auth/session.ts#L1-L30` 使用唯一固定名称且 `Path=/` 的 `trip_member_session`。在同一浏览器新建第二个旅行会覆盖第一个旅行的凭证；在同一浏览器打开自己发起旅行的邀请链接时，`app/api/trips/[tripId]/members/route.ts#L36-L43` 会静默返回旧发起人身份直接跳转，容易造成联调测试时的身份错觉（测试多人协作必须使用无痕窗口或不同设备）。
2. **版本锁误伤与漏防**：
   - **误伤**：`lib/db-services/trip-service.ts#L302-L310` & `#L336-L339`（旋转/撤销邀请链接）更新了 `Trip` 表导致 `Trip.updatedAt` 自动刷新，而 `publishDatabasePlan`（`lib/db-services/plan-service.ts#L235-L245` & `#L277-L278`）把 `Trip.updatedAt` 视为“需求变化”版本锁，导致发起人在预览之后复制或刷新邀请链接就会触发 `409 VERSION_CONFLICT`。
   - **漏防**：`lib/db-services/member-service.ts#L112-L130` 新成员加入只插入 `Member` 和 `MemberSession`，**不更新 `Trip.updatedAt`**。如果成员在发起人点击“生成预览”和“确认发布”之间加入，已生成好的全员段 `participantIds` 会悄悄漏掉新成员而不会被版本锁拦截。
- **建议**：`createMemberSession` 加入新成员时同步刷新旅行工作区更新时间（或纳入成员集合校验）；为邀请链接字段变更与“需求/共识状态版本”拆开版本戳（如仅用 `workspaceVersion` / `materialApplication.lastUpdatedAt` + `members.length` + `confirmations` 判断需求变更），避免邀请链接操作误杀发布流程。

#### B-07：后端均分时段产生非零秒数，牵连前端分钟级编辑器报错
- **涉及位置**：`lib/db-services/finalize-service.ts#L62-L77`、[ai/rules/plan-finalization.ts#L268-L270](file:///d:/Desktop/ruanjian/ai/rules/plan-finalization.ts#L268-L270)
- **现象**：用户选中 3 个或 7 个地点生成最终行程预览后，在编辑器微调任意一段时间的分钟数再保存，经常报 `400 INVALID_DATE_RANGE`（时间重叠或超出范围）。
- **根因**：后端用 `Math.floor((span * i) / N)` 按毫秒均分行程，极易生成带非零秒数的时间戳（例如 `14:26:40`）；前端 `<input type="datetime-local">` 会向下截断到分钟（`14:26:00`），导致未改动到的相邻分段在回传时出现几十秒的重叠或早于 `trip.startAt`。
- **建议**：`finalize-service.ts` 和 `buildDefaultSharedSegments` 切分默认时段时按**整分钟**（`60_000ms` 倍数）对齐取整。

#### B-08：天气服务强绑百度 + 仅支持 39 个大城市（不支持现有和风 API）
- **涉及位置**：`lib/services/weather-service.ts#L81-L106`、`lib/providers/baidu-weather-provider.ts#L342-L399`
- **现象**：搜“秦皇岛 / 威海 / 莫干山 / 大理 / 扬州 / 丽江”等常见周末游城市，或者仅配置和风天气 Key 时，天气卡片必报 `400 WEATHER_DISTRICT_NOT_FOUND` 或 `503 WEATHER_PROVIDER_CONFIG`。
- **根因**：`weather-service.ts` 硬编码仅允许 `WEATHER_PROVIDER_NAME === "baidu"`；`resolveBaiduWeatherDistrictId` 仅靠一张 39 个城市的手写映射表匹配区县编码，既未接百度地理编码/行政区查询，也未接入 `QWeather` 和风天气适配层。
- **建议**：优先接入和风天气 Provider（按 `WEATHER_PROVIDER_NAME=qweather` 路由：City Lookup + Grid/7D Weather），同时对百度模式补充行政区兜底解析或允许用已知坐标查询。

---

### P2 · 已写后端未接全 / 架构对齐缺口

- **B-09：交通与打车服务（`travel-options-service.ts`）写死仅支持演示旅行**：`lib/services/travel-options-service.ts#L22-L31` 用 `requireMockTrip` 限制只能传 `demo-five-person`，真实 DB 旅行调用 `/transport` 或 `/rides` 直接 `404 TRIP_NOT_FOUND`。
- **B-10：候选方案生成未复用 A 成员主链与校验规则**：`lib/ai/plan-generation-service.ts` 仍使用局部 `buildPlanPrompt`，未调用 [ai/prompts/generate-plans.ts](file:///d:/Desktop/ruanjian/ai/prompts/generate-plans.ts) 的 `buildGeneratePlansMessages`、也未接入 [ai/rules/plan-evaluation.ts](file:///d:/Desktop/ruanjian/ai/rules/plan-evaluation.ts) 的 `validateThreePlanLineup` 与 `rankDraftPlans` 排序评估。

---

## 三、C 成员职责问题清单（前端页面 / 组件交互 / 客户端请求封装）

### P0 · 必现阻塞 / 崩溃 / 超时拦截

#### C-01：局域网 HTTP 访问时 4 个组件直接崩溃或假报错
- **涉及位置**：
  - `components/material-import.tsx#L52`：上传截图时调用 `crypto.randomUUID()`
  - `components/material-review.tsx#L74`：点击“写入共识板”生成幂等键时调用 `crypto.randomUUID()`
  - `components/final-draft-editor.tsx#L182`：点击“添加个人返程分支”时调用 `crypto.randomUUID()`
  - `components/member-workspace.tsx#L548`、`components/travel-app.tsx#L624`：复制邀请链接时直接 `await navigator.clipboard.writeText(...)`
- **现象**：通过局域网 IP（`http://192.168.x.x:3000`）用电脑或手机联调时，只要上传图片、写回材料、添加返程分支或点复制邀请链接，JS 立刻抛 `TypeError`，功能完全不可用或页面弹出错误提示。
- **根因**：浏览器规定 `crypto.randomUUID()` 与 `navigator.clipboard` 仅在安全上下文（HTTPS 或 `localhost`）存在；在普通 HTTP 局域网地址下二者均为 `undefined` 或拒绝执行。
- **建议**：在 `lib/web-client.ts` 中封装两个公共工具函数替换全部裸调用：
  1. `safeUuid()`：优先 `globalThis.crypto?.randomUUID?.()`，否则降级 `crypto.getRandomValues` 拼标准 UUID v4（或安全随机串）；
  2. `copyText(text)`：优先 `navigator.clipboard?.writeText`，异常时降级 `document.execCommand("copy")` + 选中输入框，失败只提示“链接已生成，请手动复制”，不要当成接口失败弹窗。

#### C-02：前端统一 `20s` 超时硬杀 Live 视觉提取与行中变更，且吞掉真实 HTTP 错误
- **涉及位置**：`lib/web-client.ts#L32` & `#L48-L59`、`components/material-import.tsx#L81-L110`、`components/live-changes.tsx#L80-L92`
- **现象**：
  1. 开启真实视觉模型（`qwen3-vl-plus` 实测约需 60–70s）后，在“导入材料”页面上传截图点提取，**20 秒整必失败**，统一提示“连接中断或请求超时，请检查网络后重试。”（实际后端视觉请求还在继续跑或刚跑了一半）。
  2. Live 模式下生成行中变更（后端 30s×重试）超过 20 秒也会被前端直接掐断。
  3. 上传 3 张接近 3MB 的截图时（总 JSON 体积可达 ~12MB），一旦触发 Next.js / 反向代理 `413 Payload Too Large` 或服务端未捕获 `500` HTML 页，`await response.json()` 解析失败后直接进 `catch`，把真实 HTTP 状态吞成“连接中断或请求超时”。
- **建议**：
  - `material-import.tsx` 调 `/extract` 传入 `timeoutMs: 150000`（150 秒），`live-changes.tsx` 调 `POST /changes` 传入 `timeoutMs: 90000`（90 秒）；
  - `lib/web-client.ts` 先读 `response.text()` 再尝试 `JSON.parse`，若非 JSON 则按 `response.status`（如 413 提示图片体积过大、502/504 提示上游超时）精确报错；`AbortError` 单独提示“处理超时”。

#### C-03：创建表单把未填的目的地偏好传成 `""`，且预算锁定缺少调整出口
- **涉及位置**：`components/member-workspace.tsx#L206` & `#L419` & `#L841-L946`
- **现象**：表单提示“不确定也可以”，留空提交却把 `""` 传给后端引爆 `B-02`；另当候选方案因为预算超支不可发布时，前端只能死等重生成，既不展示哪位成员超预算（受 `B-01` 影响直接显示 CUID），也没有修改成员预算或剔除非核心费用的页面入口。
- **建议**：`create()` 提交时 `destinationPreference: String(f.get("destination")).trim() || undefined`；在成员空间补充本人预算上限修改/确认入口或清晰引导。

---

### P1 · 高频联调错位 / 边界踩雷

#### C-04：`FinalDraftEditor` 默认新建分支 100% 重叠报错 + `datetime-local` 截断秒数
- **涉及位置**：`components/final-draft-editor.tsx#L9-L10` & `#L180-L191`
- **现象**：点击“添加个人返程分支”后直接点“保存草稿并重新校验”，**100% 失败**报 `400 INVALID_DATE_RANGE: 同一成员的共同时间与个人分支不能重叠，请先调整共同时间`；如果行程初始带秒数，用户手动修改某段分钟数再保存也会因其他未改段落被 `.slice(0, 16)` 抹去秒数而莫名触发重叠/越界 `400`。
- **根因**：新增分支初始时间硬填为 `workspace.trip.startAt ~ workspace.trip.endAt`，与 `sharedSegments` 满区间完全重叠；`local()` 用 `.slice(0, 16)` 截掉秒数但 `FinalDraftEditor` 默认把全部旧段落再拼回 `:00+08:00` 提交。
- **建议**：
  1. 新增个人分支时默认基于最后一段共同行程的结束前 2 小时（或给出提示先缩减共同行程最后一段结束时间，自动推导安全起止默认窗，避免上来就 100% 重叠）；
  2. 仅当用户确实改动了某个 `<input type="datetime-local">` 时再覆盖对应 ISO 时间字符串（配合 `B-07` 后端整分钟对齐）。

#### C-05：`MaterialReview` 核对权限、预算字段与切换重置 4 处错位
- **涉及位置**：`components/material-review.tsx#L24-L35` & `#L113-L185`
- **现象**：
  1. **普通成员选“团队共性”后点写入必报 `403`**：前端只禁用了“归属其他具体成员”的操作，对 `targetMemberId === null`（团队共性/待归属）放行了“确认/修改/否定”，提交到后端直接被拒。
  2. **预算上限字段 3 个 Bug**：
     - 归属成员不是当前登录者时，预算数字框依然可填；且用户一旦输入又清空，会赋值 `budgetMaxCents: null`（而不是 `undefined`），触发后端第 192 行 `403 FORBIDDEN`（“成员个人预算上限只能由本人确认修改”）；
     - 切换“归属成员”下拉框时，代码重置了 `action: "skip"`，却忘记重置 `budgetMaxCents`；
     - 模型从群聊提取出 `kind: "budget"`（如“预算400元以内”）后，输入框默认空着且决策里未带初始 `budgetMaxCents`，用户直接点确认并不会把 400 元写入数据库 `Member.maxBudget`。
  3. **截图局部证据元数据丢失**：初始化 `source` 时只拷了 `type/label/quote/sourceId`，漏传了可选的 `imageRegion / imageRegionScope`。
- **建议**：非本人归属禁用预算框，清空时设为 `undefined`，切成员时重置 `budgetMaxCents: undefined`；若提取项为 `budget`，尝试从原文/内容自动预填人民币金额或提醒用户填写；普通成员无法提交 `targetMemberId === null` 时前端应同步禁用或提示切换为归属本人。

#### C-06：`MapPlaces`（选点、天气、多段路线）4 处联调缺陷
- **涉及位置**：`components/map-places.tsx#L58` & `#L78-L107` & `#L118` & `#L130`
- **现象 & 根因**：
  1. **重进地图页查“公共交通”路线必报 `400`**：用户选完地点去了 `/plans` 再回到 `/map`（已选地点从 `sessionStorage` 恢复，但 `region` 状态为空 `""`），此时不重新搜索地点直接选“公共交通”点“查询完整路线”，请求发出 `city: undefined`，后端 `BaiduRouteInputSchema` 直接拒为 `400`。
  2. **多点连续路线并发请求打爆限流**：`calculateRoute` 用 `Promise.all(legs.map(...))` 一次并发发出最多 11 段 `/api/maps/routes`，极易触发百度并发 QPS 限制或 `MAP_RATE_LIMIT_PER_MINUTE=20` 报 429。
  3. **搜完地点未等天气返回就提前解锁按钮**：`finally { setBusy(false); }` 放在搜索接口的 `try` 里，在天气请求发起之前就已经把 `busy` 设回 `false`，可能导致连续点击混乱。
  4. **Demo 模式打开 `/map` 全报 `403`**：组件全篇传 `memberId: ""`，在 `TRIP_DATA_MODE=mock` 下没有读取 `sessionStorage` 里的 `identityKey(tripId)` 发送 `X-Demo-Member-Id`。
- **建议**：在 `Place` 草稿中顺带保存 `city`（`place.city || nextRegion`）并持久化最近一次 `region`；多段路线改为串行或小并发（如 2 并发）查询；将 `setBusy(false)` 移到天气查询完成后；支持在非 DB 模式下读取演示身份头。

#### C-07：`LiveChanges` 未限制“未全员确认不能点发布”
- **涉及位置**：`components/live-changes.tsx#L236-L246`
- **现象**：变更还没被受影响成员全部确认（状态还是 `pending` / `partially_confirmed` / `declined`），或者确认的是另一个选项，发起人也能点击“准备发布变更”和“确认发布变更”，随后后端返回 `409 CHANGE_NOT_CONFIRMED` 或 `409 CHANGE_OPTION_NOT_CONFIRMED`。
- **建议**：按钮禁用条件补充 `c.status !== "confirmed" || c.selectedOptionId !== o.id`，并在卡片上直接提示“需所有受影响成员接受此方案后才可发布”。

---

### P2 · 前端未对接已就绪后端能力 / 演示体验缺口

- **C-08：独立账本与消费录入页完全缺失**：B 成员已完成 DB 模式的 `GET/POST /costs` 及 `PATCH/DELETE /costs/[costId]`，但 C 前端没有任何组件调用这些接口，行程中新增的实际消费、付款人追踪无法通过页面录入。
- **C-09：行中变更前端未暴露紧急度与安全提示横幅**：`components/live-changes.tsx#L84` 写死 `urgency: "hours_away"`，既无法体验 `within_15m` / `safety_critical` 策略，也未渲染后端返回的 `c.proposal.safetyNotice`。
- **C-10：`/plans` 页面重新加载后已保存草稿预览状态丢失**：点击“生成最终行程预览”后结果只存在客户端 `finalPreview` 状态中，刷新页面后无法回显服务端已保存的 `Plan.finalPayloadJson`（必须重按一次“生成最终行程预览”）。

---

## 四、B + C 跨端联调对齐汇总与建议修复顺序

| 联调场景 | 当前触发的典型报错 | B 侧配合项 | C 侧配合项 | 建议修复顺位 |
| --- | --- | --- | --- | --- |
| 局域网他人手机/电脑打开 | 传图/写入共识/加分支/复制链接直接报错 | —（`next.config.ts` 已加局域网放行） | `safeUuid()` + `copyText()` 安全降级（**C-01**） | 第 1 批（立竿见影） |
| 拉代码后全接口报 500 | `500 INTERNAL_ERROR` | 文档/启动脚本提示执行 `prisma generate && prisma db push` | — | 第 1 批 |
| 真实截图 OCR + Live 变更 | “连接中断或请求超时”（卡在 20s） | Live 变更做预校验与模型成本 ID 隔离（**B-03**） | `/extract` 150s、`/changes` 90s + 读 `text()` 精准报 HTTP 错误（**C-02**） | 第 1 批 |
| 生成方案 → 预览 → 发布 | `experience` 方案永远报 `409` 无法发布；空目的地全挂 | 过滤虚假阻塞冲突（**B-01**）、空目的地修剪（**B-02**）、传预算约束（**B-01**） | 目的地留空发 `undefined`（**C-03**）、超预算展示昵称并给入口 | 第 1 批 |
| 编辑器加返程分支 / 改时间 | 莫名 `400 INVALID_DATE_RANGE` | 均分时段按整分钟对齐（**B-07**） | 新增分支默认安全时间窗 + 仅对改动项重格式化（**C-04**） | 第 2 批 |
| 核对材料写回 / 改信号 | 普通成员写团队共性 403；改 `null` 预算 403；团队共性死记录 | 允许维护 `memberId === null`（**B-04**）；Mock 映射真实成员（**B-05**） | 补全权限禁用、清空发 `undefined`、预填金额（**C-05**） | 第 2 批 |
| 地图选点 / 公交 / 天气 | 重进查公交 400；多段 429；小城市天气 400 | 接和风天气 Provider / 扩充地市解析（**B-08**） | 草稿保存 `city`、`routes` 串行/限并发、读 Demo 身份（**C-06**） | 第 2 批 |
| 邀请旋转与版本锁冲突 | 复制新邀请后原预览报 409；新成员加入漏防 | 拆分邀请更新时间与共识版本号，入团刷版本（**B-06**） | 行中变更发布按钮按 `confirmed` 精确禁用（**C-07**） | 第 3 批 |
| 账本与紧急度完备度 | 账本接口闲置、安全横幅未显、交通/打车缺口 | `travel-options-service` 接入 DB；复用 A 主链（**B-09, B-10**） | 补 `/costs` UI、`urgency` 与 `safetyNotice`（**C-08, C-09, C-10**） | 第 3 批 |
