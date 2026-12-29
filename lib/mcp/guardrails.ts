import {
  ALLOWED_CONFIDENCE_BY_SOURCE_KIND,
  enforceQuoteConfidenceGuard,
  humanConfirmationOnlyActionNames,
  RideQuoteSchema,
  sanitizeMaterialForAi,
  TransportOfferSchema,
  type DataConfidence,
  type RideQuote,
  type ToolProviderSourceKind,
  type TransportOffer,
} from "@/ai";

import type {
  McpBridgeCapability,
  McpCallToolRawResult,
  McpDiscoveredTool,
  McpServerConfig,
  McpTrustLevel,
} from "./types";

const HUMAN_ONLY_SET = new Set<string>(humanConfirmationOnlyActionNames);

const FORBIDDEN_MCP_TOOL_PATTERN =
  /^(confirm|cancel|pay|payment|checkout|purchase|refund|book|place_order|create_order|dispatch|delete|remove|drop|write|mutate|send|broadcast|share_profile|upload_pii)|(_confirm|_cancel|_payment|_refund|_order|_delete|_broadcast|_share)/i;

const STANDARD_FIVE_SEAT_PATTERN = /五座|5座|普通|sedan/i;

export function isRemoteToolSafeReadOnly(
  tool: McpDiscoveredTool,
  server: McpServerConfig,
): { allowed: boolean; reason?: string } {
  if (!server.allowedRemoteTools.includes(tool.name)) {
    return {
      allowed: false,
      reason: `远端工具 ${tool.name} 不在服务 ${server.id} 的 allowedRemoteTools 白名单内`,
    };
  }

  if (
    HUMAN_ONLY_SET.has(tool.name) ||
    FORBIDDEN_MCP_TOOL_PATTERN.test(tool.name)
  ) {
    return {
      allowed: false,
      reason: `远端工具 ${tool.name} 命中高风险写操作/确认动作拦截规则，禁止经 MCP 自动调用`,
    };
  }

  if (tool.annotations?.destructiveHint === true) {
    return {
      allowed: false,
      reason: `远端工具 ${tool.name} 标记为 destructiveHint=true，已拦截`,
    };
  }

  if (tool.annotations?.readOnlyHint === false) {
    return {
      allowed: false,
      reason: `远端工具 ${tool.name} 标记为 readOnlyHint=false（非只读），已拦截`,
    };
  }

  return { allowed: true };
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") {
    return sanitizeMaterialForAi(value).sanitizedText;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item));
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      output[key] = sanitizeValue(item);
    }
    return output;
  }
  return value;
}

export function sanitizeArgsForMcp(
  args: Record<string, unknown>,
): Record<string, unknown> {
  return sanitizeValue(args) as Record<string, unknown>;
}

function trustLevelToSourceKind(
  trustLevel: McpTrustLevel,
): ToolProviderSourceKind {
  return trustLevel;
}

function defaultConfidenceForTrustLevel(
  trustLevel: McpTrustLevel,
  capability: McpBridgeCapability,
): DataConfidence {
  if (capability === "get_weather") {
    return trustLevel === "heuristic_estimate" ? "estimated" : "cached";
  }
  if (trustLevel === "verified_live_api") return "live";
  if (trustLevel === "provider_cache") return "cached";
  return "estimated";
}

function assertConfidenceAllowed(
  sourceKind: ToolProviderSourceKind,
  confidence: DataConfidence,
  capability: McpBridgeCapability,
): void {
  const guard = enforceQuoteConfidenceGuard(sourceKind, confidence);
  if (!guard.allowed) {
    throw new Error(guard.reason ?? "MCP 响应可信度违规");
  }

  const effectivePolicy =
    capability === "get_weather"
      ? ALLOWED_CONFIDENCE_BY_SOURCE_KIND.weather_forecast
      : ALLOWED_CONFIDENCE_BY_SOURCE_KIND[sourceKind];

  if (!effectivePolicy.allowedConfidences.includes(confidence)) {
    throw new Error(
      `MCP 数据源 ${sourceKind} (${capability}) 仅允许可信度 [${effectivePolicy.allowedConfidences.join(", ")}]，禁止标注为 "${confidence}"`,
    );
  }
}

