import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-proto";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-proto";
import {
  PeriodicExportingMetricReader,
  createDenyListAttributesProcessor,
} from "@opentelemetry/sdk-metrics";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import { ensureMetricsRegistered } from "./metrics";

let sdkInstance: NodeSDK | null = null;

/**
 * Atribut yang dibuang di level OpenTelemetry Metric View untuk SEMUA metrik
 * (termasuk auto-instrumentasi HTTP & pg), sehingga IP private/server/client,
 * username OS/DB, ID admin/user, dan secret tidak pernah terkirim ke Grafana.
 */
export const METRIC_ATTRIBUTE_DENY_LIST = [
  "server.address",
  "server.port",
  "client.address",
  "client.port",
  "network.peer.address",
  "network.peer.port",
  "network.local.address",
  "network.local.port",
  "net.peer.ip",
  "net.peer.name",
  "net.host.ip",
  "net.host.name",
  "host.ip",
  "host.name",
  "ip",
  "ip_address",
  "process.owner",
  "process.command_args",
  "db.user",
  "db.statement",
  "admin.id",
  "admin_id",
  "owner.id",
  "owner_id",
  "user.id",
  "user_id",
  "user.code",
  "user_code",
  "user.pin",
  "pin",
  "password",
  "secret",
  "token",
];

function parseOtlpHeaders(raw?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!raw) return headers;
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && val) headers[key] = val;
  }
  return headers;
}

export function initOtelServer(): void {
  if (sdkInstance) return;
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return;

  const base = endpoint.replace(/\/$/, "");
  const headers = parseOtlpHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS);

  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? "linkkas-web",
    [ATTR_SERVICE_VERSION]: "0.1.0",
    "deployment.environment":
      process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? "development",
  });

  sdkInstance = new NodeSDK({
    // Nonaktifkan auto-detector agar process.owner (username OS/admin),
    // process.command_args, host.name, dan host.id tidak ikut dikirim ke Grafana.
    autoDetectResources: false,
    resourceDetectors: [],
    resource,
    traceExporter: new OTLPTraceExporter({
      url: `${base}/v1/traces`,
      headers,
    }),
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          url: `${base}/v1/metrics`,
          headers,
        }),
        exportIntervalMillis: 15_000,
        exportTimeoutMillis: 10_000,
      }),
    ],
    views: [
      {
        instrumentName: "*",
        attributesProcessors: [
          createDenyListAttributesProcessor(METRIC_ATTRIBUTE_DENY_LIST),
        ],
      },
    ],
    logRecordProcessors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${base}/v1/logs`,
          headers,
        }),
      }),
    ],
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => req.url?.startsWith("/_next") ?? false,
      }),
      new PgInstrumentation({
        enhancedDatabaseReporting: false, // Jangan catat parameter mentah query agar aman PII
      }),
    ],
  });

  sdkInstance.start();
  ensureMetricsRegistered();
}
