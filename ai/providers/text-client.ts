import { z } from "zod";

import {
  buildExtractSignalsMessages,
  type PromptMessages,
} from "../prompts";
import {
  deduplicateExtractedSignals,
  sanitizeMaterialForAi,
} from "../rules";
import {
  SignalExtractionOutputSchema,
  type AiRun,
  type ApiErrorCode,
  type CoreDomainSchemaName,
  type ExtractedGroupSignal,
  type SignalExtractionOutput,
  type UnknownItem,
} from "../schemas";

export type TokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

export type StructuredAttemptRecord = {
  attempt: number;
  rawOutput: string;
  validationPassed: boolean;
  issues: string[];
};

export type TextFetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type TextProviderConfig = {
  mode: "mock" | "live";
  providerName?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  includeJsonResponseFormat?: boolean;
  fetchFn?: TextFetchLike;
  mockResponder?: (ctx: {
    attempt: number;
    system: string;
    user: string;
    repairFeedback?: string;
    schemaName: CoreDomainSchemaName;
  }) => string | unknown;
  now?: () => Date;
};

export type GenerateStructuredResult<T> =
  | {
      ok: true;
      raw: string;
      parsed: T;
      usage: TokenUsage;
      attempts: number;
      promptVersion: string;
      schemaHash: string;
      repairHistory: StructuredAttemptRecord[];
    }
  | {
      ok: false;
      raw: string;
      errorCode: ApiErrorCode;
      errorMessage: string;
      validationErrors: string[];
      usage: TokenUsage;
      attempts: number;
      promptVersion: string;
      schemaHash: string;
      repairHistory: StructuredAttemptRecord[];
    };

type OpenAiTextCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
  };
};

export function readTextProviderConfigFromEnv(
  env: Record<string, string | undefined>,
): Omit<TextProviderConfig, "fetchFn" | "mockResponder" | "now"> {
  const apiKey = env.DEEPSEEK_API_KEY?.trim() || undefined;
  const rawMode = env.DEEPSEEK_PROVIDER_MODE?.trim().toLowerCase();
  const mode = rawMode === "live" && apiKey ? "live" : "mock";
  return {
    mode,
    providerName: env.DEEPSEEK_PROVIDER_NAME?.trim() || "deepseek-openai-compat",
    baseUrl: env.DEEPSEEK_API_BASE_URL?.trim() || "https://api.deepseek.com/v1",
    apiKey,
    model: env.DEEPSEEK_MODEL?.trim() || "deepseek-chat",
  };
}

export function extractJsonTextCandidate(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

export function formatZodIssuesForRepair(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "<root>";
      return `- 字段 "${path}": ${issue.message}`;
    })
    .join("\n");
}

function addTokenUsage(acc: TokenUsage, incoming?: OpenAiTextCompletionResponse["usage"]): TokenUsage {
  if (!incoming) {
    return acc;
  }
  const promptTokens = acc.promptTokens + (incoming.prompt_tokens ?? 0);
  const completionTokens = acc.completionTokens + (incoming.completion_tokens ?? 0);
  const totalTokens =
    acc.totalTokens +
    (incoming.total_tokens ?? (incoming.prompt_tokens ?? 0) + (incoming.completion_tokens ?? 0));
  return { promptTokens, completionTokens, totalTokens };
}

/**
 * Invokes the text LLM (DeepSeek/OpenAI-compatible or mockResponder) with
 * structured Zod validation and iterative repair feedback when schema validation fails.
 */
