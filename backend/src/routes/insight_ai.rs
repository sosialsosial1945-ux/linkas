//! Transport AI untuk "Progres & Strategi" (dipakai terpisah oleh Owner & Kasir).
//!
//! - Gemini dipanggil dengan timeout 5 detik + circuit breaker (BR-14).
//! - Keluaran divalidasi `insight_guard::validate`; bila ditolak, regenerate
//!   maksimal 1x dengan alasan penolakan, lalu menyerah (pemanggil memakai fakta mentah).
//! - Setiap percobaan dicatat ke `insight_call_logs` (A9).

use std::env;
use std::time::{Duration, Instant};

use chrono::NaiveDate;
use uuid::Uuid;

use crate::domain::insight_guard::{self, Fact, GuardConfig, InsightBody};
use crate::state::AppState;

const GEMINI_TIMEOUT_SECS: u64 = 5;

/// Tanggal bisnis "hari ini" (WIB). Build debug boleh menimpanya lewat `INSIGHT_TODAY`
/// (YYYY-MM-DD) untuk menguji skenario gerai baru / hari sepi tanpa data palsu.
pub fn insight_today() -> NaiveDate {
    #[cfg(debug_assertions)]
    if let Ok(v) = env::var("INSIGHT_TODAY")
        && let Ok(d) = NaiveDate::parse_from_str(v.trim(), "%Y-%m-%d")
    {
        return d;
    }
    crate::domain::time::business_date_wib(chrono::Utc::now())
}

pub struct CallContext<'a> {
    /// `OWNER` | `KASIR`
    pub role: &'static str,
    pub outlet_id: Uuid,
    pub period: &'a str,
    pub business_date: NaiveDate,
}

struct AiReply {
    text: String,
    prompt_tokens: Option<i32>,
    output_tokens: Option<i32>,
}

async fn call_gemini(state: &AppState, prompt: &str) -> Result<AiReply, String> {
    // Build debug saja: respons AI tiruan untuk menguji validasi ujung ke ujung.
    #[cfg(debug_assertions)]
    if let Ok(fake) = env::var("INSIGHT_FAKE_AI_JSON")
        && !fake.trim().is_empty()
    {
        return Ok(AiReply {
            text: fake,
            prompt_tokens: None,
            output_tokens: None,
        });
    }

    let api_key = env::var("GEMINI_API_KEY").unwrap_or_default();
    if api_key.trim().is_empty() {
        return Err("SKIPPED:GEMINI_API_KEY kosong".to_string());
    }
    let model = env::var("GEMINI_MODEL").unwrap_or_else(|_| "gemini-2.5-flash".to_string());
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    );
    let body = serde_json::json!({
        "contents": [{ "parts": [{ "text": prompt }] }],
        "generationConfig": { "temperature": 0.2, "responseMimeType": "application/json" }
    });

    state
        .gemini_breaker
        .execute(|| async {
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(GEMINI_TIMEOUT_SECS))
                .build()
                .map_err(|e| e.to_string())?;
            let resp = client
                .post(&url)
                .json(&body)
                .send()
                .await
                .map_err(|e| e.to_string())?;
            if !resp.status().is_success() {
                return Err(format!("Gemini HTTP {}", resp.status()));
            }
            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            let text = json["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .ok_or_else(|| "Respons Gemini kosong".to_string())?
                .to_string();
            Ok(AiReply {
                text,
                prompt_tokens: json["usageMetadata"]["promptTokenCount"]
                    .as_i64()
                    .map(|v| v as i32),
                output_tokens: json["usageMetadata"]["candidatesTokenCount"]
                    .as_i64()
                    .map(|v| v as i32),
            })
        })
        .await
        .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub async fn log_call(
    state: &AppState,
    ctx: &CallContext<'_>,
    attempt: i32,
    prompt_tokens: Option<i32>,
    output_tokens: Option<i32>,
    duration_ms: i32,
    outcome: &str,
    reason: Option<&str>,
) {
    tracing::info!(
        domain = "insight",
        role = ctx.role,
        outlet_id = %ctx.outlet_id,
        period = ctx.period,
        attempt,
        prompt_tokens = ?prompt_tokens,
        output_tokens = ?output_tokens,
        duration_ms,
        outcome,
        reason = reason.unwrap_or(""),
        "insight AI call"
    );
    let Ok(pool) = state.require_db() else { return };
    let _ = sqlx::query(
        "INSERT INTO insight_call_logs
            (role, outlet_id, period, business_date, attempt, prompt_tokens, output_tokens, duration_ms, outcome, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(ctx.role)
    .bind(ctx.outlet_id)
    .bind(ctx.period)
    .bind(ctx.business_date)
    .bind(attempt)
    .bind(prompt_tokens)
    .bind(output_tokens)
    .bind(duration_ms)
    .bind(outcome)
    .bind(reason)
    .execute(pool)
    .await;
}

/// Minta narasi AI lalu validasi. `None` = pakai fakta mentah (tanpa narasi AI).
pub async fn narrate(
    state: &AppState,
    ctx: &CallContext<'_>,
    prompt: &str,
    facts: &[Fact],
    cfg: &GuardConfig<'_>,
) -> Option<InsightBody> {
    let mut current_prompt = prompt.to_string();
    for attempt in 1..=2 {
        let started = Instant::now();
        let reply = call_gemini(state, &current_prompt).await;
        let elapsed = started.elapsed().as_millis().min(i32::MAX as u128) as i32;
        let reply = match reply {
            Ok(r) => r,
            Err(err) => {
                let (outcome, reason) = match err.strip_prefix("SKIPPED:") {
                    Some(r) => ("SKIPPED", r.to_string()),
                    None => ("ERROR", err),
                };
                log_call(
                    state,
                    ctx,
                    attempt,
                    None,
                    None,
                    elapsed,
                    outcome,
                    Some(&reason),
                )
                .await;
                return None;
            }
        };
        let parsed = serde_json::from_str::<InsightBody>(&reply.text)
            .map_err(|e| format!("JSON tidak valid: {e}"));
        let verdict = parsed.and_then(|body| insight_guard::validate(&body, facts, cfg));
        match verdict {
            Ok(body) => {
                log_call(
                    state,
                    ctx,
                    attempt,
                    reply.prompt_tokens,
                    reply.output_tokens,
                    elapsed,
                    "PASSED",
                    None,
                )
                .await;
                return Some(body);
            }
            Err(reason) => {
                log_call(
                    state,
                    ctx,
                    attempt,
                    reply.prompt_tokens,
                    reply.output_tokens,
                    elapsed,
                    "REJECTED",
                    Some(&reason),
                )
                .await;
                current_prompt = format!(
                    "{prompt}\n\nJawaban sebelumnya DITOLAK karena: {reason}. Perbaiki: hanya pakai angka dari fakta yang dirujuk, \
                     setiap poin wajib punya factIds, dan strategi hanya dari kandidat yang diberikan."
                );
            }
        }
    }
    None
}
