const ISO_WITH_OFFSET_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|([+-])(\d{2}):(\d{2}))$/;

export type ParsedZonedTimestamp = {
  iso: string;
  epochMs: number;
  offsetMinutes: number;
  offsetLabel: string;
  wallClock: {
    year: number;
    month: number;
    day: number;
    weekday: number; // 0 = Sunday .. 6 = Saturday in the timestamp's timezone
    hour: number;
    minute: number;
    second: number;
  };
};

function computeWallClockFromShiftedEpoch(
  epochMs: number,
  offsetMinutes: number,
): ParsedZonedTimestamp["wallClock"] {
  // Using UTC getters on offset-shifted epoch ensures 100% OS/CI-timezone independence.
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

/**
 * Strictly parses an ISO-8601 timestamp carrying an explicit timezone offset (`+08:00`, `Z`, etc.).
 * Rejects naive local timestamps without offsets to prevent silent 8-hour CI/server skew.
 */
export function parseZonedTimestamp(iso: string): ParsedZonedTimestamp {
  const match = ISO_WITH_OFFSET_REGEX.exec(iso.trim());
  if (!match) {
    throw new Error(
      `INVALID_DATE_RANGE: 时间 "${iso}" 必须包含明确的 ISO 8601 时区偏移（如 +08:00）`,
    );
  }

  const epochMs = Date.parse(iso);
  if (Number.isNaN(epochMs)) {
    throw new Error(`INVALID_DATE_RANGE: 无效的日期时间格式 "${iso}"`);
  }

  const tzToken = match[8];
  let offsetMinutes = 0;
  let offsetLabel = "Z";
  if (tzToken !== "Z") {
    const sign = match[9] === "-" ? -1 : 1;
    const hours = Number(match[10]);
    const mins = Number(match[11]);
    if (hours > 23 || mins > 59) {
      throw new Error(`INVALID_DATE_RANGE: 无效时区偏移 "${tzToken}"`);
    }
    offsetMinutes = sign * (hours * 60 + mins);
    offsetLabel = tzToken;
  }

  return {
    iso,
    epochMs,
    offsetMinutes,
    offsetLabel,
    wallClock: computeWallClockFromShiftedEpoch(epochMs, offsetMinutes),
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatZonedEpoch(
  epochMs: number,
  offsetMinutes: number,
): string {
  const wc = computeWallClockFromShiftedEpoch(epochMs, offsetMinutes);
  const absOffset = Math.abs(offsetMinutes);
  const sign = offsetMinutes < 0 ? "-" : "+";
  const offsetStr =
    offsetMinutes === 0 && absOffset === 0
      ? "+00:00"
      : `${sign}${pad2(Math.floor(absOffset / 60))}:${pad2(absOffset % 60)}`;
  return `${wc.year}-${pad2(wc.month)}-${pad2(wc.day)}T${pad2(wc.hour)}:${pad2(wc.minute)}:${pad2(wc.second)}${offsetStr}`;
}

export function addMinutesZoned(iso: string, deltaMinutes: number): string {
  const parsed = parseZonedTimestamp(iso);
  return formatZonedEpoch(
    parsed.epochMs + Math.round(deltaMinutes * 60_000),
    parsed.offsetMinutes,
  );
}

export function diffMinutesZoned(startIso: string, endIso: string): number {
  const start = parseZonedTimestamp(startIso);
  const end = parseZonedTimestamp(endIso);
  return Math.round((end.epochMs - start.epochMs) / 60_000);
}

export type HomeArrivalEvaluation = {
  met: boolean;
  estimatedHomeArrivalAt: string;
  deadlineAt: string;
  marginMinutes: number;
};

/**
 * Deterministically evaluates whether arriving at a hub + transfer & last-mile commute
 * satisfies a member's home arrival hard deadline in timezone-aware epoch arithmetic.
 */
export function evaluateHomeArrivalConstraint(params: {
  stationArriveAt: string;
  transferAndHomeMinutes: number;
  homeDeadlineAt: string;
}): HomeArrivalEvaluation {
  if (params.transferAndHomeMinutes < 0) {
    throw new Error("换乘及返家缓冲分钟数不能为负数");
  }
  const arrive = parseZonedTimestamp(params.stationArriveAt);
  const deadline = parseZonedTimestamp(params.homeDeadlineAt);
  const estimatedHomeMs =
    arrive.epochMs + Math.round(params.transferAndHomeMinutes * 60_000);
  const estimatedHomeArrivalAt = formatZonedEpoch(
    estimatedHomeMs,
    arrive.offsetMinutes,
  );
  const marginMinutes = Math.round((deadline.epochMs - estimatedHomeMs) / 60_000);

  return {
    met: estimatedHomeMs <= deadline.epochMs,
    estimatedHomeArrivalAt,
    deadlineAt: deadline.iso,
    marginMinutes,
  };
}
