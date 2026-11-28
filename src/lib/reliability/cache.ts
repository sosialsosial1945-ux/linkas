import { appMetrics } from "@/lib/observability/metrics";
import { getRedisClient } from "./redis";

export type CacheNamespace = "catalog" | "ai_insights" | "dashboard_summary";

export const CACHE_TTL_SECONDS: Record<CacheNamespace, number> = {
  catalog: 300,
  ai_insights: 1800,
  dashboard_summary: 60,
};

export interface CacheStoreAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  deleteByPrefix(prefix: string): Promise<void>;
}

interface LruEntry {
  value: string;
  expiresAt: number;
}

/**
 * Bounded in-memory LRU fallback ketika Redis mati atau tidak dikonfigurasi.
 */
export class InMemoryLruStore implements CacheStoreAdapter {
  private readonly store = new Map<string, LruEntry>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(maxEntries = 500, now: () => number = Date.now) {
    this.maxEntries = maxEntries;
    this.now = now;
  }

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (this.store.has(key)) this.store.delete(key);
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: this.now() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }
}

export class CacheService {
  private readonly fallback: InMemoryLruStore;
  private readonly redisAdapterFactory: () => CacheStoreAdapter | null;

  constructor(options?: {
    fallback?: InMemoryLruStore;
    redisAdapterFactory?: () => CacheStoreAdapter | null;
  }) {
    this.fallback = options?.fallback ?? new InMemoryLruStore(500);
    this.redisAdapterFactory =
      options?.redisAdapterFactory ?? defaultRedisAdapterFactory;
  }

  private fullKey(namespace: CacheNamespace, key: string): string {
    return `linkkas:${namespace}:${key}`;
  }

  async get<T>(namespace: CacheNamespace, key: string): Promise<T | null> {
    const k = this.fullKey(namespace, key);
    const redis = this.redisAdapterFactory();

    let raw: string | null = null;
    if (redis) {
      try {
        raw = await redis.get(k);
      } catch {
        raw = await this.fallback.get(k);
      }
    } else {
      raw = await this.fallback.get(k);
    }

    if (raw === null) {
      appMetrics.recordCacheOp(namespace, "miss");
      return null;
    }

    appMetrics.recordCacheOp(namespace, "hit");
    return JSON.parse(raw) as T;
  }

  async set<T>(
    namespace: CacheNamespace,
    key: string,
    value: T,
    ttlSeconds = CACHE_TTL_SECONDS[namespace]
  ): Promise<void> {
    const k = this.fullKey(namespace, key);
    const raw = JSON.stringify(value);
    const redis = this.redisAdapterFactory();

    if (redis) {
      try {
        await redis.set(k, raw, ttlSeconds);
      } catch {
        // fallback below
      }
    }
    await this.fallback.set(k, raw, ttlSeconds);
  }

  async getOrSet<T>(
    namespace: CacheNamespace,
    key: string,
    loader: () => Promise<T>,
    ttlSeconds = CACHE_TTL_SECONDS[namespace]
  ): Promise<T> {
    const cached = await this.get<T>(namespace, key);
    if (cached !== null) return cached;
    const loaded = await loader();
    await this.set(namespace, key, loaded, ttlSeconds);
    return loaded;
  }

  async invalidate(namespace: CacheNamespace, keyPrefix = ""): Promise<void> {
    const prefix = this.fullKey(namespace, keyPrefix);
    const redis = this.redisAdapterFactory();
    if (redis) {
      try {
        await redis.deleteByPrefix(prefix);
      } catch {
        // ignore redis invalidation error
      }
    }
    await this.fallback.deleteByPrefix(prefix);
  }
}

function defaultRedisAdapterFactory(): CacheStoreAdapter | null {
  const client = getRedisClient();
  if (!client) return null;
  return {
    get: (key) => client.get(key),
    set: async (key, value, ttl) => {
      await client.set(key, value, "EX", ttl);
    },
    del: async (key) => {
      await client.del(key);
    },
    deleteByPrefix: async (prefix) => {
      let cursor = "0";
      do {
        const [nextCursor, keys] = await client.scan(
          cursor,
          "MATCH",
          `${prefix}*`,
          "COUNT",
          100
        );
        cursor = nextCursor;
        if (keys.length > 0) await client.del(...keys);
      } while (cursor !== "0");
    },
  };
}

export const cacheService = new CacheService();
