import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from "node:child_process";

import type {
  McpCallToolRawResult,
  McpClientTransport,
  McpDiscoveredTool,
  McpServerConfig,
} from "./types";

const MAX_RESPONSE_BYTES = 256 * 1024;
const MCP_PROTOCOL_VERSION = "2025-03-26";

type JsonRpcResponse = {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
};

function parseSseJsonRpc(bodyText: string, expectedId: number): JsonRpcResponse {
  const lines = bodyText.split(/\r?\n/);
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith("data:")) {
      const value = line.slice(5).trim();
      if (value && value !== "[DONE]") {
        dataLines.push(value);
      }
    }
  }

  for (const raw of dataLines) {
    try {
      const parsed = JSON.parse(raw) as JsonRpcResponse;
      if (parsed && parsed.id === expectedId) {
        return parsed;
      }
    } catch {
      // Skip non-JSON SSE heartbeat lines
    }
  }

  if (dataLines.length > 0) {
    return JSON.parse(dataLines[dataLines.length - 1]!) as JsonRpcResponse;
  }

  throw new Error("MCP SSE 响应中未找到有效 JSON-RPC 消息");
}

function normalizeDiscoveredTools(rawResult: unknown): McpDiscoveredTool[] {
  if (!rawResult || typeof rawResult !== "object") return [];
  const tools = (rawResult as { tools?: unknown }).tools;
  if (!Array.isArray(tools)) return [];

  return tools
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object" && typeof (item as { name?: unknown }).name === "string",
    )
    .map((item) => ({
      name: String(item.name),
      ...(typeof item.description === "string"
        ? { description: item.description }
        : {}),
      ...(item.inputSchema && typeof item.inputSchema === "object"
        ? { inputSchema: item.inputSchema as Record<string, unknown> }
        : {}),
      ...(item.annotations && typeof item.annotations === "object"
        ? { annotations: item.annotations as McpDiscoveredTool["annotations"] }
        : {}),
    }));
}

async function readResponseWithLimit(response: Response): Promise<string> {
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    throw new Error(`MCP 响应超过大小上限 (${MAX_RESPONSE_BYTES} 字节)`);
  }
  const text = await response.text();
  if (text.length > MAX_RESPONSE_BYTES) {
    throw new Error(`MCP 响应超过大小上限 (${MAX_RESPONSE_BYTES} 字节)`);
  }
  return text;
}

/**
 * Zero-dependency MCP Streamable HTTP JSON-RPC 2.0 client.
 */
export class HttpMcpClient implements McpClientTransport {
  readonly serverId: string;
  private readonly server: McpServerConfig;
  private readonly fetchFn: typeof fetch;
  private initialized = false;
  private sessionId: string | null = null;
  private nextId = 1;
  private cachedTools: McpDiscoveredTool[] | null = null;

  constructor(params: { server: McpServerConfig; fetchFn?: typeof fetch }) {
    if (params.server.transport !== "http" || !params.server.url) {
      throw new Error(`MCP 服务 ${params.server.id} 不是有效的 HTTP 配置`);
    }
    this.serverId = params.server.id;
    this.server = params.server;
    this.fetchFn = params.fetchFn ?? globalThis.fetch;
  }

  private buildHeaders(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(this.server.headers ?? {}),
      ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
    };
  }

  private async sendRequest(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<unknown> {
    const id = this.nextId++;
    const response = await this.fetchFn(this.server.url!, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        ...(params !== undefined ? { params } : {}),
      }),
      signal: AbortSignal.timeout(this.server.timeoutMs),
    });

    const returnedSession = response.headers.get("mcp-session-id");
    if (returnedSession) {
      this.sessionId = returnedSession;
    }

    if (!response.ok) {
      throw new Error(`MCP HTTP ${response.status} (${method})`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    const text = await readResponseWithLimit(response);
    const rpc = contentType.includes("text/event-stream")
      ? parseSseJsonRpc(text, id)
      : (JSON.parse(text) as JsonRpcResponse);

    if (rpc.error) {
      throw new Error(
        `MCP RPC 错误 (${method}): ${rpc.error.message ?? rpc.error.code ?? "未知错误"}`,
      );
    }

    return rpc.result;
  }

  private async sendNotification(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<void> {
    const response = await this.fetchFn(this.server.url!, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({
        jsonrpc: "2.0",
        method,
        ...(params !== undefined ? { params } : {}),
      }),
      signal: AbortSignal.timeout(this.server.timeoutMs),
    });

    const returnedSession = response.headers.get("mcp-session-id");
    if (returnedSession) {
      this.sessionId = returnedSession;
    }

    if (!response.ok && response.status !== 202 && response.status !== 204) {
      throw new Error(`MCP HTTP ${response.status} (${method})`);
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    await this.sendRequest("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: {
        name: "weekend-trip-assistant",
        version: "0.1.0",
      },
    });
    await this.sendNotification("notifications/initialized");
    this.initialized = true;
  }

  async listTools(): Promise<McpDiscoveredTool[]> {
    await this.ensureInitialized();
    if (this.cachedTools) return this.cachedTools;
    const result = await this.sendRequest("tools/list", {});
    this.cachedTools = normalizeDiscoveredTools(result);
    return this.cachedTools;
  }

  async callTool(
    remoteToolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallToolRawResult> {
    await this.ensureInitialized();
    const result = await this.sendRequest("tools/call", {
      name: remoteToolName,
      arguments: args,
    });
    return (result ?? {}) as McpCallToolRawResult;
  }

  async close(): Promise<void> {
    this.initialized = false;
    this.sessionId = null;
    this.cachedTools = null;
  }
}

