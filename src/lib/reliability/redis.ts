import Redis from "ioredis";
import { logger } from "@/lib/observability/logger";
import { scrubStringSecrets } from "@/lib/observability/pii";

let redisClient: Redis | null = null;
let redisReady = false;

/**
 * Koneksi Redis tunggal dengan fail-fast agar downtime Redis
 * tidak pernah memblokir kasir; modul Cache & RateLimit langsung fallback ke memori.
 */
export function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;

  if (!redisClient) {
    redisClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 5) return null;
        return Math.min(times * 500, 3000);
      },
    });

    redisClient.on("ready", () => {
      redisReady = true;
    });

    redisClient.on("error", (err) => {
      redisReady = false;
      logger.warn("Redis unavailable, using in-memory fallback", {
        reason: scrubStringSecrets(err.message),
      });
    });

    redisClient.on("close", () => {
      redisReady = false;
    });

    void redisClient.connect().catch(() => {
      redisReady = false;
    });
  }

  return redisReady ? redisClient : null;
}

export function isRedisAvailable(): boolean {
  return redisReady && redisClient !== null;
}