function extractPayload(rawResult: McpCallToolRawResult): unknown {
  if (rawResult.isError) {
    const errorText = rawResult.content
      ?.map((item) => item.text ?? "")
      .filter(Boolean)
      .join("；");
    throw new Error(errorText || "MCP 工具返回 isError=true");
  }

  if (rawResult.structuredContent !== undefined) {
    return rawResult.structuredContent;
  }

  const textChunks = (rawResult.content ?? [])
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text!.trim())
    .filter(Boolean);

  if (textChunks.length === 0) {
    throw new Error("MCP 工具未返回可用内容");
  }

  const joined = textChunks.join("\n");
  try {
    return JSON.parse(joined);
  } catch {
    return { text: joined };
  }
}

function normalizeConfidenceField(
  raw: unknown,
  fallback: DataConfidence,
): DataConfidence {
  if (
    raw === "live" ||
    raw === "cached" ||
    raw === "estimated" ||
    raw === "mock"
  ) {
    return raw;
  }
  return fallback;
}

export function normalizeMcpToolResult(params: {
  capability: McpBridgeCapability;
  server: McpServerConfig;
  rawArgs: Record<string, unknown>;
  rawResult: McpCallToolRawResult;
}): unknown {
  const { capability, server, rawArgs, rawResult } = params;
  const sourceKind = trustLevelToSourceKind(server.trustLevel);
  const defaultConfidence = defaultConfidenceForTrustLevel(
    server.trustLevel,
    capability,
  );
  const payload = extractPayload(rawResult);
  const nowIso = new Date().toISOString().replace("Z", "+00:00");

  if (capability === "get_weather") {
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const summary =
      typeof record.summary === "string" && record.summary.trim()
        ? record.summary.trim()
        : typeof record.text === "string" && record.text.trim()
          ? record.text.trim()
          : "";
    if (!summary) {
      throw new Error("MCP 天气响应缺少 summary");
    }
    const rainRisk =
      typeof record.rainRisk === "boolean"
        ? record.rainRisk
        : /雨|雪|雷/.test(summary);
    const confidence = normalizeConfidenceField(
      record.confidence,
      defaultConfidence,
    );
    assertConfidenceAllowed(sourceKind, confidence, capability);

    return {
      summary,
      rainRisk,
      confidence,
      sourceKind,
      mcpServerId: server.id,
    };
  }

  if (capability === "search_transport") {
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const rawOffers = Array.isArray(record.offers)
      ? record.offers
      : Array.isArray(payload)
        ? payload
        : [];
    if (rawOffers.length === 0) {
      throw new Error("MCP 交通搜索响应缺少 offers 数组");
    }

    const offers: TransportOffer[] = rawOffers.map((item) => {
      const candidate =
        item && typeof item === "object"
          ? { ...(item as Record<string, unknown>) }
          : {};
      const confidence = normalizeConfidenceField(
        candidate.confidence,
        defaultConfidence,
      );
      assertConfidenceAllowed(sourceKind, confidence, capability);
      candidate.confidence = confidence;
      if (typeof candidate.updatedAt !== "string") {
        candidate.updatedAt = nowIso;
      }
      if (typeof candidate.provider !== "string") {
        candidate.provider = `mcp:${server.id}`;
      }
      return TransportOfferSchema.parse(candidate);
    });

    return {
      offers,
      sourceKind,
      mcpServerId: server.id,
    };
  }

  if (capability === "quote_transport") {
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const rawOffer =
      record.offer && typeof record.offer === "object"
        ? (record.offer as Record<string, unknown>)
        : record;
    const candidate = { ...rawOffer };
    const confidence = normalizeConfidenceField(
      candidate.confidence,
      defaultConfidence,
    );
    assertConfidenceAllowed(sourceKind, confidence, capability);
    candidate.confidence = confidence;
    if (typeof candidate.updatedAt !== "string") {
      candidate.updatedAt = nowIso;
    }
    if (typeof candidate.provider !== "string") {
      candidate.provider = `mcp:${server.id}`;
    }
    return {
      offer: TransportOfferSchema.parse(candidate),
      sourceKind,
      mcpServerId: server.id,
    };
  }

  if (capability === "search_hotels") {
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const rawHotels = Array.isArray(record.hotels)
      ? record.hotels
      : Array.isArray(payload)
        ? payload
        : [];
    if (rawHotels.length === 0) {
      throw new Error("MCP 酒店搜索响应缺少 hotels 数组");
    }

    const hotels = rawHotels.map((item, idx) => {
      if (!item || typeof item !== "object") {
        throw new Error("MCP 酒店条目格式不合法");
      }
      const entry = item as Record<string, unknown>;
      const nightlyCents = Number(entry.nightlyCents);
      if (!Number.isInteger(nightlyCents) || nightlyCents < 0) {
        throw new Error("MCP 酒店 nightlyCents 必须为非负整数（分）");
      }
      const confidence = normalizeConfidenceField(
        entry.confidence,
        defaultConfidence,
      );
      assertConfidenceAllowed(sourceKind, confidence, capability);
      return {
        id:
          typeof entry.id === "string" && entry.id.trim()
            ? entry.id.trim()
            : `mcp-hotel-${server.id}-${idx + 1}`,
        name:
          typeof entry.name === "string" && entry.name.trim()
            ? entry.name.trim()
            : "未知酒店",
        nightlyCents,
        confidence,
      };
    });

    return {
      hotels,
      sourceKind,
      mcpServerId: server.id,
    };
  }

  if (capability === "check_attraction") {
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};
    const confidence = normalizeConfidenceField(
      record.confidence,
      defaultConfidence,
    );
    assertConfidenceAllowed(sourceKind, confidence, capability);
    const open =
      typeof record.open === "boolean"
        ? record.open
        : typeof record.text === "string"
          ? !/闭馆|暂停开放|关闭/.test(record.text)
          : true;
    return {
      open,
      openingHours:
        typeof record.openingHours === "string" ? record.openingHours : null,
      ticketPriceCents:
        typeof record.ticketPriceCents === "number" &&
        Number.isInteger(record.ticketPriceCents) &&
        record.ticketPriceCents >= 0
          ? record.ticketPriceCents
          : null,
      reservationHint:
        typeof record.reservationHint === "string"
          ? record.reservationHint
          : null,
      confidence,
      sourceKind,
      mcpServerId: server.id,
    };
  }

  // quote_ride: strict provenance + 5-seat taxi overload prevention
  const record =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const rawQuotes = Array.isArray(record.quotes)
    ? record.quotes
    : Array.isArray(payload)
      ? payload
      : [];
  if (rawQuotes.length === 0) {
    throw new Error("MCP 打车估价响应缺少 quotes 数组");
  }

  const passengerCount =
    typeof rawArgs.passengerCount === "number" &&
    Number.isFinite(rawArgs.passengerCount)
      ? rawArgs.passengerCount
      : 1;

  const quotes: RideQuote[] = [];
  const excludedOptions: Array<{ vehicleType: string; reason: string }> =
    Array.isArray(record.excludedOptions)
      ? (record.excludedOptions as Array<{ vehicleType: string; reason: string }>)
          .filter(
            (item) =>
              item &&
              typeof item.vehicleType === "string" &&
              typeof item.reason === "string",
          )
      : [];

  for (const item of rawQuotes) {
    const candidate =
      item && typeof item === "object"
        ? { ...(item as Record<string, unknown>) }
        : {};
    const confidence = normalizeConfidenceField(
      candidate.confidence,
      defaultConfidence,
    );
    assertConfidenceAllowed(sourceKind, confidence, capability);
    candidate.confidence = confidence;
    candidate.quoteSource = confidence;
    if (typeof candidate.quotedAt !== "string") {
      candidate.quotedAt = nowIso;
    }
    if (typeof candidate.provider !== "string") {
      candidate.provider = `mcp:${server.id}`;
    }

    const parsedQuote = RideQuoteSchema.parse(candidate);

    if (
      STANDARD_FIVE_SEAT_PATTERN.test(parsedQuote.vehicleType) &&
      parsedQuote.maxPassengers > 4
    ) {
      throw new Error(
        `MCP 车型 "${parsedQuote.vehicleType}" 为普通五座车但声明核载 ${parsedQuote.maxPassengers} 人，已拦截`,
      );
    }

    if (passengerCount > 4 && parsedQuote.maxPassengers < passengerCount) {
      excludedOptions.push({
        vehicleType: parsedQuote.vehicleType,
        reason: `核载最多 ${parsedQuote.maxPassengers} 名乘客，不能安排 ${passengerCount} 名乘客`,
      });
      continue;
    }

    quotes.push(parsedQuote);
  }

  if (quotes.length === 0) {
    throw new Error(
      `MCP 打车估价在核载校验后无可用车型（乘客数 ${passengerCount}）`,
    );
  }

  return {
    quotes,
    excludedOptions,
    sourceKind,
    mcpServerId: server.id,
  };
}
