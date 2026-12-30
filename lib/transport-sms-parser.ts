import {
  redactSensitivePii,
  type PiiRedactionType,
} from "@/ai/rules/signal-extraction";

export type ParsedTicketSmsFields = {
  category: "rail" | "flight";
  channel: "12306" | "airline" | "other";
  serviceNumber: string;
  originName: string;
  destinationName: string;
  departAt: string;
  arriveAt: string;
  dateInferred: boolean;
  uncertainFields: string[];
  durationMinutes?: number;
  passengerCount: number;
  priceCents?: number;
  seatClass?: string;
  transferInfo?: string;
  extractionConfidence: number;
};

export type ParseTicketSmsResult =
  | {
      ok: true;
      fields: ParsedTicketSmsFields;
      sanitizedSms: string;
      piiRedactionCount: number;
      piiRedactionTypes: PiiRedactionType[];
      missingPriceNeedsBackfill: boolean;
    }
  | {
      ok: false;
      error: string;
      sanitizedSms: string;
      piiRedactionCount: number;
    };

function resolveYearAndDate(
  month: number,
  day: number,
  referenceDateIso?: string,
): { yyyyMmDd: string; dateInferred: boolean } {
  const ref = referenceDateIso ? new Date(referenceDateIso) : new Date();
  const baseYear = Number.isNaN(ref.getTime())
    ? new Date().getFullYear()
    : ref.getFullYear();
  const candidate = new Date(Date.UTC(baseYear, month - 1, day));
  const year =
    !Number.isNaN(ref.getTime()) &&
    candidate.getTime() < ref.getTime() - 90 * 24 * 60 * 60 * 1000
      ? baseYear + 1
      : baseYear;
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return { yyyyMmDd: `${year}-${mm}-${dd}`, dateInferred: false };
}

function buildChinaIso(dateStr: string, timeStr: string): string {
  const [h, m] = timeStr.split(":").map((part) => part.padStart(2, "0"));
  return `${dateStr}T${h}:${m}:00+08:00`;
}

function extractPriceCents(text: string): number | undefined {
  const match =
    /(?:票价|实付|金额|总价|共)[:：\s]*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元?/.exec(
      text,
    ) ?? /[¥￥]\s*(\d+(?:\.\d{1,2})?)/.exec(text);
  if (!match) return undefined;
  const yuan = Number(match[1]);
  if (!Number.isFinite(yuan) || yuan <= 0) return undefined;
  return Math.round(yuan * 100);
}

/**
 * Parses 12306 rail or airline ticket confirmation SMS into structured evidence.
 * Deterministically redacts passenger real names, order numbers, phone numbers,
 * and ID card numbers BEFORE extracting route/time/seat/gate metadata.
 */
