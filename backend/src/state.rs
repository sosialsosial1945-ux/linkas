use std::sync::Arc;
use std::time::Duration;

use sqlx::PgPool;

use crate::error::AppError;
use crate::reliability::cache::MemoryLruCache;
use crate::reliability::circuit_breaker::CircuitBreaker;
use crate::reliability::rate_limit::SlidingWindowRateLimiter;

#[derive(Clone)]
pub struct AppState {
    pub db: Option<PgPool>,
    pub cache: Arc<MemoryLruCache>,
    pub rate_limiter: Arc<SlidingWindowRateLimiter>,
    pub gemini_breaker: Arc<CircuitBreaker>,
    pub r2_breaker: Arc<CircuitBreaker>,
    pub cookie_secure: bool,
    pub trust_proxy: bool,
    pub demo_login_enabled: bool,
}

impl AppState {
    pub fn new(db: Option<PgPool>, cookie_secure: bool) -> Self {
        Self {
            db,
            cache: Arc::new(MemoryLruCache::new(500)),
            rate_limiter: Arc::new(SlidingWindowRateLimiter::default()),
            gemini_breaker: Arc::new(CircuitBreaker::new(
                "gemini",
                3,
                Duration::from_secs(60),
                Duration::from_secs(60),
            )),
            r2_breaker: Arc::new(CircuitBreaker::new(
                "r2",
                3,
                Duration::from_secs(60),
                Duration::from_secs(60),
            )),
            cookie_secure,
            trust_proxy: false,
            demo_login_enabled: false,
        }
    }

    pub fn with_trust_proxy(mut self, trust_proxy: bool) -> Self {
        self.trust_proxy = trust_proxy;
        self
    }

    pub fn with_demo_login(mut self, enabled: bool) -> Self {
        self.demo_login_enabled = enabled;
        self
    }

    pub fn require_db(&self) -> Result<&PgPool, AppError> {
        self.db
            .as_ref()
            .ok_or_else(|| AppError::Internal("Database pool is not connected".to_string()))
    }
}
