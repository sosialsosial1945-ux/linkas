import { appMetrics } from "@/lib/observability/metrics";

export type CircuitState = "CLOSED" | "HALF_OPEN" | "OPEN";

export class CircuitOpenError extends Error {
  readonly service: string;

  constructor(service: string) {
    super(`Circuit breaker is OPEN for service: ${service}`);
    this.name = "CircuitOpenError";
    this.service = service;
  }
}

export interface CircuitBreakerOptions {
  service: string;
  /** Jumlah gagal dalam jendela waktu sebelum membuka circuit (default: 3) */
  failureThreshold?: number;
  /** Jendela hitung kegagalan dalam ms (default: 60_000) */
  windowMs?: number;
  /** Lama circuit OPEN sebelum mencoba HALF_OPEN (default: 60_000) */
  openDurationMs?: number;
  now?: () => number;
}

/**
 * Circuit Breaker untuk layanan eksternal (Gemini API & Cloudflare R2).
 * DILARANG dipasang di PostgreSQL (docs/09 bagian 4).
 */
export class CircuitBreaker {
  private readonly service: string;
  private readonly failureThreshold: number;
  private readonly windowMs: number;
  private readonly openDurationMs: number;
  private readonly now: () => number;

  private state: CircuitState = "CLOSED";
  private failureTimestamps: number[] = [];
  private openedAt = 0;

  constructor(options: CircuitBreakerOptions) {
    this.service = options.service;
    this.failureThreshold = options.failureThreshold ?? 3;
    this.windowMs = options.windowMs ?? 60_000;
    this.openDurationMs = options.openDurationMs ?? 60_000;
    this.now = options.now ?? Date.now;
    appMetrics.setCircuitBreakerState(this.service, "CLOSED");
  }

  getState(): CircuitState {
    if (this.state === "OPEN" && this.now() - this.openedAt >= this.openDurationMs) {
      this.transition("HALF_OPEN");
    }
    return this.state;
  }

  private transition(next: CircuitState) {
    this.state = next;
    appMetrics.setCircuitBreakerState(this.service, next);
  }

  private recordFailure() {
    const t = this.now();
    if (this.state === "HALF_OPEN") {
      this.openedAt = t;
      this.failureTimestamps = [t];
      this.transition("OPEN");
      return;
    }
    this.failureTimestamps = this.failureTimestamps.filter(
      (ts) => t - ts <= this.windowMs
    );
    this.failureTimestamps.push(t);
    if (this.failureTimestamps.length >= this.failureThreshold) {
      this.openedAt = t;
      this.transition("OPEN");
    }
  }

  private recordSuccess() {
    this.failureTimestamps = [];
    this.openedAt = 0;
    if (this.state !== "CLOSED") {
      this.transition("CLOSED");
    }
  }

  async execute<T>(
    operation: () => Promise<T>,
    fallback?: (error: unknown) => Promise<T> | T
  ): Promise<T> {
    const current = this.getState();
    if (current === "OPEN") {
      const openErr = new CircuitOpenError(this.service);
      if (fallback) return fallback(openErr);
      throw openErr;
    }

    try {
      const result = await operation();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure();
      if (fallback) return fallback(err);
      throw err;
    }
  }
}

export const geminiCircuitBreaker = new CircuitBreaker({ service: "gemini" });
export const r2CircuitBreaker = new CircuitBreaker({ service: "r2" });
