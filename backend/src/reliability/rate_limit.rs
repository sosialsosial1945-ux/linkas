use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy)]
pub struct RateLimitPolicy {
    pub route: &'static str,
    pub limit: usize,
    pub window: Duration,
}

pub const LOGIN_POLICY: RateLimitPolicy = RateLimitPolicy {
    route: "auth.login",
    limit: 10,
    window: Duration::from_secs(15 * 60),
};

pub const WRITE_POLICY: RateLimitPolicy = RateLimitPolicy {
    route: "tx.write",
    limit: 60,
    window: Duration::from_secs(60),
};

pub const AI_EXPORT_POLICY: RateLimitPolicy = RateLimitPolicy {
    route: "owner.ai_export",
    limit: 10,
    window: Duration::from_secs(60),
};

/// Kelola akun pegawai (buat/ubah PIN/nonaktifkan) — jarang, jadi batas ketat.
pub const ACCOUNT_ADMIN_POLICY: RateLimitPolicy = RateLimitPolicy {
    route: "owner.account_admin",
    limit: 20,
    window: Duration::from_secs(60),
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RateLimitDecision {
    pub allowed: bool,
    pub remaining: usize,
    pub retry_after_secs: u64,
}

const DEFAULT_MAX_BUCKETS: usize = 5_000;

/// Sliding-window rate limiter in-memory terbatasi (mencegah OOM DoS dari IP flood acak).
pub struct SlidingWindowRateLimiter {
    buckets: Mutex<HashMap<String, VecDeque<Instant>>>,
    max_entries: usize,
}

impl Default for SlidingWindowRateLimiter {
    fn default() -> Self {
        Self::with_max_entries(DEFAULT_MAX_BUCKETS)
    }
}

impl SlidingWindowRateLimiter {
    pub fn with_max_entries(max_entries: usize) -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
            max_entries: max_entries.max(1),
        }
    }

    pub fn bucket_count(&self) -> usize {
        self.buckets.lock().expect("ratelimit lock poisoned").len()
    }

    pub fn check(&self, policy: RateLimitPolicy, identifier: &str) -> RateLimitDecision {
        self.check_at(policy, identifier, Instant::now())
    }

    /// Cek kuota lalu ubah jadi `AppError::RateLimited` (HTTP 429 + Retry-After).
    pub fn enforce(
        &self,
        policy: RateLimitPolicy,
        identifier: &str,
    ) -> Result<(), crate::error::AppError> {
        let rl = self.check(policy, identifier);
        if rl.allowed {
            Ok(())
        } else {
            Err(crate::error::AppError::RateLimited {
                retry_after_secs: rl.retry_after_secs,
            })
        }
    }

    pub fn check_at(
        &self,
        policy: RateLimitPolicy,
        identifier: &str,
        now: Instant,
    ) -> RateLimitDecision {
        let key = format!("{}:{identifier}", policy.route);
        let mut map = self.buckets.lock().expect("ratelimit lock poisoned");

        if !map.contains_key(&key) && map.len() >= self.max_entries {
            // Bersihkan bucket yang sudah kedaluwarsa dulu
            map.retain(|_, q| {
                q.back()
                    .is_some_and(|&last| now.saturating_duration_since(last) < policy.window)
            });
            // Jika masih penuh, buang bucket dengan aktivitas paling tua
            if map.len() >= self.max_entries
                && let Some(oldest_key) = map
                    .iter()
                    .min_by_key(|(_, q)| q.back().copied())
                    .map(|(k, _)| k.clone())
            {
                map.remove(&oldest_key);
            }
        }

        let queue = map.entry(key).or_default();

        while let Some(&front) = queue.front() {
            if now.saturating_duration_since(front) >= policy.window {
                queue.pop_front();
            } else {
                break;
            }
        }

        if queue.len() >= policy.limit {
            let oldest = *queue.front().unwrap_or(&now);
            let elapsed = now.saturating_duration_since(oldest);
            let remaining_wait = policy.window.saturating_sub(elapsed);
            let retry_after_secs = remaining_wait.as_secs().max(1);
            return RateLimitDecision {
                allowed: false,
                remaining: 0,
                retry_after_secs,
            };
        }

        queue.push_back(now);
        RateLimitDecision {
            allowed: true,
            remaining: policy.limit.saturating_sub(queue.len()),
            retry_after_secs: 0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_rate_limit_blocks_11th_request_in_15_minutes() {
        let limiter = SlidingWindowRateLimiter::default();
        let start = Instant::now();

        for i in 0..10 {
            let d = limiter.check_at(LOGIN_POLICY, "10.0.0.1", start + Duration::from_secs(i));
            assert!(d.allowed);
            assert_eq!(d.remaining, 9 - i as usize);
        }

        let blocked = limiter.check_at(LOGIN_POLICY, "10.0.0.1", start + Duration::from_secs(15));
        assert!(!blocked.allowed);
        assert!(blocked.retry_after_secs > 0);

        let after_window = limiter.check_at(
            LOGIN_POLICY,
            "10.0.0.1",
            start + Duration::from_secs(15 * 60 + 20),
        );
        assert!(after_window.allowed);
    }

    #[test]
    fn bounds_bucket_count_under_random_ip_flood() {
        let limiter = SlidingWindowRateLimiter::with_max_entries(5);
        let start = Instant::now();
        for i in 0..50 {
            let d = limiter.check_at(
                LOGIN_POLICY,
                &format!("10.0.0.{i}"),
                start + Duration::from_secs(i),
            );
            assert!(d.allowed);
        }
        assert!(limiter.bucket_count() <= 5);
    }

    #[test]
    fn account_admin_enforce_returns_rate_limited_after_20_requests() {
        let limiter = SlidingWindowRateLimiter::default();
        for _ in 0..20 {
            assert!(limiter.enforce(ACCOUNT_ADMIN_POLICY, "owner-1").is_ok());
        }
        match limiter.enforce(ACCOUNT_ADMIN_POLICY, "owner-1") {
            Err(crate::error::AppError::RateLimited { retry_after_secs }) => {
                assert!(retry_after_secs > 0)
            }
            _ => panic!("permintaan ke-21 harus kena 429"),
        }
        // Kuota per kebijakan terpisah: write uang tidak ikut terblokir
        assert!(limiter.enforce(WRITE_POLICY, "owner-1").is_ok());
    }
}
