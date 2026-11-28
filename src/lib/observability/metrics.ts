import { metrics } from "@opentelemetry/api";

/**
 * Metrik kustom LinkKas sesuai docs/09 bagian 5.
 * Satu jalur OTLP -> collector -> Prometheus (tidak ada endpoint /api/metrics).
 * DILARANG memakai label ber-kardinalitas tinggi (user_id, transaction_id, nominal).
 */
const meter = metrics.getMeter("linkkas-web", "0.1.0");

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

// State registry untuk ObservableGauge circuit breaker & backup timestamp
const circuitBreakerStates = new Map<string, number>();
let lastBackupSuccessEpochSec = 0;

const cbStateGauge = meter.createObservableGauge("linkkas_circuit_breaker_state", {
  description: "State circuit breaker per layanan eksternal (0=closed, 1=half_open, 2=open)",
});
cbStateGauge.addCallback((result) => {
  for (const [service, stateVal] of circuitBreakerStates.entries()) {
    result.observe(stateVal, { service });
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

export const appMetrics = {
  recordTransaction(labels: {
    outlet_code: string;
    category: string;
    channel: string;
    payment_method: string;
    status: string;
  }) {
    transactionsCounter.add(1, labels);
  },

  recordVoidAction(labels: {
    outlet_code: string;
    action: "requested" | "approved" | "rejected";
  }) {
    voidRequestsCounter.add(1, labels);
    if (labels.action === "requested") pendingVoidUpDown.add(1);
    else pendingVoidUpDown.add(-1);
  },

  recordAiInsight(source: "ai_enhanced" | "deterministic_fallback" | "cache") {
    aiInsightsCounter.add(1, { source });
  },

  setCircuitBreakerState(service: string, state: "CLOSED" | "HALF_OPEN" | "OPEN") {
    const numeric = state === "CLOSED" ? 0 : state === "HALF_OPEN" ? 1 : 2;
    circuitBreakerStates.set(service, numeric);
  },

  recordCacheOp(namespace: string, result: "hit" | "miss" | "bypass") {
    cacheOpsCounter.add(1, { namespace, result });
  },

  recordRateLimitBlocked(route: string) {
    rateLimitBlockedCounter.add(1, { route });
  },

  setLastBackupSuccessTimestamp(epochSeconds: number) {
    lastBackupSuccessEpochSec = Math.trunc(epochSeconds);
  },
};
