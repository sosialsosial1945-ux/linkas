import * as Sentry from "@sentry/node";
import { scrubObjectPii, scrubStringSecrets } from "./pii";

let sentryInitialized = false;

export function sanitizeSentryEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request) {
    if (event.request.headers) {
      event.request.headers = scrubObjectPii(event.request.headers);
    }
    if (event.request.cookies) {
      event.request.cookies = { redacted: "[REDACTED]" };
    }
    if (event.request.data !== undefined) {
      event.request.data =
        typeof event.request.data === "string"
          ? scrubStringSecrets(event.request.data)
          : scrubObjectPii(event.request.data);
    }
    if (event.request.query_string !== undefined) {
      event.request.query_string =
        typeof event.request.query_string === "string"
          ? scrubStringSecrets(event.request.query_string)
          : scrubObjectPii(event.request.query_string);
    }
  }

  if (event.extra) {
    event.extra = scrubObjectPii(event.extra);
  }
  if (event.contexts) {
    event.contexts = scrubObjectPii(event.contexts);
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      message: crumb.message ? scrubStringSecrets(crumb.message) : crumb.message,
      data: crumb.data ? scrubObjectPii(crumb.data) : crumb.data,
    }));
  }
  if (event.exception?.values) {
    event.exception.values = event.exception.values.map((ex) => ({
      ...ex,
      value: ex.value ? scrubStringSecrets(ex.value) : ex.value,
    }));
  }
  if (event.message) {
    event.message = scrubStringSecrets(event.message);
  }

  return event;
}

export function initSentryServer(): void {
  if (sentryInitialized) return;
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;

  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development",
    tracesSampleRate: 0, // Traces dikirim lewat OTel -> Jaeger/Tempo, bukan duplikasi ke Sentry
    beforeSend(event) {
      return sanitizeSentryEvent(event);
    },
  });

  sentryInitialized = true;
}

export function captureAppError(
  error: unknown,
  context?: Record<string, unknown>
): void {
  if (!sentryInitialized) return;
  Sentry.captureException(error, {
    extra: context ? scrubObjectPii(context) : undefined,
  });
}
