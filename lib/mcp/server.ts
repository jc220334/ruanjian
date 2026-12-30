import {
  buildTeamAnonymousBudgetWarning,
  computeCostLedger,
} from "@/ai/rules/cost-ledger";
import { sanitizeMaterialForAi } from "@/ai/rules/signal-extraction";
import { prisma } from "@/lib/db";
import { parseWorkspaceJson } from "@/lib/db-services/trip-service";
import { verifyPersonalMcpToken } from "@/lib/services/account-recipe-service";
import { notifyTripLiveSync } from "@/lib/services/live-sync-service";
import { parseSharePassphraseText } from "@/lib/share-text-parser";
import type { FinalTripPlan, MemberSignal } from "@/types/trip";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const MCP_SERVER_TOOLS = [
  {
    name: "get_trip_summary",
    description:
      "只读获取已授权旅行的概要信息、版本号、核心行程节点与团队级匿名预算预警（绝不返回个人精确预算上限）。",
    inputSchema: {
      type: "object",
      properties: { tripId: { type: "string" } },
      required: ["tripId"],
    },
  },
  {
    name: "check_trip_conflicts",
    description:
      "只读检查已授权旅行的未决冲突、待定分支成员数及当前状态。",
    inputSchema: {
      type: "object",
      properties: { tripId: { type: "string" } },
      required: ["tripId"],
    },
  },
  {
    name: "submit_trip_inspiration",
    description:
      "向已授权旅行投递一条待确认灵感线索（自动 PII 脱敏与防注入隔离，不会直接修改已确认硬约束）。",
    inputSchema: {
      type: "object",
      properties: {
        tripId: { type: "string" },
        text: { type: "string" },
      },
      required: ["tripId", "text"],
    },
  },
] as const;

function rpcResult(id: string | number | null | undefined, result: unknown) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  status = 200,
) {
  return Response.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status },
  );
}

/**
 * Outbound MCP Server endpoint (JSON-RPC 2.0) scoped strictly to Claimed Accounts
 * via least-privilege Bearer tokens. Physically exposes only 3 safe tools and
 * excludes all 7 high-risk payment/booking/cancel/refund/broadcast/privacy actions.
 */