export function parseDesensitizedTicketSms(
  rawSms: string,
  referenceDateIso?: string,
): ParseTicketSmsResult {
  const pii = redactSensitivePii(rawSms.trim());
  const text = pii.sanitizedText;
  if (!text) {
    return {
      ok: false,
      error: "出票短信内容不能为空",
      sanitizedSms: "",
      piiRedactionCount: 0,
    };
  }

  const railNumberMatch = /(?<![A-Za-z0-9])([GCDZTK]\d{1,4})\s*次?/.exec(text);
  const flightNumberMatch =
    /(?<![A-Za-z0-9])((?:CA|MU|CZ|HU|FM|MF|ZH|3U|SC|9C|GS|HO|JD|KN)\d{3,4})(?!\d)/.exec(
      text.toUpperCase(),
    );

  const isRail = Boolean(
    railNumberMatch || /铁路12306|12306|站\d{1,2}[:：]\d{2}开/.test(text),
  );
  const isFlight = !isRail && Boolean(flightNumberMatch);

  if (!isRail && !isFlight) {
    return {
      ok: false,
      error: "未能识别车次号（如 G1061）或航班号（如 CA1501），请检查短信内容",
      sanitizedSms: text,
      piiRedactionCount: pii.redactionCount,
    };
  }

  const dateFullMatch = /(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?/.exec(text);
  const dateMdMatch = /(\d{1,2})月(\d{1,2})日/.exec(text);

  let dateStr: string;
  let dateInferred = false;
  if (dateFullMatch) {
    dateStr = `${dateFullMatch[1]}-${dateFullMatch[2]!.padStart(2, "0")}-${dateFullMatch[3]!.padStart(2, "0")}`;
  } else if (dateMdMatch) {
    const resolved = resolveYearAndDate(
      Number(dateMdMatch[1]),
      Number(dateMdMatch[2]),
      referenceDateIso,
    );
    dateStr = resolved.yyyyMmDd;
    dateInferred = resolved.dateInferred;
  } else {
    const fallback = referenceDateIso
      ? referenceDateIso.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
    dateStr = fallback;
    dateInferred = true;
  }

  const uncertainFields: string[] = [];
  if (dateInferred) uncertainFields.push("dateInferred");

  const priceCents = extractPriceCents(text);
  if (priceCents === undefined) {
    uncertainFields.push("priceCents");
  }

  if (isRail) {
    const serviceNumber = railNumberMatch?.[1]?.toUpperCase() ?? "G000";
    const depMatch =
      /(?:^|[\s，,。号次座卧])([\u4e00-\u9fa5]{2,8}站?)\s*(\d{1,2}[:：]\d{2})\s*开/.exec(
        text,
      );
    const arrMatch =
      /(?:^|[\s，,。号次座卧])([\u4e00-\u9fa5]{2,8}站?)\s*(\d{1,2}[:：]\d{2})\s*(?:到|抵达)/.exec(
        text,
      );
    const routePairMatch =
      /([\u4e00-\u9fa5]{2,6}站?)\s*[-—→至到]\s*([\u4e00-\u9fa5]{2,6}站?)/.exec(
        text,
      );

    const originName = depMatch?.[1] ?? routePairMatch?.[1] ?? "出发站待核对";
    const destinationName =
      arrMatch?.[1] ?? routePairMatch?.[2] ?? "到达站待核对";
    if (!depMatch && !routePairMatch) uncertainFields.push("originName");
    if (!arrMatch && !routePairMatch) uncertainFields.push("destinationName");

    const departTime = (depMatch?.[2] ?? "09:00").replace("：", ":");
    const arriveTime = (arrMatch?.[2] ?? "12:00").replace("：", ":");
    if (!depMatch) uncertainFields.push("departAt");
    if (!arrMatch) uncertainFields.push("arriveAt");

    const departAt = buildChinaIso(dateStr, departTime);
    let arriveAt = buildChinaIso(dateStr, arriveTime);
    if (Date.parse(arriveAt) <= Date.parse(departAt)) {
      const nextDay = new Date(Date.parse(arriveAt) + 24 * 60 * 60 * 1000);
      arriveAt = `${nextDay.toISOString().slice(0, 10)}T${arriveTime}:00+08:00`;
      uncertainFields.push("dateInferred");
    }

    const seatMatch =
      /(商务座|一等座|二等座|软卧|硬卧|硬座|无座)/.exec(text);
    const coachSeatMatch = /(\d{1,2}车\s*\d{1,2}[A-Za-z]?号?)/.exec(text);
    const gateMatch = /(检票口\s*[A-Za-z0-9]+)/.exec(text);

    const durationMinutes = Math.max(
      1,
      Math.round((Date.parse(arriveAt) - Date.parse(departAt)) / 60_000),
    );
    const seatClass = [seatMatch?.[1], coachSeatMatch?.[1]]
      .filter(Boolean)
      .join(" ") || undefined;

    return {
      ok: true,
      fields: {
        category: "rail",
        channel: "12306",
        serviceNumber,
        originName,
        destinationName,
        departAt,
        arriveAt,
        dateInferred,
        uncertainFields: Array.from(new Set(uncertainFields)),
        durationMinutes,
        passengerCount: 1,
        ...(priceCents !== undefined ? { priceCents } : {}),
        ...(seatClass ? { seatClass } : {}),
        ...(gateMatch ? { transferInfo: gateMatch[1] } : {}),
        extractionConfidence: uncertainFields.filter((f) => f !== "priceCents")
          .length === 0
          ? 0.92
          : 0.72,
      },
      sanitizedSms: text,
      piiRedactionCount: pii.redactionCount,
      piiRedactionTypes: pii.redactionTypes,
      missingPriceNeedsBackfill: priceCents === undefined,
    };
  }

  // Flight SMS
  const serviceNumber = flightNumberMatch![1]!;
  const times = Array.from(text.matchAll(/(\d{1,2}[:：]\d{2})/g)).map((m) =>
    m[1]!.replace("：", ":"),
  );
  const departTime = times[0] ?? "09:00";
  const arriveTime = times[1] ?? "11:30";
  if (times.length < 2) uncertainFields.push("arriveAt");

  const routeMatch =
    /([\u4e00-\u9fa5]{2,8}(?:机场|T\d)?)\s*[-—→至到]\s*([\u4e00-\u9fa5]{2,8}(?:机场|T\d)?)/.exec(
      text,
    );
  const originName = routeMatch?.[1] ?? "出发机场待核对";
  const destinationName = routeMatch?.[2] ?? "到达机场待核对";
  if (!routeMatch) {
    uncertainFields.push("originName", "destinationName");
  }

  const departAt = buildChinaIso(dateStr, departTime);
  let arriveAt = buildChinaIso(dateStr, arriveTime);
  if (Date.parse(arriveAt) <= Date.parse(departAt)) {
    const nextDay = new Date(Date.parse(arriveAt) + 24 * 60 * 60 * 1000);
    arriveAt = `${nextDay.toISOString().slice(0, 10)}T${arriveTime}:00+08:00`;
    uncertainFields.push("dateInferred");
  }
  const durationMinutes = Math.max(
    1,
    Math.round((Date.parse(arriveAt) - Date.parse(departAt)) / 60_000),
  );
  const seatMatch = /(头等舱|公务舱|商务舱|超级经济舱|经济舱)/.exec(text);
  const gateMatch = /(登机口\s*[A-Za-z0-9]+)/.exec(text);

  return {
    ok: true,
    fields: {
      category: "flight",
      channel: "airline",
      serviceNumber,
      originName,
      destinationName,
      departAt,
      arriveAt,
      dateInferred,
      uncertainFields: Array.from(new Set(uncertainFields)),
      durationMinutes,
      passengerCount: 1,
      ...(priceCents !== undefined ? { priceCents } : {}),
      ...(seatMatch ? { seatClass: seatMatch[1] } : {}),
      ...(gateMatch ? { transferInfo: gateMatch[1] } : {}),
      extractionConfidence: uncertainFields.filter((f) => f !== "priceCents")
        .length === 0
        ? 0.9
        : 0.7,
    },
    sanitizedSms: text,
    piiRedactionCount: pii.redactionCount,
    piiRedactionTypes: pii.redactionTypes,
    missingPriceNeedsBackfill: priceCents === undefined,
  };
}
