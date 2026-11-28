/**
 * Retry dengan exponential backoff + jitter (docs/09 bagian 4).
 * DILARANG retry error 4xx, validasi, atau konflik status.
 */
export class NonRetryableError extends Error {
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "NonRetryableError";
    this.statusCode = statusCode;
  }
}

export interface RetryOptions {
  /** Maksimal percobaan total (default: 3 untuk DB, 2 untuk R2/Gemini) */
  maxAttempts?: number;
  baseDelayMs?: number;
  maxJitterMs?: number;
  shouldRetry?: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const TRANSIENT_PG_CODES = new Set([
  "08000",
  "08003",
  "08006",
  "40001",
  "40P01",
  "57P01",
  "57P02",
  "57P03",
]);

const TRANSIENT_NET_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
]);

export function isTransientError(error: unknown): boolean {
  if (error instanceof NonRetryableError) return false;

  if (error && typeof error === "object") {
    const e = error as {
      status?: number;
      statusCode?: number;
      code?: string;
      name?: string;
    };

    const status = e.status ?? e.statusCode;
    if (typeof status === "number") {
      // Jangan pernah retry 4xx (kecuali 408 timeout atau 429 rate-limit upstream)
      if (status >= 400 && status < 500) {
        return status === 408 || status === 429;
      }
      return status >= 500;
    }

    if (e.name === "AbortError" || e.name === "TimeoutError") return true;
    if (e.code && (TRANSIENT_PG_CODES.has(e.code) || TRANSIENT_NET_CODES.has(e.code))) {
      return true;
    }
  }

  return false;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = options.baseDelayMs ?? 200;
  const maxJitterMs = options.maxJitterMs ?? 100;
  const shouldRetry = options.shouldRetry ?? isTransientError;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !shouldRetry(err)) {
        throw err;
      }
      const backoff = baseDelayMs * 2 ** (attempt - 1);
      const jitter = Math.floor(random() * (maxJitterMs + 1));
      await sleep(backoff + jitter);
    }
  }

  throw lastError;
}
