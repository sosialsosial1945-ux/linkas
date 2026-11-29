use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

struct CacheEntry {
    value: String,
    expires_at: Instant,
    last_touched: Instant,
}

/// Bounded in-memory LRU cache (juga berfungsi sebagai fallback otomatis bila Redis mati).
/// DILARANG menyimpan status transaksi, status batal, atau saldo.
pub struct MemoryLruCache {
    max_entries: usize,
    entries: Mutex<HashMap<String, CacheEntry>>,
}

impl MemoryLruCache {
    pub fn new(max_entries: usize) -> Self {
        Self {
            max_entries: max_entries.max(1),
            entries: Mutex::new(HashMap::new()),
        }
    }

    pub fn get(&self, key: &str) -> Option<String> {
        self.get_at(key, Instant::now())
    }

    pub fn set(&self, key: String, value: String, ttl: Duration) {
        self.set_at(key, value, ttl, Instant::now());
    }

    pub fn get_at(&self, key: &str, now: Instant) -> Option<String> {
        let mut map = self.entries.lock().expect("cache lock poisoned");
        if let Some(entry) = map.get_mut(key) {
            if entry.expires_at <= now {
                map.remove(key);
                return None;
            }
            entry.last_touched = now;
            return Some(entry.value.clone());
        }
        None
    }

    pub fn set_at(&self, key: String, value: String, ttl: Duration, now: Instant) {
        let mut map = self.entries.lock().expect("cache lock poisoned");
        if map.len() >= self.max_entries
            && !map.contains_key(&key)
            && let Some(lru_key) = map
                .iter()
                .min_by_key(|(_, e)| e.last_touched)
                .map(|(k, _)| k.clone())
        {
            map.remove(&lru_key);
        }
        map.insert(
            key,
            CacheEntry {
                value,
                expires_at: now + ttl,
                last_touched: now,
            },
        );
    }

    pub fn invalidate_prefix(&self, prefix: &str) {
        let mut map = self.entries.lock().expect("cache lock poisoned");
        map.retain(|k, _| !k.starts_with(prefix));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evicts_lru_expires_ttl_and_invalidates_prefix() {
        let start = Instant::now();
        let cache = MemoryLruCache::new(2);

        cache.set_at(
            "catalog:a".into(),
            "1".into(),
            Duration::from_secs(60),
            start,
        );
        cache.set_at(
            "catalog:b".into(),
            "2".into(),
            Duration::from_secs(60),
            start + Duration::from_secs(1),
        );
        // Touch `a` so `b` becomes LRU
        assert_eq!(
            cache
                .get_at("catalog:a", start + Duration::from_secs(2))
                .as_deref(),
            Some("1")
        );
        cache.set_at(
            "dash:g1".into(),
            "3".into(),
            Duration::from_secs(60),
            start + Duration::from_secs(3),
        );
        assert!(
            cache
                .get_at("catalog:b", start + Duration::from_secs(4))
                .is_none()
        );
        assert_eq!(
            cache
                .get_at("catalog:a", start + Duration::from_secs(4))
                .as_deref(),
            Some("1")
        );

        cache.invalidate_prefix("catalog:");
        assert!(
            cache
                .get_at("catalog:a", start + Duration::from_secs(5))
                .is_none()
        );
        assert!(
            cache
                .get_at("dash:g1", start + Duration::from_secs(70))
                .is_none()
        );
    }
}
