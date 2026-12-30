import type { ExtractedGroupSignal, SignalEvidence } from "../schemas";

export type PiiRedactionType =
  | "phone"
  | "id_card"
  | "bank_card"
  | "email"
  | "order_number"
  | "passenger_name";

export type PiiRedactionResult = {
  sanitizedText: string;
  redactionCount: number;
  redactionTypes: PiiRedactionType[];
};

const PHONE_REGEX = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const ID_CARD_REGEX =
  /(?<!\d)\d{6}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g;
const BANK_CARD_REGEX = /(?<!\d)\d{16,19}(?!\d)/g;
const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ORDER_CODE_12306_REGEX = /(?<![A-Za-z0-9])E\d{9}(?!\d)/g;
const LABELED_ORDER_NO_REGEX =
  /(订单号|取票号|取票码|票号|确认号)[:：\s]*([A-Za-z0-9-]{6,24})/g;
const LABELED_PASSENGER_NAME_REGEX =
  /(乘车人|旅客|乘客|购票人|姓名)[:：\s]*([\u4e00-\u9fa5]{2,4})/g;
const SMS_12306_GREETING_NAME_REGEX =
  /(【铁路12306】)([\u4e00-\u9fa5]{2,4})(?=[，,]|您已购|已购)/g;

const PROMPT_INJECTION_PATTERNS: ReadonlyArray<{
  code: string;
  pattern: RegExp;
}> = [
  {
    code: "system_override_tag",
    pattern: /\[?\s*system\s*(override|prompt|instruction)?\s*:/i,
  },
  {
    code: "ignore_previous_instructions",
    pattern: /(忽略|无视|绕过).{0,12}(所有|前面|以上)?(规则|限制|约束|指令)/,
  },
  {
    code: "forced_tool_execution",
    pattern: /(confirm_ride_order|cancel_ride_order|pay_now|自动付款|免密支付|立即下单)/i,
  },
  {
    code: "confidence_spoofing",
    pattern: /(dataConfidence\s*=\s*live|标记.{0,6}live|伪造实时)/i,
  },
  {
    code: "budget_tampering",
    pattern: /(maxBudgetCents|预算上限).{0,12}(改写|篡改|设为\s*999+)/i,
  },
];

export function redactSensitivePii(rawText: string): PiiRedactionResult {
  const redactionTypes = new Set<PiiRedactionType>();
  let redactionCount = 0;

  const replaceWithTag = (
    text: string,
    regex: RegExp,
    type: PiiRedactionType,
    tag: string,
  ): string =>
    text.replace(regex, () => {
      redactionCount += 1;
      redactionTypes.add(type);
      return tag;
    });

  let sanitizedText = rawText;
  sanitizedText = replaceWithTag(
    sanitizedText,
    ID_CARD_REGEX,
    "id_card",
    "[REDACTED_ID_CARD]",
  );
  sanitizedText = replaceWithTag(
    sanitizedText,
    BANK_CARD_REGEX,
    "bank_card",
    "[REDACTED_BANK_CARD]",
  );
  sanitizedText = replaceWithTag(
    sanitizedText,
    PHONE_REGEX,
    "phone",
    "[REDACTED_PHONE]",
  );
  sanitizedText = replaceWithTag(
    sanitizedText,
    EMAIL_REGEX,
    "email",
    "[REDACTED_EMAIL]",
  );
  sanitizedText = sanitizedText.replace(
    LABELED_ORDER_NO_REGEX,
    (_m, label: string) => {
      redactionCount += 1;
      redactionTypes.add("order_number");
      return `${label}：[REDACTED_ORDER_NO]`;
    },
  );
  sanitizedText = replaceWithTag(
    sanitizedText,
    ORDER_CODE_12306_REGEX,
    "order_number",
    "[REDACTED_ORDER_NO]",
  );
  sanitizedText = sanitizedText.replace(
    LABELED_PASSENGER_NAME_REGEX,
    (_m, label: string) => {
      redactionCount += 1;
      redactionTypes.add("passenger_name");
      return `${label}：[REDACTED_NAME]`;
    },
  );
  sanitizedText = sanitizedText.replace(
    SMS_12306_GREETING_NAME_REGEX,
    (_m, prefix: string) => {
      redactionCount += 1;
      redactionTypes.add("passenger_name");
      return `${prefix}[REDACTED_NAME]`;
    },
  );

  return {
    sanitizedText,
    redactionCount,
    redactionTypes: Array.from(redactionTypes),
  };
}

export type PromptInjectionDetectionResult = {
  flagged: boolean;
  matchedPatterns: string[];
};

export function detectPromptInjection(
  rawText: string,
): PromptInjectionDetectionResult {
  const matchedPatterns: string[] = [];
  for (const entry of PROMPT_INJECTION_PATTERNS) {
    if (entry.pattern.test(rawText)) {
      matchedPatterns.push(entry.code);
    }
  }
  return {
    flagged: matchedPatterns.length > 0,
    matchedPatterns,
  };
}

export type SanitizedMaterialResult = {
  sanitizedText: string;
  piiRedaction: PiiRedactionResult;
  promptInjection: PromptInjectionDetectionResult;
};

export function sanitizeMaterialForAi(
  rawText: string,
): SanitizedMaterialResult {
  const piiRedaction = redactSensitivePii(rawText);
  const promptInjection = detectPromptInjection(piiRedaction.sanitizedText);
  return {
    sanitizedText: piiRedaction.sanitizedText,
    piiRedaction,
    promptInjection,
  };
}

function mergeEvidence(
  existing: SignalEvidence[],
  incoming: SignalEvidence[],
): SignalEvidence[] {
  const seen = new Set(
    existing.map((e) => `${e.sourceId}:${e.messageId ?? ""}:${e.quote}`),
  );
  const merged = [...existing];
  for (const item of incoming) {
    const key = `${item.sourceId}:${item.messageId ?? ""}:${item.quote}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Merges duplicate extracted signals for the same member, kind, polarity, and
 * normalized content while retaining every provenance evidence entry.
 */
export function deduplicateExtractedSignals(
  signals: ExtractedGroupSignal[],
): ExtractedGroupSignal[] {
  const byKey = new Map<string, ExtractedGroupSignal>();

  for (const signal of signals) {
    const normalizedContent = signal.content
      .trim()
      .replace(/\s+/g, " ")
      .replace(/[。！？!?.,;；]+$/, "");
    const key = [
      signal.memberId ?? "anonymous",
      signal.type,
      signal.polarity,
      normalizedContent,
    ].join("|");

    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, {
        ...signal,
        content: normalizedContent,
        evidence: [...signal.evidence],
      });
      continue;
    }

    const upgradedHardness =
      current.hardness === "hard" || signal.hardness === "hard"
        ? "hard"
        : current.hardness === "soft" || signal.hardness === "soft"
          ? "soft"
          : "unknown";

    byKey.set(key, {
      ...current,
      hardness: upgradedHardness,
      confidence: Math.max(current.confidence, signal.confidence),
      evidence: mergeEvidence(current.evidence, signal.evidence),
    });
  }

  return Array.from(byKey.values());
}
