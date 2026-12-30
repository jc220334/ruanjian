import pino, { type Logger } from "pino";

const REDACT_PATHS = [
  "password",
  "passwordHash",
  "token",
  "accessToken",
  "refreshToken",
  "secret",
  "apiKey",
  "authorization",
  "cookie",
  "code",
  "recoveryCode",
  "pin",
  "*.password",
  "*.passwordHash",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.secret",
  "*.apiKey",
  "*.authorization",
  "*.cookie",
  "*.code",
  "*.recoveryCode",
  "*.pin",
  "headers.authorization",
  "headers.cookie",
  "req.headers.authorization",
  "req.headers.cookie",
];

const globalLogger = globalThis as typeof globalThis & {
  __weekendAppLogger?: Logger;
};

export function createLoggerInstance(overrides?: pino.LoggerOptions): Logger {
  return pino({
    level:
      process.env.LOG_LEVEL?.trim() ||
      (process.env.NODE_ENV === "test" ? "silent" : "info"),
    base: {
      service: "weekend-trip-assistant",
      env: process.env.NODE_ENV ?? "development",
    },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...overrides,
  });
}

export const logger: Logger =
  globalLogger.__weekendAppLogger ?? createLoggerInstance();

if (process.env.NODE_ENV !== "production") {
  globalLogger.__weekendAppLogger = logger;
}

export function createRequestLogger(context: {
  requestId?: string;
  tripId?: string;
  userId?: string;
  memberId?: string;
  route?: string;
}): Logger {
  return logger.child(context);
}

export { REDACT_PATHS };