export async function handleMcpServerRequest(
  request: Request,
): Promise<Response> {
  const authHeader = request.headers.get("authorization") ?? "";
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const rawToken = bearerMatch?.[1]?.trim() ?? "";

  const tokenRecord = await verifyPersonalMcpToken(rawToken);
  if (!tokenRecord) {
    return rpcError(
      null,
      -32001,
      "未授权：请先认领轻量账号并使用有效的个人 MCP Bearer 令牌",
      401,
    );
  }

  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "JSON 解析失败", 400);
  }

  const { id, method, params = {} } = body;

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: "2025-03-26",
      serverInfo: {
        name: "weekend-trip-assistant-mcp",
        version: "1.0.0",
      },
      capabilities: {
        tools: {},
      },
    });
  }

  if (method === "notifications/initialized") {
    return new Response(null, { status: 204 });
  }

  if (method === "tools/list") {
    return rpcResult(id, { tools: MCP_SERVER_TOOLS });
  }

  if (method !== "tools/call") {
    return rpcError(id, -32601, `不支持的方法：${method ?? "unknown"}`);
  }

  const toolName = String(params.name ?? "");
  const args = (params.arguments ?? {}) as Record<string, unknown>;
  const tripId = typeof args.tripId === "string" ? args.tripId.trim() : "";

  if (!tripId) {
    return rpcError(id, -32602, "缺少必要参数 tripId");
  }
  if (!tokenRecord.allowedTripIds.includes(tripId)) {
    return rpcError(
      id,
      -32003,
      `越权拦截：当前 MCP 令牌未获授权访问旅行 ${tripId}`,
    );
  }

  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      members: { select: { id: true, name: true, role: true, maxBudget: true } },
      costItems: true,
      versions: {
        where: { status: "published" },
        orderBy: { version: "desc" },
        take: 1,
      },
    },
  });
  if (!trip) {
    return rpcError(id, -32004, `找不到旅行 ${tripId}`);
  }

  if (toolName === "get_trip_summary") {
    const ledger = computeCostLedger({
      members: trip.members.map((m) => ({
        id: m.id,
        name: m.name,
        role: m.role === "organizer" ? "organizer" : "member",
        maxBudgetCents: m.maxBudget,
      })),
      costItems: trip.costItems.map((c) => ({
        id: c.id,
        title: c.title,
        amountCents: c.amountCents,
        scope: c.scope as "shared" | "branch" | "personal",
        participantIds: JSON.parse(c.participantIdsJson) as string[],
        payerId: c.payerId ?? undefined,
        source: c.source as "live" | "cached" | "estimated" | "mock",
      })),
    });
    const finalPlan = trip.versions[0]
      ? (JSON.parse(trip.versions[0].snapshotJson) as FinalTripPlan)
      : null;

    const payload = {
      tripId: trip.id,
      title: trip.title,
      origin: trip.origin,
      destination: trip.destination ?? trip.destinationPreference,
      startAt: trip.startAt.toISOString(),
      endAt: trip.endAt.toISOString(),
      status: trip.status,
      currentVersion: trip.currentVersion,
      memberCount: trip.members.length,
      stops: (finalPlan?.sharedSegments ?? []).slice(0, 6).map((s) => ({
        title: s.title,
        location: s.location,
        startAt: s.startAt,
        endAt: s.endAt,
      })),
      teamBudgetWarning: buildTeamAnonymousBudgetWarning(
        ledger.memberBreakdowns,
      ),
    };
    return rpcResult(id, {
      content: [{ type: "text", text: JSON.stringify(payload) }],
    });
  }

  if (toolName === "check_trip_conflicts") {
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const conflicts = (stored.consensus?.conflicts ?? []).map((c) => ({
      id: c.id,
      severity: c.severity,
      title: c.title,
      resolutionStatus: c.resolutionStatus,
    }));
    const pendingBranchCount =
      stored.governance?.pendingBranchMemberIds?.length ?? 0;
    return rpcResult(id, {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            tripId: trip.id,
            status: trip.status,
            conflictCount: conflicts.length,
            unresolvedBlockingCount: conflicts.filter(
              (c) =>
                c.severity === "blocking" && c.resolutionStatus !== "resolved",
            ).length,
            pendingBranchCount,
            conflicts,
          }),
        },
      ],
    });
  }

  if (toolName === "submit_trip_inspiration") {
    const rawText = typeof args.text === "string" ? args.text.trim() : "";
    if (!rawText) {
      return rpcError(id, -32602, "缺少必要参数 text");
    }
    const sanitized = sanitizeMaterialForAi(rawText);
    if (sanitized.promptInjection.flagged) {
      return rpcError(
        id,
        -32005,
        "安全拦截：检测到疑似提示词注入内容，已拒绝投递",
      );
    }
    const parsedShare = parseSharePassphraseText(sanitized.sanitizedText);
    const stored = parseWorkspaceJson(trip.workspaceJson);
    const nowIso = new Date().toISOString();
    const signal: MemberSignal = {
      id: `mcp-insp-${Date.now().toString(36)}`,
      memberId: null,
      kind: "inspiration",
      polarity: "positive",
      hardness: "soft",
      status: "pending",
      confidence: 0.85,
      content: parsedShare.title ?? sanitized.sanitizedText.slice(0, 120),
      source: {
        type: "member_input",
        label: "个人 AI 助理 (MCP 投递 · 待确认)",
        quote: sanitized.sanitizedText.slice(0, 200),
      },
      updatedAt: nowIso,
    };
    await prisma.trip.update({
      where: { id: trip.id },
      data: {
        workspaceJson: JSON.stringify({
          ...stored,
          signals: [...stored.signals, signal],
        }),
      },
    });
    notifyTripLiveSync(trip.id);

    return rpcResult(id, {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            accepted: true,
            signalId: signal.id,
            status: "pending",
            piiRedactionCount: sanitized.piiRedaction.redactionCount,
          }),
        },
      ],
    });
  }

  return rpcError(
    id,
    -32602,
    `禁止或未知的工具：${toolName}（高危写操作已从 MCP Server 物理隔离）`,
  );
}
