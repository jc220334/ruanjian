# B-008 轻量领域 RAG 与受保护 MCP Client Bridge

> 状态：已实现（零新增 npm 依赖、零 Prisma Schema 变更、默认离线可运行）

## 1. 设计边界与红线

1. **硬约束绝不进入 RAG**：成员时间窗、个人预算上限、硬约束与阻塞冲突仍通过 `lib/ai/plan-context.ts` **确定性全量注入**，绝不依赖概率召回。
2. **工具数量与职责不变**：保持 `aiCallableToolNames.length === 8` 不变；MCP Client Bridge 仅在后端桥接 6 个只读查询能力（`get_weather`、`search_transport`、`quote_transport`、`search_hotels`、`check_attraction`、`quote_ride`）。`create_booking_draft` 与 `create_ride_order_draft` 以及 7 个用户显式确认专属动作（支付、退订、确认叫车、共享敏感资料等）永远留在本地。
3. **不让模型直连外部 MCP**：所有工具调用仍统一经过 `createAiToolDispatcher`（`ai/tools/dispatcher.ts`）与 `lib/mcp/guardrails.ts` 双层白名单、参数脱敏、可信度校验与五座车核载校验。
4. **四档可信度透明**：
   - 领域 RAG 知识条目**仅允许 `cached` / `estimated`**，禁止宣称 `live` 或实时库存；
   - MCP 服务按 `trustLevel`（`verified_live_api` / `provider_cache` / `heuristic_estimate`）受 `ALLOWED_CONFIDENCE_BY_SOURCE_KIND` 与 `enforceQuoteConfidenceGuard` 强制校验。

## 2. 轻量领域 RAG (`lib/rag/`)

| 文件 | 职责 |
|---|---|
| `lib/rag/types.ts` | 知识文档、引用溯源、查询入参与配置 Schema |
| `lib/rag/corpus.ts` | 内置精选旅行知识库（12 城目的地指南、14 条景点开放/闭馆/预约规则、9 条雨天室内备选、3 条季节提示）+ 保留原文偏移的长文本切片器 `chunkLongTravelMaterial` |
| `lib/rag/retriever.ts` | 中英文分词、领域同义词扩展、加权 BM25 + 城市/月份/主题结构化过滤、可选 OpenAI 兼容向量重排（入模前 PII 脱敏、失败自动降级）、`findAttractionRule`、`findRainFallbacks` |
| `lib/rag/index.ts` | 统一导出 |

已接入业务链路：
- `POST /api/knowledge/search`：独立只读知识检索接口（带限流与参数校验），同时返回脱敏的 MCP 状态摘要；
- `lib/services/destination-recommendation-service.ts`：按出发地/偏好/月份检索目的地与季节提示，在响应中附带 `knowledgeCitations`；
- `lib/ai/mock-tool-providers.ts`：`check_attraction` 自动查询景点规则库（含周一闭馆、预约提示、雨天友好与引用出处）；
- `lib/ai/plan-generation-service.ts`：生成三套方案时注入 `<DOMAIN_KNOWLEDGE_RAG>`（遇降雨风险自动补充 `rain_fallback`），并返回 `knowledgeCitations`；
- `lib/ai/live-change-generation.ts` & `lib/services/change-service.ts`：降雨/景点关闭变更时检索同城室内备选替代点（保留原方案 ID 与增项账目结构）。

## 3. 受保护 MCP Client Bridge (`lib/mcp/`)

| 文件 | 职责 |
|---|---|
| `lib/mcp/types.ts` | 只读能力枚举、HTTP/Stdio 服务配置 Schema、追踪记录类型 |
| `lib/mcp/config.ts` | 环境变量解析、`env:VAR_NAME` 密钥引用解析、URL 安全检查、脱敏状态摘要 |
| `lib/mcp/guardrails.ts` | 工具白名单 + 高风险命名正则 + `readOnlyHint/destructiveHint` 拦截、出站参数 PII 脱敏、响应可信度与五座车核载硬过滤 |
| `lib/mcp/client.ts` | 零依赖 `HttpMcpClient`（Streamable HTTP + SSE + `Mcp-Session-Id`）与 `StdioMcpClient`（`shell: false`、换行 JSON-RPC 2.0） |
| `lib/mcp/bridge.ts` | `McpToolBridge` 调度、失败/超时/拦截自动回退、`wrapToolHandlersWithMcpBridge` |
| `lib/mcp/index.ts` | 统一导出 |

已接入业务链路：
- `lib/ai/plan-generation-service.ts` & `lib/ai/mock-tool-providers.ts`：通过 `wrapToolHandlersWithMcpBridge` 包装 6 个只读工具处理器，返回 `mcpTraces`；
- `lib/services/travel-options-service.ts`：`MCP_ENABLED=true` 时可经 MCP 桥接查询 `search_transport` 与 `quote_ride`，未处理或异常时无缝回退本地适配器；
- `lib/health.ts`：在 `/api/health` 返回不含密钥的 `integrations` 状态摘要。

## 4. 环境变量配置

默认零网络、离线可运行：

```env
# Lightweight Domain RAG
RAG_ENABLED=true
RAG_TOP_K=4
RAG_EMBEDDING_MODE=off
RAG_EMBEDDING_BASE_URL=
RAG_EMBEDDING_API_KEY=
RAG_EMBEDDING_MODEL=

# Guardrailed MCP Client Bridge
MCP_ENABLED=false
MCP_DEFAULT_TIMEOUT_MS=8000
MCP_SERVERS_JSON=
```

### HTTP Streamable MCP 示例

```json
[
  {
    "id": "weather-mcp",
    "name": "天气只读MCP",
    "enabled": true,
    "transport": "http",
    "url": "https://mcp.example.com/weather",
    "headers": {
      "Authorization": "env:WEATHER_MCP_TOKEN"
    },
    "trustLevel": "provider_cache",
    "timeoutMs": 6000,
    "allowedRemoteTools": ["get_city_weather"],
    "toolMappings": [
      {
        "capability": "get_weather",
        "remoteToolName": "get_city_weather",
        "argMap": {
          "destination": "city",
          "startDate": "start_date",
          "endDate": "end_date"
        }
      }
    ]
  }
]
```

### Stdio MCP 示例

```json
[
  {
    "id": "local-attraction-mcp",
    "name": "本地景点规则MCP",
    "enabled": true,
    "transport": "stdio",
    "command": "node",
    "args": ["./scripts/my-readonly-mcp.mjs"],
    "trustLevel": "heuristic_estimate",
    "allowedRemoteTools": ["lookup_attraction"],
    "toolMappings": [
      {
        "capability": "check_attraction",
        "remoteToolName": "lookup_attraction"
      }
    ]
  }
]
```

## 5. 验证命令

```powershell
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

专项测试覆盖：
- `tests/unit/rag-knowledge.test.ts`
- `tests/unit/mcp-bridge.test.ts`
- `tests/integration/b4-rag-and-mcp.test.ts`
