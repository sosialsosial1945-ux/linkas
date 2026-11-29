import { logs, metrics } from "@opentelemetry/api";
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { InMemoryMetricExporter, MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { describe, expect, it } from "vitest";
import {
  appMetrics,
  buildLogPayload,
  ensureMetricsRegistered,
  isForbiddenPiiKey,
  logger,
  sanitizeAttributes,
  sanitizeMetricAttributes,
  scrubObjectPii,
  scrubStringSecrets,
  withDomainSpan,
} from "@/lib/observability";

describe("Observability & PII Protection (T-019)", () => {
  it("detects and strips forbidden PII span attributes (UU PDP)", () => {
    expect(isForbiddenPiiKey("user.pin")).toBe(true);
    expect(isForbiddenPiiKey("customer.card_number")).toBe(true);
    expect(isForbiddenPiiKey("http.request.header.authorization")).toBe(true);
    expect(isForbiddenPiiKey("outlet.id")).toBe(false);

    const safe = sanitizeAttributes({
      "outlet.id": "G1",
      "product.code": "TARIK_TUNAI",
      "user.pin": "123456",
      "customer.account_number": "123456789012345",
      "http.request.header.cookie": "sid=abc",
      emptyVal: undefined,
    });

    expect(safe).toEqual({
      "outlet.id": "G1",
      "product.code": "TARIK_TUNAI",
    });
  });

  it("redacts nested PII keys before structured logging", () => {
    const payload = buildLogPayload({
      outlet_id: "G1",
      domain: "order",
      pin: "654321",
      nested: {
        password: "secret-password",
        cardNumber: "4111-1111-1111-1111",
        safeField: "ok",
      },
    });

    expect(payload).toEqual({
      outlet_id: "G1",
      domain: "order",
      pin: "[REDACTED]",
      nested: {
        password: "[REDACTED]",
        cardNumber: "[REDACTED]",
        safeField: "ok",
      },
    });
  });

  it("scrubs arrays safely without mutating primitives", () => {
    expect(scrubObjectPii([{ secret: "abc", ok: 1 }])).toEqual([
      { secret: "[REDACTED]", ok: 1 },
    ]);
  });

  it("executes domain span helper and returns result or rethrows error", async () => {
    const val = await withDomainSpan(
      {
        domain: "order",
        name: "tx.create",
        attributes: { "outlet.id": "G1", "user.pin": "999999" },
      },
      async () => 42
    );
    expect(val).toBe(42);

    await expect(
      withDomainSpan({ domain: "payment", name: "void.decide" }, async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
  });

  it("re-binds appMetrics instruments when a real MeterProvider is registered after import", async () => {
    const exporter = new InMemoryMetricExporter(1);
    const reader = new PeriodicExportingMetricReader({
      exporter,
      exportIntervalMillis: 60_000,
    });
    const provider = new MeterProvider({ readers: [reader] });

    metrics.disable();
    metrics.setGlobalMeterProvider(provider);
    try {
      ensureMetricsRegistered();
      appMetrics.setCircuitBreakerState("gemini", "CLOSED");
      appMetrics.recordCacheOp("catalog", "hit");
      await provider.forceFlush();

      const exportedNames = exporter
        .getMetrics()
        .flatMap((rm) => rm.scopeMetrics)
        .flatMap((sm) => sm.metrics)
        .map((m) => m.descriptor.name);

      expect(exportedNames).toContain("linkkas_cache_operations_total");
      expect(exportedNames).toContain("linkkas_circuit_breaker_state");
    } finally {
      await provider.shutdown();
      metrics.disable();
    }
  });

  it("strips passwords, PINs, admin/owner/user IDs, process.owner, and private/client IPs from metric labels", () => {
    const clean = sanitizeMetricAttributes({
      outlet_code: "G1",
      route: "auth.login",
      password: "super-secret-password",
      pin: "123456",
      admin_id: "OWN-01",
      "admin.id": "OWN-01",
      owner_id: "uuid-owner-1",
      user_id: "uuid-user-1",
      user_code: "OWN-01",
      "process.owner": "root",
      "db.user": "linkkas_app",
      "server.address": "10.0.0.12",
      "client.address": "192.168.1.50",
      "network.peer.address": "172.18.0.3",
      "net.host.ip": "127.0.0.1",
      ip_address: "10.10.10.5",
    });

    expect(clean).toEqual({
      outlet_code: "G1",
      route: "auth.login",
    });
  });

  it("masks WA/phone numbers, OTP, and QRIS EMV payloads while preserving user_id, outlet_id, and payment_method", () => {
    const qrisEmv =
      "00020101021126610014COM.GO-JEK.WWW01189360091431234567890210G123456789520454995802ID5910LINKKAS6304ABCD";
    const payload = buildLogPayload({
      outlet_id: "G1",
      user_id: "PEG-G1-01",
      domain: "payment",
      payment_method: "QRIS",
      no_wa: "081234567890",
      otp_code: "482910",
      qris_payload: qrisEmv,
      note: `Hubungi +62 812-9876-5432 atau 085712345678 untuk QR ${qrisEmv} otp=991122`,
    });

    expect(payload.outlet_id).toBe("G1");
    expect(payload.user_id).toBe("PEG-G1-01");
    expect(payload.payment_method).toBe("QRIS");
    expect(payload.no_wa).toBe("[REDACTED]");
    expect(payload.otp_code).toBe("[REDACTED]");
    expect(payload.qris_payload).toBe("[REDACTED]");
    expect(String(payload.note)).not.toContain("812-9876-5432");
    expect(String(payload.note)).not.toContain("085712345678");
    expect(String(payload.note)).not.toContain("000201");
    expect(String(payload.note)).not.toContain("991122");

    const scrubbedMsg = scrubStringSecrets(
      `WA 081311223344 gagal kirim OTP otp=654321 QR ${qrisEmv}`
    );
    expect(scrubbedMsg).not.toContain("081311223344");
    expect(scrubbedMsg).not.toContain("654321");
    expect(scrubbedMsg).not.toContain("000201");
  });

  it("emits sanitized structured logs to the registered OpenTelemetry LoggerProvider (OTLP -> Loki)", async () => {
    const exporter = new InMemoryLogRecordExporter();
    const provider = new LoggerProvider({
      processors: [new SimpleLogRecordProcessor({ exporter })],
    });

    logs.disable();
    logs.setGlobalLoggerProvider(provider);
    try {
      logger.info("Kirim notifikasi ke 081234567890", {
        outlet_id: "G1",
        user_id: "PEG-G1-01",
        domain: "notification",
        pin: "123456",
        no_wa: "+6281234567890",
      });
      await provider.forceFlush();

      const records = exporter.getFinishedLogRecords();
      expect(records.length).toBeGreaterThanOrEqual(1);
      const last = records[records.length - 1];
      expect(last).toBeDefined();
      if (!last) return;
      expect(String(last.body)).not.toContain("081234567890");
      expect(last.attributes.outlet_id).toBe("G1");
      expect(last.attributes.user_id).toBe("PEG-G1-01");
      expect(last.attributes.domain).toBe("notification");
      expect(last.attributes.pin).toBe("[REDACTED]");
      expect(last.attributes.no_wa).toBe("[REDACTED]");
    } finally {
      await provider.shutdown();
      logs.disable();
    }
  });
});
