import { describe, expect, it, vi } from "vitest";
import {
  CacheService,
  CircuitBreaker,
  CircuitOpenError,
  InMemoryLruStore,
  NonRetryableError,
  RATE_LIMIT_POLICIES,
  RateLimiter,
  withRetry,
} from "@/lib/reliability";

describe("Reliability: Retry (T-020)", () => {
  it("retries transient errors with exponential backoff and succeeds", async () => {
    let attempts = 0;
    const delays: number[] = [];

    const result = await withRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          const err = new Error("connection reset") as Error & { code?: string };
          err.code = "ECONNRESET";
          throw err;
        }
        return "ok";
      },
      {
        maxAttempts: 3,
        baseDelayMs: 200,
        maxJitterMs: 100,
        random: () => 0.5,
        sleep: async (ms) => {
          delays.push(ms);
        },
      }
    );

    expect(result).toBe("ok");
    expect(attempts).toBe(3);
    expect(delays).toEqual([250, 450]);
  });

  it("NEVER retries 4xx validation or conflict errors", async () => {
    let attempts = 0;
    const err409 = Object.assign(new Error("State conflict"), { status: 409 });

    await expect(
      withRetry(
        async () => {
          attempts += 1;
          throw err409;
        },
        { maxAttempts: 3, sleep: async () => {} }
      )
    ).rejects.toThrow("State conflict");

    expect(attempts).toBe(1);

    let nonRetryAttempts = 0;
    await expect(
      withRetry(
        async () => {
          nonRetryAttempts += 1;
          throw new NonRetryableError("Invalid input", 400);
        },
        { maxAttempts: 3, sleep: async () => {} }
      )
    ).rejects.toThrow("Invalid input");

    expect(nonRetryAttempts).toBe(1);
  });
});

describe("Reliability: Circuit Breaker (T-020)", () => {
  it("transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED and runs fallback when OPEN", async () => {
    let currentTime = 1_000_000;
    const breaker = new CircuitBreaker({
      service: "gemini",
      failureThreshold: 3,
      windowMs: 60_000,
      openDurationMs: 60_000,
      now: () => currentTime,
    });

    expect(breaker.getState()).toBe("CLOSED");

    // 3 failures within 60s -> OPEN
    for (let i = 0; i < 3; i++) {
      await expect(
        breaker.execute(async () => {
          throw new Error("gemini timeout");
        })
      ).rejects.toThrow("gemini timeout");
      currentTime += 5_000;
    }

    expect(breaker.getState()).toBe("OPEN");

    // While OPEN, operation is skipped and fallback executes immediately
    const opSpy = vi.fn(async () => "live-ai");
    const fbResult = await breaker.execute(opSpy, () => "deterministic-fallback");
    expect(fbResult).toBe("deterministic-fallback");
    expect(opSpy).not.toHaveBeenCalled();

    // Without fallback, throws CircuitOpenError
    await expect(breaker.execute(opSpy)).rejects.toBeInstanceOf(CircuitOpenError);

    // Advance 60s -> HALF_OPEN
    currentTime += 60_000;
    expect(breaker.getState()).toBe("HALF_OPEN");

    // Probe succeeds -> CLOSED
    const recovered = await breaker.execute(async () => "ai-recovered");
    expect(recovered).toBe("ai-recovered");
    expect(breaker.getState()).toBe("CLOSED");
  });

  it("re-opens immediately if HALF_OPEN probe fails", async () => {
    let currentTime = 2_000_000;
    const breaker = new CircuitBreaker({
      service: "r2",
      failureThreshold: 3,
      windowMs: 60_000,
      openDurationMs: 60_000,
      now: () => currentTime,
    });

    for (let i = 0; i < 3; i++) {
      await breaker
        .execute(async () => {
          throw new Error("r2 down");
        })
        .catch(() => {});
    }
    expect(breaker.getState()).toBe("OPEN");

    currentTime += 60_000;
    expect(breaker.getState()).toBe("HALF_OPEN");

    await breaker
      .execute(async () => {
        throw new Error("still down");
      })
      .catch(() => {});
    expect(breaker.getState()).toBe("OPEN");
  });
});

describe("Reliability: Cache with In-Memory LRU Fallback (T-020)", () => {
  it("serves cache hits and invalidates prefixes when Redis is offline", async () => {
    let currentTime = 5_000_000;
    const cache = new CacheService({
      fallback: new InMemoryLruStore(3, () => currentTime),
      redisAdapterFactory: () => null, // Simulates Redis offline
    });

    const loader = vi.fn(async () => ({ tariff: 10000 }));

    const first = await cache.getOrSet("catalog", "tarik-tunai", loader, 300);
    const second = await cache.getOrSet("catalog", "tarik-tunai", loader, 300);
    expect(first).toEqual({ tariff: 10000 });
    expect(second).toEqual({ tariff: 10000 });
    expect(loader).toHaveBeenCalledTimes(1);

    // TTL expiration
    currentTime += 301_000;
    const expired = await cache.get("catalog", "tarik-tunai");
    expect(expired).toBeNull();

    // Prefix invalidation
    await cache.set("dashboard_summary", "G1:2026-11-28", { profit: 100000 }, 60);
    await cache.set("dashboard_summary", "ALL:2026-11-28", { profit: 600000 }, 60);
    await cache.invalidate("dashboard_summary");
    expect(await cache.get("dashboard_summary", "G1:2026-11-28")).toBeNull();
    expect(await cache.get("dashboard_summary", "ALL:2026-11-28")).toBeNull();
  });
});

describe("Reliability: Sliding-Window Rate Limiter (T-020)", () => {
  it("allows 10 login attempts per 15 minutes and blocks the 11th request", async () => {
    let currentTime = 10_000_000;
    const limiter = new RateLimiter({
      now: () => currentTime,
      useRedis: false,
    });

    for (let i = 1; i <= 10; i++) {
      const res = await limiter.check(RATE_LIMIT_POLICIES.login, "192.168.1.10");
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(10 - i);
      currentTime += 1_000;
    }

    // 11th attempt must be blocked
    const blocked = await limiter.check(RATE_LIMIT_POLICIES.login, "192.168.1.10");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Different IP is unaffected
    const otherIp = await limiter.check(RATE_LIMIT_POLICIES.login, "192.168.1.99");
    expect(otherIp.allowed).toBe(true);

    // After 15 minutes pass, original IP is allowed again
    currentTime += 15 * 60_000;
    const afterWindow = await limiter.check(RATE_LIMIT_POLICIES.login, "192.168.1.10");
    expect(afterWindow.allowed).toBe(true);
  });
});
