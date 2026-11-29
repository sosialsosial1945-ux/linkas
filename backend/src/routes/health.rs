use axum::Json;
use axum::extract::State;
use axum::http::header::CACHE_CONTROL;
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use serde::Serialize;

use crate::state::AppState;

/// Respon health publik dibuat minimal (tanpa membocorkan stack runtime,
/// status database, nama service, atau timezone ke publik).
#[derive(Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub timestamp: String,
}

pub async fn health_handler(State(state): State<AppState>) -> Response {
    let db_status = match &state.db {
        Some(pool) => match sqlx::query_scalar::<_, i32>("SELECT 1")
            .fetch_one(pool)
            .await
        {
            Ok(_) => "connected",
            Err(_) => "degraded",
        },
        None => "not_configured",
    };

    tracing::debug!(
        domain = "notification",
        db = db_status,
        "Health check served"
    );

    let mut res = (
        StatusCode::OK,
        Json(HealthResponse {
            status: "ok",
            timestamp: Utc::now().to_rfc3339(),
        }),
    )
        .into_response();
    res.headers_mut().insert(
        CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );
    res
}
