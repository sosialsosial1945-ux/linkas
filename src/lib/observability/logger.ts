import pino from "pino";
import { trace } from "@opentelemetry/api";
import { scrubObjectPii, scrubStringSecrets } from "./pii";

export interface LogContext {
  outlet_id?: string;
  user_id?: string;
  domain?: "order" | "payment" | "inventory" | "notification";
  [key: string]: unknown;
}

const baseLogger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: {
    service: process.env.OTEL_SERVICE_NAME ?? "linkkas-web",
    env: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development",
  },
  redact: {
    paths: [
      "pin",
      "password",
      "passwordHash",
      "passphrase",
      "secret",
      "token",
      "authorization",
      "cookie",
      "nik",
      "accountNumber",
      "cardNumber",
      "apiKey",
      "*.pin",
      "*.password",
      "*.passphrase",
      "*.secret",
      "*.token",
      "*.authorization",
      "*.cookie",
      "*.accountNumber",
      "*.cardNumber",
      "*.nik",
      "*.apiKey",
    ],
    censor: "[REDACTED]",
  },
  mixin() {
    const activeSpan = trace.getActiveSpan();
    if (!activeSpan) return {};
    const ctx = activeSpan.spanContext();
    return {
      trace_id: ctx.traceId,
      span_id: ctx.spanId,
    };
  },
});

export function buildLogPayload(context?: LogContext): Record<string, unknown> {
  if (!context) return {};
  return scrubObjectPii(context);
}

export const logger = {
  debug(message: string, context?: LogContext) {
    baseLogger.debug(buildLogPayload(context), scrubStringSecrets(message));
  },
  info(message: string, context?: LogContext) {
    baseLogger.info(buildLogPayload(context), scrubStringSecrets(message));
  },
  warn(message: string, context?: LogContext) {
    baseLogger.warn(buildLogPayload(context), scrubStringSecrets(message));
  },
  error(message: string, context?: LogContext) {
    baseLogger.error(buildLogPayload(context), scrubStringSecrets(message));
  },
};
