//! Job pagi "Progres & Strategi": dibuat 1x per hari sebelum jam buka (A8).
//! Membuka halaman tidak memanggil AI bila cache hari itu sudah ada.

use chrono::{Duration as ChronoDuration, NaiveTime, Utc};
use chrono_tz::Asia::Jakarta;

use crate::domain::time::business_date_wib;
use crate::routes::{insight_kasir, insight_owner};
use crate::state::AppState;

/// Jam pembuatan harian (WIB).
const RUN_AT: (u32, u32) = (5, 45);

pub async fn run_daily(state: AppState) {
    loop {
        let now_wib = Utc::now().with_timezone(&Jakarta);
        let run_time = NaiveTime::from_hms_opt(RUN_AT.0, RUN_AT.1, 0).unwrap_or(NaiveTime::MIN);
        let mut next = now_wib.date_naive().and_time(run_time);
        if now_wib.naive_local() >= next {
            next += ChronoDuration::days(1);
        }
        let wait = (next - now_wib.naive_local())
            .to_std()
            .unwrap_or(std::time::Duration::from_secs(60));
        tokio::time::sleep(wait).await;

        let today = business_date_wib(Utc::now());
        tracing::info!(domain = "insight", %today, "job pagi Progres & Strategi dimulai");
        insight_owner::refresh_all(&state, today).await;
        insight_kasir::refresh_all(&state, today).await;
        tracing::info!(domain = "insight", %today, "job pagi Progres & Strategi selesai");
    }
}
