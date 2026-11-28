import { randomBytes } from "node:crypto";
import { appMetrics } from "@/lib/observability/metrics";
import { getRedisClient } from "./redis";

export interface RateLimitPolicy {
  route: string;
  limit: number;
  windowMs: number;
}

export const RATE_LIMIT_POLICIES = {
  login: { route: "auth.login", limit: 10, windowMs: 15 * 60_000 },
  write: { route: "tx.write", limit: 60, windowMs: 60_000 },
  aiExport: { route: "owner.ai_export", limit: 10, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Atomic Lua script untuk sliding-window ZSET di Redis agar tidak ada race condition
 * (TOCTOU) saat banyak request paralel masuk bersamaan.
 * Returns: [allowed (1|0), remaining, retryAfterSeconds]
 */
const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local windowStart = nowMs - windowMs

redis.call('ZREMRANGEBYSCORE', key, 0, windowStart)
local currentCount = redis.call('ZCARD', key)

if currentCount >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldestScore = tonumber(oldest[2] or nowMs)
  local retryAfterMs = (oldestScore + windowMs) - nowMs
  local retryAfterSec = math.max(1, math.ceil(retryAfterMs / 1000))
  return {0, 0, retryAfterSec}
end

redis.call('ZADD', key, nowMs, member)
redis.call('PEXPIRE', key, windowMs)
local remaining = math.max(0, limit - currentCount - 1)
return {1, remaining, 0}
`;

const DEFAULT_MAX_MEMORY_ENTRIES = 5_000;

/**
 * Ekstraksi IP klien yang aman dari header spoofing:
 * Hanya percaya `X-Forwarded-For` / `X-Real-IP` bila `TRUST_PROXY=true`
 * (reverse proxy seperti Caddy yang menimpa/menambahkan hop terakhir).
 */
export function extractClientIp(
  headers: Pick<Headers, "get">,
  fallbackIp = "unknown",
  trustProxy = process.env.TRUST_PROXY === "true"
): string {
  if (!trustProxy) return fallbackIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    // Ambil hop paling kanan (yang ditambahkan oleh trusted proxy kita, bukan klien)
    const trustedHop = hops[hops.length - 1];
    if (trustedHop) return trustedHop;
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return fallbackIp;
}

/**
 * Sliding-window rate limiter dengan Redis ZSET atomik (Lua) + fallback memori
 * berbatas ukuran (anti-OOM DoS) sesuai docs/09 bagian 4.
 */
export class RateLimiter {
  private readonly windows = new Map<string, number[]>();
  private readonly now: () => number;
  private readonly useRedis: boolean;
  private readonly maxMemoryEntries: number;

  constructor(options?: {
    now?: () => number;
    useRedis?: boolean;
    maxMemoryEntries?: number;
  }) {
    this.now = options?.now ?? Date.now;
    this.useRedis = options?.useRedis ?? true;
    this.maxMemoryEntries = Math.max(
      1,
      options?.maxMemoryEntries ?? DEFAULT_MAX_MEMORY_ENTRIES
    );
  }

  get memoryEntryCount(): number {
    return this.windows.size;
  }

  async check(policy: RateLimitPolicy, identifier: string): Promise<RateLimitResult> {
    const key = `linkkas:rl:${policy.route}:${identifier}`;
    const redis = this.useRedis ? getRedisClient() : null;

    if (redis) {
      try {
        return await this.checkRedis(redis, key, policy);
      } catch {
        // fallback ke memori
      }
    }

    return this.checkMemory(key, policy);
  }

  private async checkRedis(
    redis: NonNullable<ReturnType<typeof getRedisClient>>,
    key: string,
    policy: RateLimitPolicy
  ): Promise<RateLimitResult> {
    const nowMs = this.now();
    const member = `${nowMs}-${randomBytes(6).toString("hex")}`;

    const rawResult = (await redis.eval(
      SLIDING_WINDOW_LUA,
      1,
      key,
      String(nowMs),
      String(policy.windowMs),
      String(policy.limit),
      member
    )) as [number, number, number];

    const allowed = Number(rawResult?.[0] ?? 0) === 1;
    const remaining = Number(rawResult?.[1] ?? 0);
    const retryAfterSeconds = Number(rawResult?.[2] ?? 1);

    if (!allowed) {
      appMetrics.recordRateLimitBlocked(policy.route);
    }

    return { allowed, remaining, retryAfterSeconds };
  }

  private pruneMemory(nowMs: number, windowMs: number): void {
    // Hapus entry yang seluruh timestamp-nya sudah kedaluwarsa terlebih dahulu
    for (const [k, list] of this.windows.entries()) {
      const latest = list[list.length - 1] ?? 0;
      if (nowMs - latest >= windowMs) {
        this.windows.delete(k);
      }
    }
    // Jika masih penuh, evict key paling lama (LRU order pada Map)
    while (this.windows.size >= this.maxMemoryEntries) {
      const oldestKey = this.windows.keys().next().value;
      if (oldestKey === undefined) break;
      this.windows.delete(oldestKey);
    }
  }

  private checkMemory(key: string, policy: RateLimitPolicy): RateLimitResult {
    const nowMs = this.now();
    const windowStart = nowMs - policy.windowMs;
    const existing = this.windows.get(key);
    const timestamps = (existing ?? []).filter((ts) => ts > windowStart);

    // Refresh LRU order atau bersihkan bila kapasitas hampir penuh
    if (existing !== undefined) {
      this.windows.delete(key);
    } else if (this.windows.size >= this.maxMemoryEntries) {
      this.pruneMemory(nowMs, policy.windowMs);
    }

    if (timestamps.length >= policy.limit) {
      const oldest = timestamps[0] ?? nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + policy.windowMs - nowMs) / 1000)
      );
      this.windows.set(key, timestamps);
      appMetrics.recordRateLimitBlocked(policy.route);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    timestamps.push(nowMs);
    this.windows.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, policy.limit - timestamps.length),
      retryAfterSeconds: 0,
    };
  }
}

export const rateLimiter = new RateLimiter();