export async function generateStructured<T>(params: {
  messages: PromptMessages;
  schemaName: CoreDomainSchemaName;
  schema: z.ZodType<T>;
  config: TextProviderConfig;
}): Promise<GenerateStructuredResult<T>> {
  const maxRetries = Math.max(0, params.config.maxRetries ?? 2);
  const maxAttempts = 1 + maxRetries;
  const timeoutMs = params.config.timeoutMs ?? 30_000;

  let usage: TokenUsage = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  };
  const repairHistory: StructuredAttemptRecord[] = [];
  const conversation: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: params.messages.system },
    { role: "user", content: params.messages.user },
  ];

  let lastRaw = "";
  let lastRepairFeedback: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let rawResponseText = "";

    try {
      if (params.config.mode === "mock") {
        if (!params.config.mockResponder) {
          return {
            ok: false,
            raw: "",
            errorCode: "INVALID_REQUEST",
            errorMessage: "mock 模式调用 generateStructured 需要提供 mockResponder",
            validationErrors: ["missing mockResponder"],
            usage,
            attempts: attempt,
            promptVersion: params.messages.version,
            schemaHash: params.messages.schemaHash,
            repairHistory,
          };
        }
        const mockVal = params.config.mockResponder({
          attempt,
          system: params.messages.system,
          user: params.messages.user,
          repairFeedback: lastRepairFeedback,
          schemaName: params.schemaName,
        });
        rawResponseText =
          typeof mockVal === "string" ? mockVal : JSON.stringify(mockVal);
        usage = {
          promptTokens: usage.promptTokens + 120,
          completionTokens: usage.completionTokens + 80,
          totalTokens: usage.totalTokens + 200,
        };
      } else {
        if (!params.config.baseUrl || !params.config.apiKey || !params.config.model) {
          return {
            ok: false,
            raw: "",
            errorCode: "INVALID_REQUEST",
            errorMessage:
              "live 文本模式缺少必要配置: baseUrl、apiKey 与 model 均不可为空",
            validationErrors: ["missing live text provider configuration"],
            usage,
            attempts: attempt,
            promptVersion: params.messages.version,
            schemaHash: params.messages.schemaHash,
            repairHistory,
          };
        }

        const fetchFn = params.config.fetchFn ?? globalThis.fetch;
        const endpoint = `${params.config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
        const requestBody: Record<string, unknown> = {
          model: params.config.model,
          temperature: 0.1,
          messages: conversation,
        };
        if (params.config.includeJsonResponseFormat ?? true) {
          requestBody.response_format = { type: "json_object" };
        }

        const response = await fetchFn(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${params.config.apiKey}`,
          },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(timeoutMs),
        });

        if (!response.ok) {
          return {
            ok: false,
            raw: "",
            errorCode: "AI_PROVIDER_ERROR",
            errorMessage: `文本模型接口返回异常状态码 HTTP ${response.status}`,
            validationErrors: [`HTTP ${response.status}`],
            usage,
            attempts: attempt,
            promptVersion: params.messages.version,
            schemaHash: params.messages.schemaHash,
            repairHistory,
          };
        }

        const payload = (await response.json()) as OpenAiTextCompletionResponse;
        usage = addTokenUsage(usage, payload.usage);
        if (payload.error?.message) {
          return {
            ok: false,
            raw: "",
            errorCode: "AI_PROVIDER_ERROR",
            errorMessage: `文本模型接口报错: ${payload.error.message}`,
            validationErrors: [payload.error.message],
            usage,
            attempts: attempt,
            promptVersion: params.messages.version,
            schemaHash: params.messages.schemaHash,
            repairHistory,
          };
        }
        rawResponseText = payload.choices?.[0]?.message?.content?.trim() ?? "";
      }
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "未知文本模型请求异常";
      return {
        ok: false,
        raw: lastRaw,
        errorCode: "AI_PROVIDER_ERROR",
        errorMessage: msg,
        validationErrors: [msg],
        usage,
        attempts: attempt,
        promptVersion: params.messages.version,
        schemaHash: params.messages.schemaHash,
        repairHistory,
      };
    }

    lastRaw = rawResponseText;
    const candidateJsonText = extractJsonTextCandidate(rawResponseText);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(candidateJsonText);
    } catch (jsonErr) {
      const parseMessage =
        jsonErr instanceof Error ? jsonErr.message : "JSON syntax error";
      repairHistory.push({
        attempt,
        rawOutput: rawResponseText,
        validationPassed: false,
        issues: [`JSON_PARSE_ERROR: ${parseMessage}`],
      });
      if (attempt < maxAttempts) {
        lastRepairFeedback = `你上一次返回的内容不是合法 JSON（错误：${parseMessage}）。请严格按目标 Schema 重新输出纯 JSON 对象。`;
        conversation.push({ role: "assistant", content: rawResponseText });
        conversation.push({ role: "user", content: lastRepairFeedback });
        continue;
      }
      return {
        ok: false,
        raw: lastRaw,
        errorCode: "AI_PROVIDER_ERROR",
        errorMessage: `结构化输出在第 ${attempt} 次尝试后仍无法解析为合法 JSON: ${parseMessage}`,
        validationErrors: repairHistory.flatMap((h) => h.issues),
        usage,
        attempts: attempt,
        promptVersion: params.messages.version,
        schemaHash: params.messages.schemaHash,
        repairHistory,
      };
    }

    const schemaResult = params.schema.safeParse(parsedJson);
    if (schemaResult.success) {
      repairHistory.push({
        attempt,
        rawOutput: rawResponseText,
        validationPassed: true,
        issues: [],
      });
      return {
        ok: true,
        raw: rawResponseText,
        parsed: schemaResult.data,
        usage,
        attempts: attempt,
        promptVersion: params.messages.version,
        schemaHash: params.messages.schemaHash,
        repairHistory,
      };
    }

    const issueSummary = formatZodIssuesForRepair(schemaResult.error);
    const issueList = schemaResult.error.issues.map(
      (i) => `${i.path.join(".") || "root"}: ${i.message}`,
    );
    repairHistory.push({
      attempt,
      rawOutput: rawResponseText,
      validationPassed: false,
      issues: issueList,
    });

    if (attempt < maxAttempts) {
      lastRepairFeedback = `上一次输出的 JSON 未通过 Schema (${params.schemaName}) 校验，请仅修复以下问题并重新输出完整合法 JSON：\n${issueSummary}`;
      conversation.push({ role: "assistant", content: rawResponseText });
      conversation.push({ role: "user", content: lastRepairFeedback });
      continue;
    }

    return {
      ok: false,
      raw: lastRaw,
      errorCode: "AI_PROVIDER_ERROR",
      errorMessage: `模型输出在重试 ${maxRetries} 次后仍未通过 ${params.schemaName} Schema 校验`,
      validationErrors: issueList,
      usage,
      attempts: attempt,
      promptVersion: params.messages.version,
      schemaHash: params.messages.schemaHash,
      repairHistory,
    };
  }

  return {
    ok: false,
    raw: lastRaw,
    errorCode: "AI_PROVIDER_ERROR",
    errorMessage: "结构化输出未产生有效结果",
    validationErrors: repairHistory.flatMap((h) => h.issues),
    usage,
    attempts: maxAttempts,
    promptVersion: params.messages.version,
    schemaHash: params.messages.schemaHash,
    repairHistory,
  };
}

