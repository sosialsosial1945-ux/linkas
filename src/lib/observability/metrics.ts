import {
  metrics,
  type Counter,
  type MeterProvider,
  type ObservableGauge,
  type UpDownCounter,
} from "@opentelemetry/api";
import { sanitizeMetricAttributes } from "./pii";

/**
 * Metrik kustom LinkKas sesuai docs/09 bagian 5.
 * Satu jalur OTLP -> collector / Grafana Cloud (tidak ada endpoint /api/metrics).
 * DILARANG memakai label ber-kardinalitas tinggi atau sensitif (password, PIN,
 * admin_id, owner_id, user_id, user_code, transaction_id, nominal).
 *
 * Instrumen di-bind secara lazy mengikuti global MeterProvider aktif agar
 * import sebelum `initOtelServer()` tidak pernah membuat metrik menjadi no-op.
 */
interface MetricInstruments {
  provider: MeterProvider;
  transactionsCounter: Counter;
  voidRequestsCounter: Counter;
  pendingVoidUpDown: UpDownCounter;
  aiInsightsCounter: Counter;
  cacheOpsCounter: Counter;
  rateLimitBlockedCounter: Counter;
  cbStateGauge: ObservableGauge;
  backupGauge: ObservableGauge;
}

// State registry untuk ObservableGauge circuit breaker & backup timestamp
const circuitBreakerStates = new Map<string, number>();
let lastBackupSuccessEpochSec = 0;
let cachedInstruments: MetricInstruments | null = null;

function getInstruments(): MetricInstruments {
  const provider = metrics.getMeterProvider();
  if (cachedInstruments && cachedInstruments.provider === provider) {
    return cachedInstruments;
  }

  const meter = provider.getMeter("linkkas-web", "0.1.0");

  const transactionsCounter = meter.createCounter("linkkas_transactions_total", {
    description: "Total transaksi LinkKas per gerai, kategori, channel, metode bayar, dan status",
  });

  const voidRequestsCounter = meter.createCounter("linkkas_void_requests_total", {
    description: "Total aksi pembatalan (requested, approved, rejected) per gerai",
  });

  const pendingVoidUpDown = meter.createUpDownCounter("linkkas_pending_void_open", {
    description: "Jumlah pengajuan pembatalan yang masih menunggu persetujuan Owner",
  });

  const aiInsightsCounter = meter.createCounter("linkkas_ai_insights_requests_total", {
    description: "Total permintaan AI Business Insights menurut sumbernya",
  });

  const cacheOpsCounter = meter.createCounter("linkkas_cache_operations_total", {
    description: "Total operasi cache (hit, miss, bypass) per namespace",
  });

  const rateLimitBlockedCounter = meter.createCounter("linkkas_rate_limit_blocked_total", {
    description: "Total request yang ditolak rate limiter per route",
  });

  const cbStateGauge = meter.createObservableGauge("linkkas_circuit_breaker_state", {
    description: "State circuit breaker per layanan eksternal (0=closed, 1=half_open, 2=open)",
  });
  cbStateGauge.addCallback((result) => {
    for (const [service, stateVal] of circuitBreakerStates.entries()) {
      result.observe(stateVal, sanitizeMetricAttributes({ service }));
    }
  });

  const backupGauge = meter.createObservableGauge(
    "linkkas_backup_last_success_timestamp_seconds",
    {
      description: "Timestamp epoch detik terakhir backup pg_dump terenkripsi sukses",
    }
  );
  backupGauge.addCallback((result) => {
    if (lastBackupSuccessEpochSec > 0) {
      result.observe(lastBackupSuccessEpochSec);
    }
  });

  cachedInstruments = {
    provider,
    transactionsCounter,
    voidRequestsCounter,
    pendingVoidUpDown,
    aiInsightsCounter,
    cacheOpsCounter,
    rateLimitBlockedCounter,
    cbStateGauge,
    backupGauge,
  };

  return cachedInstruments;
}

/**
 * Pastikan instrumen observable gauge langsung terdaftar setelah MeterProvider
 * aktif (dipanggil dari initOtelServer).
 */
export function ensureMetricsRegistered(): void {
  getInstruments();
}

export const appMetrics = {
  recordTransaction(labels: {
    outlet_code: string;
    category: string;
    channel: string;
    payment_method: string;
    status: string;
  }) {
    getInstruments().transactionsCounter.add(
      1,
      sanitizeMetricAttributes({
        outlet_code: labels.outlet_code,
        category: labels.category,
        channel: labels.channel,
        payment_method: labels.payment_method,
        status: labels.status,
      })
    );
  },

  recordVoidAction(labels: {
    outlet_code: string;
    action: "requested" | "approved" | "rejected";
  }) {
    const inst = getInstruments();
    inst.voidRequestsCounter.add(
      1,
      sanitizeMetricAttributes({
        outlet_code: labels.outlet_code,
        action: labels.action,
      })
    );
    if (labels.action === "requested") inst.pendingVoidUpDown.add(1);
    else inst.pendingVoidUpDown.add(-1);
  },

  recordAiInsight(source: "ai_enhanced" | "deterministic_fallback" | "cache") {
    getInstruments().aiInsightsCounter.add(
      1,
      sanitizeMetricAttributes({ source })
    );
  },

  setCircuitBreakerState(service: string, state: "CLOSED" | "HALF_OPEN" | "OPEN") {
    const numeric = state === "CLOSED" ? 0 : state === "HALF_OPEN" ? 1 : 2;
    circuitBreakerStates.set(service, numeric);
    getInstruments();
  },

  recordCacheOp(namespace: string, result: "hit" | "miss" | "bypass") {
    getInstruments().cacheOpsCounter.add(
      1,
      sanitizeMetricAttributes({ namespace, result })
    );
  },

  recordRateLimitBlocked(route: string) {
    getInstruments().rateLimitBlockedCounter.add(
      1,
      sanitizeMetricAttributes({ route })
    );
  },

  setLastBackupSuccessTimestamp(epochSeconds: number) {
    lastBackupSuccessEpochSec = Math.trunc(epochSeconds);
    getInstruments();
  },
};
