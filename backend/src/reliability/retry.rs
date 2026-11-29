use std::future::Future;
use std::time::Duration;

#[derive(Debug, Clone, Copy)]
pub struct RetryConfig {
    pub max_attempts: usize,
    pub base_delay_ms: u64,
    pub max_jitter_ms: u64,
}

impl Default for RetryConfig {
    fn default() -> Self {
        Self {
            max_attempts: 3,
            base_delay_ms: 200,
            max_jitter_ms: 100,
        }
    }
}

/// Retry async dengan exponential backoff (docs/09 bagian 4).
/// Pemanggil wajib menyediakan `is_retryable` agar error 4xx/validasi/konflik tidak pernah di-retry.
pub async fn with_retry<T, E, F, Fut, P>(
    cfg: RetryConfig,
    is_retryable: P,
    mut op: F,
) -> Result<T, E>
where
    F: FnMut(usize) -> Fut,
    Fut: Future<Output = Result<T, E>>,
    P: Fn(&E) -> bool,
{
    let attempts = cfg.max_attempts.max(1);
    let mut attempt = 1;

    loop {
        match op(attempt).await {
            Ok(v) => return Ok(v),
            Err(e) if attempt < attempts && is_retryable(&e) => {
                let shift = (attempt - 1).min(8) as u32;
                let backoff = cfg.base_delay_ms.saturating_mul(1u64 << shift);
                let jitter = if cfg.max_jitter_ms > 0 {
                    (attempt as u64 * 37) % (cfg.max_jitter_ms + 1)
                } else {
                    0
                };
                tokio::time::sleep(Duration::from_millis(backoff + jitter)).await;
                attempt += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[derive(Debug, PartialEq)]
    enum MockErr {
        Transient,
        Validation400,
    }

    #[tokio::test]
    async fn retries_transient_errors_and_never_retries_4xx() {
        let count = AtomicUsize::new(0);
        let cfg = RetryConfig {
            max_attempts: 3,
            base_delay_ms: 1,
            max_jitter_ms: 1,
        };

        let ok = with_retry(
            cfg,
            |e| matches!(e, MockErr::Transient),
            |_| async {
                let c = count.fetch_add(1, Ordering::SeqCst) + 1;
                if c < 3 {
                    Err(MockErr::Transient)
                } else {
                    Ok("recovered")
                }
            },
        )
        .await;
        assert_eq!(ok, Ok("recovered"));
        assert_eq!(count.load(Ordering::SeqCst), 3);

        let count_4xx = AtomicUsize::new(0);
        let err = with_retry(
            cfg,
            |e| matches!(e, MockErr::Transient),
            |_| async {
                count_4xx.fetch_add(1, Ordering::SeqCst);
                Err::<(), _>(MockErr::Validation400)
            },
        )
        .await;
        assert_eq!(err, Err(MockErr::Validation400));
        assert_eq!(count_4xx.load(Ordering::SeqCst), 1);
    }
}
