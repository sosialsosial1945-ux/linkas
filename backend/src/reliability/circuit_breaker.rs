use std::collections::VecDeque;
use std::future::Future;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CircuitState {
    Closed,
    HalfOpen,
    Open,
}

#[derive(Debug, thiserror::Error)]
pub enum CircuitError<E> {
    #[error("circuit breaker is open for service {0}")]
    Open(String),
    #[error(transparent)]
    Inner(E),
}

struct BreakerInner {
    state: CircuitState,
    failures: VecDeque<Instant>,
    opened_at: Option<Instant>,
}

/// Circuit Breaker untuk Gemini API & Cloudflare R2 (TIDAK boleh dipasang di PostgreSQL).
pub struct CircuitBreaker {
    service: String,
    failure_threshold: usize,
    window: Duration,
    open_duration: Duration,
    inner: Mutex<BreakerInner>,
}

impl CircuitBreaker {
    pub fn new(
        service: impl Into<String>,
        failure_threshold: usize,
        window: Duration,
        open_duration: Duration,
    ) -> Self {
        Self {
            service: service.into(),
            failure_threshold: failure_threshold.max(1),
            window,
            open_duration,
            inner: Mutex::new(BreakerInner {
                state: CircuitState::Closed,
                failures: VecDeque::new(),
                opened_at: None,
            }),
        }
    }

    pub fn state_at(&self, now: Instant) -> CircuitState {
        let mut guard = self.inner.lock().expect("breaker lock poisoned");
        if guard.state == CircuitState::Open
            && let Some(opened) = guard.opened_at
            && now.saturating_duration_since(opened) >= self.open_duration
        {
            guard.state = CircuitState::HalfOpen;
        }
        guard.state
    }

    pub async fn execute<T, E, F, Fut>(&self, op: F) -> Result<T, CircuitError<E>>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<T, E>>,
    {
        self.execute_at(Instant::now(), op).await
    }

    pub async fn execute_at<T, E, F, Fut>(&self, now: Instant, op: F) -> Result<T, CircuitError<E>>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = Result<T, E>>,
    {
        if self.state_at(now) == CircuitState::Open {
            return Err(CircuitError::Open(self.service.clone()));
        }

        match op().await {
            Ok(val) => {
                let mut guard = self.inner.lock().expect("breaker lock poisoned");
                guard.failures.clear();
                guard.opened_at = None;
                guard.state = CircuitState::Closed;
                Ok(val)
            }
            Err(err) => {
                let mut guard = self.inner.lock().expect("breaker lock poisoned");
                if guard.state == CircuitState::HalfOpen {
                    guard.state = CircuitState::Open;
                    guard.opened_at = Some(now);
                    guard.failures.clear();
                    guard.failures.push_back(now);
                } else {
                    while let Some(&front) = guard.failures.front() {
                        if now.saturating_duration_since(front) > self.window {
                            guard.failures.pop_front();
                        } else {
                            break;
                        }
                    }
                    guard.failures.push_back(now);
                    if guard.failures.len() >= self.failure_threshold {
                        guard.state = CircuitState::Open;
                        guard.opened_at = Some(now);
                    }
                }
                Err(CircuitError::Inner(err))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn full_closed_open_half_open_closed_lifecycle() {
        let start = Instant::now();
        let cb = CircuitBreaker::new(
            "gemini",
            3,
            Duration::from_secs(60),
            Duration::from_secs(60),
        );
        assert_eq!(cb.state_at(start), CircuitState::Closed);

        for i in 0..3 {
            let t = start + Duration::from_secs(i * 5);
            let res: Result<(), CircuitError<&str>> =
                cb.execute_at(t, || async { Err("timeout") }).await;
            assert!(matches!(res, Err(CircuitError::Inner("timeout"))));
        }

        let t_open = start + Duration::from_secs(15);
        assert_eq!(cb.state_at(t_open), CircuitState::Open);
        let blocked: Result<(), CircuitError<&str>> =
            cb.execute_at(t_open, || async { Ok(()) }).await;
        assert!(matches!(blocked, Err(CircuitError::Open(_))));

        // After 60s -> HALF_OPEN -> probe succeeds -> CLOSED
        let t_half = start + Duration::from_secs(75);
        assert_eq!(cb.state_at(t_half), CircuitState::HalfOpen);
        let recovered: Result<&str, CircuitError<&str>> =
            cb.execute_at(t_half, || async { Ok("ok") }).await;
        assert_eq!(recovered.unwrap(), "ok");
        assert_eq!(cb.state_at(t_half), CircuitState::Closed);
    }
}