type PendingRpc = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export type SpawnLike = (
  command: string,
  args: readonly string[],
  options: {
    shell: false;
    stdio: ["pipe", "pipe", "pipe"];
    env: NodeJS.ProcessEnv;
  },
) => ChildProcessWithoutNullStreams;

/**
 * Zero-dependency MCP Stdio JSON-RPC 2.0 client (shell: false).
 */
export class StdioMcpClient implements McpClientTransport {
  readonly serverId: string;
  private readonly server: McpServerConfig;
  private readonly spawnFn: SpawnLike;
  private child: ChildProcessWithoutNullStreams | null = null;
  private initialized = false;
  private stdoutBuffer = "";
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private cachedTools: McpDiscoveredTool[] | null = null;

  constructor(params: { server: McpServerConfig; spawnFn?: SpawnLike }) {
    if (params.server.transport !== "stdio" || !params.server.command) {
      throw new Error(`MCP 服务 ${params.server.id} 不是有效的 Stdio 配置`);
    }
    this.serverId = params.server.id;
    this.server = params.server;
    this.spawnFn = params.spawnFn ?? (nodeSpawn as unknown as SpawnLike);
  }

  private rejectAllPending(error: Error): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
      this.pending.delete(id);
    }
  }

  private ensureProcess(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed) {
      return this.child;
    }

    const child = this.spawnFn(this.server.command!, this.server.args ?? [], {
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        ...(this.server.env ?? {}),
      },
    });

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      this.stdoutBuffer += chunk;
      let newlineIndex = this.stdoutBuffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
        this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
        newlineIndex = this.stdoutBuffer.indexOf("\n");
        if (!line) continue;
        this.handleStdoutLine(line);
      }
    });

    child.on("error", (error) => {
      this.rejectAllPending(
        new Error(`MCP Stdio 进程启动失败: ${error.message}`),
      );
    });

    child.on("exit", (code, signal) => {
      this.rejectAllPending(
        new Error(`MCP Stdio 进程已退出 (code=${code ?? "null"}, signal=${signal ?? "null"})`),
      );
      this.child = null;
      this.initialized = false;
    });

    this.child = child;
    return child;
  }

  private handleStdoutLine(line: string): void {
    let parsed: JsonRpcResponse;
    try {
      parsed = JSON.parse(line) as JsonRpcResponse;
    } catch {
      return;
    }

    if (typeof parsed.id !== "number") return;
    const entry = this.pending.get(parsed.id);
    if (!entry) return;

    clearTimeout(entry.timer);
    this.pending.delete(parsed.id);

    if (parsed.error) {
      entry.reject(
        new Error(
          `MCP Stdio RPC 错误: ${parsed.error.message ?? parsed.error.code ?? "未知错误"}`,
        ),
      );
      return;
    }
    entry.resolve(parsed.result);
  }

  private sendRequest(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<unknown> {
    const child = this.ensureProcess();
    const id = this.nextId++;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP Stdio 请求超时 (${method})`));
      }, this.server.timeoutMs);

      this.pending.set(id, { resolve, reject, timer });

      const message = JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        ...(params !== undefined ? { params } : {}),
      });
      child.stdin.write(`${message}\n`, (error) => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new Error(`MCP Stdio 写入失败: ${error.message}`));
        }
      });
    });
  }

  private sendNotification(
    method: string,
    params?: Record<string, unknown>,
  ): void {
    const child = this.ensureProcess();
    const message = JSON.stringify({
      jsonrpc: "2.0",
      method,
      ...(params !== undefined ? { params } : {}),
    });
    child.stdin.write(`${message}\n`);
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    await this.sendRequest("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: {
        name: "weekend-trip-assistant",
        version: "0.1.0",
      },
    });
    this.sendNotification("notifications/initialized");
    this.initialized = true;
  }

  async listTools(): Promise<McpDiscoveredTool[]> {
    await this.ensureInitialized();
    if (this.cachedTools) return this.cachedTools;
    const result = await this.sendRequest("tools/list", {});
    this.cachedTools = normalizeDiscoveredTools(result);
    return this.cachedTools;
  }

  async callTool(
    remoteToolName: string,
    args: Record<string, unknown>,
  ): Promise<McpCallToolRawResult> {
    await this.ensureInitialized();
    const result = await this.sendRequest("tools/call", {
      name: remoteToolName,
      arguments: args,
    });
    return (result ?? {}) as McpCallToolRawResult;
  }

  async close(): Promise<void> {
    this.rejectAllPending(new Error("MCP Stdio 客户端已关闭"));
    const child = this.child;
    this.child = null;
    this.initialized = false;
    this.cachedTools = null;
    this.stdoutBuffer = "";
    if (child && !child.killed) {
      child.kill();
    }
  }
}

export function createMcpClient(
  server: McpServerConfig,
  options?: { fetchFn?: typeof fetch; spawnFn?: SpawnLike },
): McpClientTransport {
  if (server.transport === "http") {
    return new HttpMcpClient({ server, fetchFn: options?.fetchFn });
  }
  return new StdioMcpClient({ server, spawnFn: options?.spawnFn });
}