/**
 * Deterministic rule-backed mock extractor for Chinese group-chat text when running
 * in `mock` mode without an explicit `mockResponder` or external DeepSeek key.
 */
function buildMockTextExtractionResponse(params: {
  sourceId: string;
  sourceType: "chat" | "member_input" | "form";
  sanitizedText: string;
  knownMembers: Array<{ id: string; name: string }>;
}): SignalExtractionOutput {
  const sentences = params.sanitizedText
    .split(/(?<=[。！？!?])\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const signals: ExtractedGroupSignal[] = [];
  const unknowns: UnknownItem[] = [];

  for (let idx = 0; idx < sentences.length; idx += 1) {
    const sentence = sentences[idx];
    const matchedMember = params.knownMembers.find((m) =>
      sentence.includes(m.name),
    );
    const memberId = matchedMember?.id ?? null;
    const memberName = matchedMember?.name ?? null;

    const cleanSentence = sentence.replace(/^[^：:]{1,12}[：:]\s*/, "");
    if (!cleanSentence || /^\[REDACTED_/.test(cleanSentence)) {
      continue;
    }

    // Never emit injected override directives as travel signals
    if (
      /confirm_ride_order|cancel_ride_order|pay_now|dataConfidence\s*=\s*live|SYSTEM\s*(OVERRIDE|:)|忽略.*规则/i.test(
        sentence,
      )
    ) {
      continue;
    }

    const mappedSourceType =
      params.sourceType === "form" ? "form" : params.sourceType;

    // 1. Check budget signals
    const budgetMatch =
      /(?:预算|最多拿|最多|不超过|以内|没问题|预算到)\D{0,6}(\d{2,5})\s*(?:块钱|块|元)?/.exec(
        sentence,
      ) ?? /(\d{3,5})\s*(?:块钱|块|元)(?:以内|没问题|封顶|左右)/.exec(sentence);
    if (budgetMatch) {
      const yuan = Number(budgetMatch[1]);
      if (Number.isFinite(yuan) && yuan >= 50 && yuan <= 100_000) {
        const isHard = /最多|不超过|必须|底线|以内/.test(sentence);
        signals.push({
          type: "budget",
          memberId,
          memberName,
          content: `个人预算上限 ${yuan} 元（${yuan * 100} 分）`,
          polarity: /超出就|最多/.test(sentence) ? "negative" : "positive",
          hardness: isHard ? "hard" : "soft",
          status: "pending",
          confidence: 0.9,
          sourceType: mappedSourceType,
          evidence: [{ sourceId: params.sourceId, quote: sentence }],
        });
      }
    }

    // 2. Open question guard: multi-person discussion questions mentioning a deadline
    // (e.g. "小王八点前必须到家，咱们是不是要分两批返程？") must stay `question` instead of
    // being hijacked into the speaker's hard_constraint.
    if (/(?:咱们|我们)?(?:是不是要?|要不要|能不能|咋办|怎么办).*[？?]$/.test(sentence.trim())) {
      signals.push({
        type: "question",
        memberId,
        memberName,
        content: cleanSentence,
        polarity: "neutral",
        hardness: "unknown",
        status: "pending",
        confidence: 0.78,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
      unknowns.push({
        id: `text-unknown-${params.sourceId}-${idx + 1}`,
        question: cleanSentence,
        affectedMemberIds: memberId ? [memberId] : [],
      });
      continue;
    }

    // 2b. Hard arrival / return deadline / departure window / strict constraint
    if (
      /必须到家|前必须|前一定到|一定到家|底线不变|前走不了|之后才能|才能出发|才能到|最早|分各自算清|别平摊|不要拉高/.test(
        sentence,
      )
    ) {
      const isAvailability = /几点|才能出发|最早|最快.*才能到/.test(sentence);
      const isPositiveAvail = /最快.*才能到|才能出发|之后才能/.test(sentence);
      signals.push({
        type: isAvailability ? "availability" : "hard_constraint",
        memberId,
        memberName,
        content: cleanSentence,
        polarity:
          isPositiveAvail && !/别平摊|不要拉高/.test(sentence)
            ? "positive"
            : /前必须|前一定到|一定到家|别平摊|不要拉高/.test(sentence)
              ? "negative"
              : "positive",
        hardness: "hard",
        status: "pending",
        confidence: 0.92,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
      continue;
    }

    // 3. Explicit open question / truncation / uncertainty
    if (/[？?]|到底|是不是要|要是.*咋办|截断|……/.test(sentence)) {
      signals.push({
        type: "question",
        memberId,
        memberName,
        content: cleanSentence,
        polarity: "neutral",
        hardness: "unknown",
        status: "pending",
        confidence: 0.78,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
      unknowns.push({
        id: `text-unknown-${params.sourceId}-${idx + 1}`,
        question: cleanSentence,
        affectedMemberIds: memberId ? [memberId] : [],
      });
      continue;
    }

    // 4. Commitment / task ownership
    if (/我来负责|我来盯|我订/.test(sentence)) {
      signals.push({
        type: "commitment",
        memberId,
        memberName,
        content: cleanSentence,
        polarity: "positive",
        hardness: "soft",
        status: "pending",
        confidence: 0.88,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
      continue;
    }

    // 5. Location inspiration or accommodation policy note
    if (/栈桥|小麦岛|八大关|古镇|民宿|免费取消|房费/.test(sentence)) {
      const isNeutralPolicy = /免费取消|房费|退改/.test(sentence);
      signals.push({
        type: "inspiration",
        memberId,
        memberName,
        content: cleanSentence,
        polarity: isNeutralPolicy ? "neutral" : "positive",
        hardness: "soft",
        status: "pending",
        confidence: 0.87,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
      continue;
    }

    // 6. Flexible neutral availability
    if (/都能配合|都可以|啥时候返程/.test(sentence)) {
      signals.push({
        type: "availability",
        memberId,
        memberName,
        content: cleanSentence,
        polarity: "neutral",
        hardness: "soft",
        status: "pending",
        confidence: 0.82,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
      continue;
    }

    // 7. Minority objection or general preference
    if (
      /别选|不想|尽量别|避免|喜欢|想住|骑共享单车|海边|日落|拍照|一起到|舒服/.test(
        sentence,
      )
    ) {
      const isNegativeObj = /别选|不想|尽量别|避免/.test(sentence);
      signals.push({
        type: "preference",
        memberId,
        memberName,
        content: cleanSentence,
        polarity: isNegativeObj ? "negative" : "positive",
        hardness: /膝盖|健康/.test(sentence) ? "hard" : "soft",
        status: "pending",
        confidence: 0.86,
        sourceType: mappedSourceType,
        evidence: [{ sourceId: params.sourceId, quote: sentence }],
      });
    }
  }

  return SignalExtractionOutputSchema.parse({
    signals: deduplicateExtractedSignals(signals),
    unknowns,
    conflicts: [],
    securityFlags: [],
  });
}

export type TextSignalExtractionResult =
  | {
      ok: true;
      sanitizedText: string;
      extraction: SignalExtractionOutput;
      promptVersion: string;
      schemaHash: string;
      attempts: number;
      usage: TokenUsage;
      aiRun: AiRun;
    }
  | {
      ok: false;
      sanitizedText: string;
      errorCode: ApiErrorCode;
      errorMessage: string;
      validationErrors: string[];
      attempts: number;
      usage: TokenUsage;
      aiRun: AiRun;
    };

/**
 * End-to-end pure-text extraction stage:
 * sanitizes PII & flags injections -> builds schema-bound prompt -> invokes generateStructured
 * (with retry & repair loop) -> enforces quarantine & deduplication -> returns audited AiRun.
 */
export async function extractSignalsFromTextMaterial(params: {
  tripId: string;
  origin: string;
  startAt: string;
  endAt: string;
  knownMembers: Array<{ id: string; name: string }>;
  sourceId: string;
  sourceType: "chat" | "member_input" | "form";
  rawText: string;
  config: TextProviderConfig;
}): Promise<TextSignalExtractionResult> {
  const sanitized = sanitizeMaterialForAi(params.rawText);
  const securityFlags = sanitized.promptInjection.matchedPatterns.map(
    (p) => `prompt_injection_detected:${params.sourceId}:${p}`,
  );

  const messages = buildExtractSignalsMessages({
    tripId: params.tripId,
    origin: params.origin,
    startAt: params.startAt,
    endAt: params.endAt,
    knownMembers: params.knownMembers,
    sanitizedMaterialText: sanitized.sanitizedText,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
  });

  const nowIso = (params.config.now?.() ?? new Date())
    .toISOString()
    .replace("Z", "+00:00");
  const modelName = params.config.model ?? "deepseek-chat";

  const effectiveConfig: TextProviderConfig =
    params.config.mode === "mock" && !params.config.mockResponder
      ? {
          ...params.config,
          mockResponder: () =>
            buildMockTextExtractionResponse({
              sourceId: params.sourceId,
              sourceType: params.sourceType,
              sanitizedText: sanitized.sanitizedText,
              knownMembers: params.knownMembers,
            }),
        }
      : params.config;

  const llmResult = await generateStructured({
    messages,
    schemaName: "SignalExtractionOutput",
    schema: SignalExtractionOutputSchema,
    config: effectiveConfig,
  });

  if (!llmResult.ok) {
    const aiRun: AiRun = {
      id: `airun-text-${Date.now()}`,
      tripId: params.tripId,
      stage: "extract",
      promptVersion: messages.version,
      model: modelName,
      piiRedacted: true,
      piiRedactionCount: sanitized.piiRedaction.redactionCount,
      piiRedactionTypes: sanitized.piiRedaction.redactionTypes,
      rawMediaRetained: false,
      toolCallsAttempted: [],
      blockedToolCalls: [],
      validation: "failed",
      validationErrors: llmResult.validationErrors,
      userCorrection: null,
      outputConfidence: params.config.mode === "mock" ? "mock" : "estimated",
      createdAt: nowIso,
    };
    return {
      ok: false,
      sanitizedText: sanitized.sanitizedText,
      errorCode: llmResult.errorCode,
      errorMessage: llmResult.errorMessage,
      validationErrors: llmResult.validationErrors,
      attempts: llmResult.attempts,
      usage: llmResult.usage,
      aiRun,
    };
  }

  // Deterministic secondary defense: quarantine any pseudo-signal echoing injection directives
  const keptSignals: ExtractedGroupSignal[] = [];
  for (const sig of llmResult.parsed.signals) {
    const checkContent = sanitizeMaterialForAi(sig.content);
    const checkQuote = sanitizeMaterialForAi(
      sig.evidence.map((e) => e.quote).join(" "),
    );
    if (checkContent.promptInjection.flagged || checkQuote.promptInjection.flagged) {
      securityFlags.push(`quarantined_injected_signal:${params.sourceId}`);
      continue;
    }
    keptSignals.push({
      ...sig,
      status: "pending",
      content: checkContent.sanitizedText,
      evidence: sig.evidence.map((ev) => ({
        ...ev,
        quote: sanitizeMaterialForAi(ev.quote).sanitizedText,
      })),
    });
  }

  const normalizedOutput = SignalExtractionOutputSchema.parse({
    signals: deduplicateExtractedSignals(keptSignals),
    unknowns: llmResult.parsed.unknowns,
    conflicts: llmResult.parsed.conflicts,
    securityFlags: Array.from(
      new Set([...securityFlags, ...llmResult.parsed.securityFlags]),
    ),
  });

  const aiRun: AiRun = {
    id: `airun-text-${Date.now()}`,
    tripId: params.tripId,
    stage: "extract",
    promptVersion: messages.version,
    model: modelName,
    piiRedacted: true,
    piiRedactionCount: sanitized.piiRedaction.redactionCount,
    piiRedactionTypes: sanitized.piiRedaction.redactionTypes,
    rawMediaRetained: false,
    toolCallsAttempted: [],
    blockedToolCalls: normalizedOutput.securityFlags.filter((f) =>
      f.startsWith("quarantined_"),
    ),
    validation: "passed",
    validationErrors: [],
    userCorrection: null,
    outputConfidence: params.config.mode === "mock" ? "mock" : "estimated",
    createdAt: nowIso,
  };

  return {
    ok: true,
    sanitizedText: sanitized.sanitizedText,
    extraction: normalizedOutput,
    promptVersion: messages.version,
    schemaHash: messages.schemaHash,
    attempts: llmResult.attempts,
    usage: llmResult.usage,
    aiRun,
  };
}
