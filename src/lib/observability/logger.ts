import pino from "pino";
import { context as otelContext, logs, SeverityNumber, trace } from "@opentelemetry/api";
import { scrubObjectPii, scrubStringSecrets } from "./pii";

export interface LogContext {
  outlet_id?: string;
  user_id?: string;
  domain?: "order" | "payment" | "inventory" | "notification";
  [key: string]: unknown;
}

const SERVICE_NAME = process.env.OTEL_SERVICE_NAME ?? "linkkas-web";
const DEPLOYMENT_ENV =
  process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development";

const baseLogger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: {
    service: SERVICE_NAME,
    env: DEPLOYMENT_ENV,
  },
  redact: {
    paths: [
      "pin",
      "otp",
      "otpCode",
      "otp_code",
      "password",
      "passwordHash",
      "passphrase",
      "secret",
      "token",
      "authorization",
      "cookie",
      "nik",
      "wa",
      "no_wa",
      "whatsapp",
      "no_hp",
      "phone",
      "phoneNumber",
      "qrisPayload",
      "qris_payload",
      "qrisRaw",
      "qris_raw",
      "emvPayload",
      "emv_payload",
      "accountNumber",
      "cardNumber",
      "apiKey",
      "*.pin",
      "*.otp",
      "*.otpCode",
      "*.otp_code",
      "*.password",
      "*.passphrase",
      "*.secret",
      "*.token",
      "*.authorization",
      "*.cookie",
      "*.wa",
      "*.no_wa",
      "*.whatsapp",
      "*.no_hp",
      "*.phone",
      "*.phoneNumber",
      "*.qrisPayload",
      "*.qris_payload",
      "*.qrisRaw",
      "*.qris_raw",
      "*.emvPayload",
      "*.emv_payload",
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

function toOtelLogAttributes(
  payload: Record<string, unknown>
): Record<string, string | number | boolean> {
  const attrs: Record<string, string | number | boolean> = {
    service: SERVICE_NAME,
    env: DEPLOYMENT_ENV,
  };

  const activeSpan = trace.getActiveSpan();
  if (activeSpan) {
    const spanCtx = activeSpan.spanContext();
    attrs.trace_id = spanCtx.traceId;
    attrs.span_id = spanCtx.spanId;
  }

  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined || value === null) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      attrs[key] = value;
    } else {
      attrs[key] = scrubStringSecrets(JSON.stringify(value));
    }
  }

  return attrs;
}

function emitOtelLog(
  severityNumber: SeverityNumber,
  severityText: "DEBUG" | "INFO" | "WARN" | "ERROR",
  message: string,
  payload: Record<string, unknown>
): void {
  try {
    const otelLogger = logs
      .getLoggerProvider()
      .getLogger("linkkas-logger", "0.1.0");
    otelLogger.emit({
      severityNumber,
      severityText,
      body: message,
      attributes: toOtelLogAttributes(payload),
      context: otelContext.active(),
    });
  } catch {
    // Jangan pernah gagalkan request bisnis karena export log gagal
  }
}

export const logger = {
  debug(message: string, context?: LogContext) {
    const payload = buildLogPayload(context);
    const safeMessage = scrubStringSecrets(message);
    baseLogger.debug(payload, safeMessage);
    emitOtelLog(SeverityNumber.DEBUG, "DEBUG", safeMessage, payload);
  },
  info(message: string, context?: LogContext) {
    const payload = buildLogPayload(context);
    const safeMessage = scrubStringSecrets(message);
    baseLogger.info(payload, safeMessage);
    emitOtelLog(SeverityNumber.INFO, "INFO", safeMessage, payload);
  },
  warn(message: string, context?: LogContext) {
    const payload = buildLogPayload(context);
    const safeMessage = scrubStringSecrets(message);
    baseLogger.warn(payload, safeMessage);
    emitOtelLog(SeverityNumber.WARN, "WARN", safeMessage, payload);
  },
  error(message: string, context?: LogContext) {
    const payload = buildLogPayload(context);
    const safeMessage = scrubStringSecrets(message);
    baseLogger.error(payload, safeMessage);
    emitOtelLog(SeverityNumber.ERROR, "ERROR", safeMessage, payload);
  },
};
