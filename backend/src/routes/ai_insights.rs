use std::env;
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::OwnerUser;
use crate::domain::money::format_rupiah;
use crate::domain::time::business_date_wib;
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::AI_EXPORT_POLICY;
use crate::state::AppState;

const CACHE_TTL_MINUTES: i64 = 30;
const GEMINI_TIMEOUT_SECS: u64 = 5;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiInsightsQuery {
    pub outlet_id: Option<Uuid>,
    pub refresh: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrowdStatusItem {
    pub outlet_id: Uuid,
    pub outlet_name: String,
    pub today_tx: i64,
    pub avg_same_day_tx: i64,
    pub delta_pct: i64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayBreakdownItem {
    pub day_name: String,
    pub avg_tx: i64,
    pub avg_gross_profit: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayOfWeekPattern {
    pub busiest_day: String,
    pub quietest_day: String,
    pub peak_hour_wib: i32,
    pub breakdown: Vec<DayBreakdownItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopProfitProductItem {
    pub product_name: String,
    pub outlet_name: String,
    pub profit_share_pct: i64,
    pub gross_profit: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnomalyItem {
    pub severity: String,
    pub outlet_name: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiInsightsResponse {
    pub generated_at: DateTime<Utc>,
    pub source: String,
    pub has_weekly_pattern: bool,
    pub crowd_status_today: Vec<CrowdStatusItem>,
    pub day_of_week_pattern: Option<DayOfWeekPattern>,
    pub top_profit_products: Vec<TopProfitProductItem>,
    pub anomalies: Vec<AnomalyItem>,
    pub summary_bullets: Vec<String>,
}

#[derive(sqlx::FromRow)]
struct CacheRow {
    metrics_json: serde_json::Value,
    narrative_json: Option<serde_json::Value>,
    generated_at: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct CrowdSqlRow {
    outlet_id: Uuid,
    outlet_name: String,
    today_tx: i64,
    avg_same_day_tx: i64,
}

#[derive(sqlx::FromRow)]
struct DowSqlRow {
    isodow: i32,
    avg_tx: i64,
    avg_gross_profit: i64,
}

#[derive(sqlx::FromRow)]
struct TopProdSqlRow {
    product_name: String,
    outlet_name: String,
    gross_profit: i64,
}

#[derive(sqlx::FromRow)]
struct VoidAnomalySqlRow {
    outlet_name: String,
    total_tx: i64,
    voided_tx: i64,
    pending_tx: i64,
}

#[derive(sqlx::FromRow)]
struct RecAnomalySqlRow {
    outlet_name: String,
    outstanding: i64,
}

fn indonesian_day_name(isodow: i32) -> &'static str {
    match isodow {
        1 => "Senin",
        2 => "Selasa",
        3 => "Rabu",
        4 => "Kamis",
        5 => "Jumat",
        6 => "Sabtu",
        7 => "Minggu",
        _ => "Harian",
    }
}

/// Susun narasi deterministik 100% akurat sesuai Panduan UX Copy Amartha (tanpa emoji, `Rp` tanpa spasi).
fn build_deterministic_bullets(
    crowd: &[CrowdStatusItem],
    dow: Option<&DayOfWeekPattern>,
    top_products: &[TopProfitProductItem],
    anomalies: &[AnomalyItem],
    has_weekly: bool,
) -> Vec<String> {
    let mut bullets = Vec::new();

    if let Some(busiest) = crowd.iter().max_by_key(|c| c.today_tx) {
        if busiest.today_tx > 0 {
            bullets.push(format!(
                "{} paling aktif hari ini dengan {} transaksi ({} dibanding rata-rata hari yang sama).",
                busiest.outlet_name,
                busiest.today_tx,
                if busiest.delta_pct >= 0 {
                    format!("+{}%", busiest.delta_pct)
                } else {
                    format!("{}%", busiest.delta_pct)
                }
            ));
        } else {
            bullets.push(
                "Belum ada transaksi aktif hari ini. Ringkasan pola harian dihitung dari riwayat 30 hari terakhir."
                    .to_string(),
            );
        }
    }

    if has_weekly && let Some(pattern) = dow {
        bullets.push(format!(
            "Hari paling ramai adalah {} dan paling sepi {}, dengan jam puncak sekitar {:02}:00 WIB.",
            pattern.busiest_day, pattern.quietest_day, pattern.peak_hour_wib
        ));
    } else {
        bullets.push(
            "Pola hari ramai dan sepi otomatis muncul setelah 7 hari data terkumpul.".to_string(),
        );
    }

    if let Some(top) = top_products.first() {
        bullets.push(format!(
            "Keuntungan terbesar 30 hari terakhir dari {} di {}, sebesar {} ({}% dari total keuntungan).",
            top.product_name,
            top.outlet_name,
            format_rupiah(top.gross_profit),
            top.profit_share_pct
        ));
    }

    if let Some(alert) = anomalies.first() {
        bullets.push(format!(
            "Perhatian di {}: {}",
            alert.outlet_name, alert.message
        ));
    }

    bullets
}

/// Panggil Gemini 2.5 Flash hanya untuk memperhalus narasi dari JSON agregat terverifikasi (tanpa PII!).
/// Timeout keras 5 detik + Circuit Breaker (BR-14 & TC-018).
async fn try_gemini_narration(
    state: &AppState,
    payload: &serde_json::Value,
) -> Option<Vec<String>> {
    let api_key = env::var("GEMINI_API_KEY").ok()?;
    if api_key.trim().is_empty() {
        return None;
    }
    let model = env::var("GEMINI_MODEL").unwrap_or_else(|_| "gemini-2.5-flash".to_string());
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    );

    let prompt = format!(
        "Anda adalah asisten bisnis internal untuk pemilik jaringan gerai BRILink (LinkKas). \
         Tugas Anda HANYA merangkum angka statistik terverifikasi berikut menjadi 3 sampai 4 poin rekomendasi operasional singkat dalam Bahasa Indonesia. \
         ATURAN WAJIB: \
         1) Jangan pernah mengarang atau mengubah angka dari data JSON. \
         2) Format uang wajib 'Rp' tanpa spasi (contoh: Rp500.000). \
         3) Gunakan sapaan 'Anda', bahasa sehari-hari yang mudah dipahami pemilik usaha, kalimat pendek, tanpa istilah teknis, tanpa emoji, tanpa tanda seru. \
         4) Jangan memakai kata 'penyumbang' atau 'kontribusi'; tulis langsung, misalnya 'Keuntungan terbesar dari ...'. \
         5) Balas HANYA JSON valid berbentuk {{\"bullets\": [\"...\", \"...\"]}}. \
         Data statistik terverifikasi:\n{payload}"
    );

    let req_body = serde_json::json!({
        "contents": [{ "parts": [{ "text": prompt }] }],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json"
        }
    });

    let result = state
        .gemini_breaker
        .execute(|| async {
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(GEMINI_TIMEOUT_SECS))
                .build()
                .map_err(|e| e.to_string())?;

            let resp = client
                .post(&url)
                .json(&req_body)
                .send()
                .await
                .map_err(|e| e.to_string())?;

            if !resp.status().is_success() {
                return Err(format!("Gemini HTTP {}", resp.status()));
            }

            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            let text = json["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .ok_or_else(|| "Empty Gemini response".to_string())?;

            let parsed: serde_json::Value =
                serde_json::from_str(text).map_err(|e| e.to_string())?;
            let bullets: Vec<String> = parsed["bullets"]
                .as_array()
                .ok_or_else(|| "Missing bullets array".to_string())?
                .iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .take(5)
                .collect();

            if bullets.is_empty() {
                return Err("Gemini returned empty bullets".to_string());
            }
            Ok(bullets)
        })
        .await;

    match result {
        Ok(bullets) => Some(bullets),
        Err(err) => {
            tracing::warn!(
                domain = "notification",
                ai_source = "DETERMINISTIC_FALLBACK",
                reason = %err,
                "Gemini narration unavailable, falling back cleanly to deterministic insights (BR-14)"
            );
            None
        }
    }
}

/// API-12: GET /api/v1/ai/insights — OWNER ONLY (BR-14, TC-018, cache 30 menit).
pub async fn ai_insights_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Query(q): Query<AiInsightsQuery>,
) -> Result<Json<ApiSuccess<AiInsightsResponse>>, AppError> {
    let rl = state
        .rate_limiter
        .check(AI_EXPORT_POLICY, &owner.id.to_string());
    if !rl.allowed {
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    let pool = state.require_db()?;
    let now = Utc::now();
    let today = business_date_wib(now);
    let window_start = today - ChronoDuration::days(30);
    let scope_key = q
        .outlet_id
        // Prefiks versi: naikkan saat kalimat narasi berubah agar cache lama tidak dipakai.
        .map(|id| format!("v2:OUTLET:{id}"))
        .unwrap_or_else(|| "v2:ALL".to_string());

    // 1. Cek cache DB 30 menit (kecuali Owner klik refresh)
    if !q.refresh.unwrap_or(false)
        && let Some(cached) = sqlx::query_as::<_, CacheRow>(
            "SELECT metrics_json, narrative_json, generated_at
             FROM ai_insights_cache
             WHERE scope_key = $1
             LIMIT 1",
        )
        .bind(&scope_key)
        .fetch_optional(pool)
        .await?
        && (now - cached.generated_at) < ChronoDuration::minutes(CACHE_TTL_MINUTES)
        && let Ok(mut resp) = serde_json::from_value::<AiInsightsResponse>(cached.metrics_json)
    {
        if let Some(narr) = cached.narrative_json
            && let Some(bullets) = narr
                .get("bullets")
                .and_then(|v| serde_json::from_value::<Vec<String>>(v.clone()).ok())
        {
            resp.summary_bullets = bullets;
        }
        return Ok(Json(ApiSuccess { data: resp }));
    }

    // 2. Hitung seluruh angka secara 100% SQL deterministik (AI tidak pernah menghitung uang!)
    let distinct_days: i64 = sqlx::query_scalar(
        "SELECT COUNT(DISTINCT business_date)::bigint
         FROM transactions
         WHERE status = 'POSTED'
           AND business_date >= $1
           AND ($2::uuid IS NULL OR outlet_id = $2)",
    )
    .bind(window_start)
    .bind(q.outlet_id)
    .fetch_one(pool)
    .await?;
    let has_weekly_pattern = distinct_days >= 7;

    let crowd_rows = sqlx::query_as::<_, CrowdSqlRow>(
        "WITH today_agg AS (
            SELECT outlet_id, COUNT(*)::bigint AS today_tx
            FROM transactions
            WHERE status = 'POSTED' AND business_date = $1
            GROUP BY outlet_id
        ),
        same_dow_daily AS (
            SELECT outlet_id, business_date, COUNT(*)::bigint AS cnt
            FROM transactions
            WHERE status = 'POSTED'
              AND business_date >= $2
              AND business_date < $1
              AND EXTRACT(ISODOW FROM business_date) = EXTRACT(ISODOW FROM $1::date)
            GROUP BY outlet_id, business_date
        ),
        same_dow_avg AS (
            SELECT outlet_id, ROUND(AVG(cnt))::bigint AS avg_tx
            FROM same_dow_daily
            GROUP BY outlet_id
        )
        SELECT o.id AS outlet_id,
               o.name AS outlet_name,
               COALESCE(t.today_tx, 0)::bigint AS today_tx,
               COALESCE(a.avg_tx, 0)::bigint AS avg_same_day_tx
        FROM outlets o
        LEFT JOIN today_agg t ON t.outlet_id = o.id
        LEFT JOIN same_dow_avg a ON a.outlet_id = o.id
        WHERE o.is_active = TRUE
          AND ($3::uuid IS NULL OR o.id = $3)
        ORDER BY today_tx DESC, o.code ASC",
    )
    .bind(today)
    .bind(window_start)
    .bind(q.outlet_id)
    .fetch_all(pool)
    .await?;

    let crowd_status_today: Vec<CrowdStatusItem> = crowd_rows
        .into_iter()
        .map(|r| {
            let delta_pct = if r.avg_same_day_tx > 0 {
                ((r.today_tx - r.avg_same_day_tx) * 100) / r.avg_same_day_tx
            } else {
                0
            };
            let label = if r.avg_same_day_tx == 0 || (-15..=15).contains(&delta_pct) {
                "NORMAL"
            } else if delta_pct > 15 {
                "RAMAI"
            } else {
                "SEPI"
            };
            CrowdStatusItem {
                outlet_id: r.outlet_id,
                outlet_name: r.outlet_name,
                today_tx: r.today_tx,
                avg_same_day_tx: r.avg_same_day_tx,
                delta_pct,
                label: label.to_string(),
            }
        })
        .collect();

    let day_of_week_pattern = if has_weekly_pattern {
        let dow_rows = sqlx::query_as::<_, DowSqlRow>(
            "WITH per_day AS (
                SELECT business_date,
                       EXTRACT(ISODOW FROM business_date)::int AS isodow,
                       COUNT(*)::bigint AS cnt,
                       COALESCE(SUM(net_profit), 0)::bigint AS gross_profit
                FROM transactions
                WHERE status = 'POSTED'
                  AND business_date >= $1
                  AND ($2::uuid IS NULL OR outlet_id = $2)
                GROUP BY business_date
            )
            SELECT isodow,
                   ROUND(AVG(cnt))::bigint AS avg_tx,
                   ROUND(AVG(gross_profit))::bigint AS avg_gross_profit
            FROM per_day
            GROUP BY isodow
            ORDER BY isodow ASC",
        )
        .bind(window_start)
        .bind(q.outlet_id)
        .fetch_all(pool)
        .await?;

        let peak_hour_wib: i32 = sqlx::query_scalar(
            "SELECT COALESCE(
                (SELECT EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Jakarta')::int AS hr
                 FROM transactions
                 WHERE status = 'POSTED'
                   AND business_date >= $1
                   AND ($2::uuid IS NULL OR outlet_id = $2)
                 GROUP BY hr
                 ORDER BY COUNT(*) DESC
                 LIMIT 1),
                10
            )",
        )
        .bind(window_start)
        .bind(q.outlet_id)
        .fetch_one(pool)
        .await?;

        let breakdown: Vec<DayBreakdownItem> = dow_rows
            .iter()
            .map(|r| DayBreakdownItem {
                day_name: indonesian_day_name(r.isodow).to_string(),
                avg_tx: r.avg_tx,
                avg_gross_profit: r.avg_gross_profit,
            })
            .collect();

        let busiest_day = breakdown
            .iter()
            .max_by_key(|b| b.avg_tx)
            .map(|b| b.day_name.clone())
            .unwrap_or_else(|| "Jumat".to_string());
        let quietest_day = breakdown
            .iter()
            .min_by_key(|b| b.avg_tx)
            .map(|b| b.day_name.clone())
            .unwrap_or_else(|| "Minggu".to_string());

        Some(DayOfWeekPattern {
            busiest_day,
            quietest_day,
            peak_hour_wib,
            breakdown,
        })
    } else {
        None
    };

    let total_window_profit: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(net_profit), 0)::bigint
         FROM transactions
         WHERE status = 'POSTED'
           AND business_date >= $1
           AND ($2::uuid IS NULL OR outlet_id = $2)",
    )
    .bind(window_start)
    .bind(q.outlet_id)
    .fetch_one(pool)
    .await?;

    let top_rows = sqlx::query_as::<_, TopProdSqlRow>(
        "SELECT p.name AS product_name,
                o.name AS outlet_name,
                COALESCE(SUM(t.net_profit), 0)::bigint AS gross_profit
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         INNER JOIN outlets o ON o.id = t.outlet_id
         WHERE t.status = 'POSTED'
           AND t.business_date >= $1
           AND ($2::uuid IS NULL OR t.outlet_id = $2)
         GROUP BY p.name, o.name
         ORDER BY gross_profit DESC
         LIMIT 5",
    )
    .bind(window_start)
    .bind(q.outlet_id)
    .fetch_all(pool)
    .await?;

    let top_profit_products: Vec<TopProfitProductItem> = top_rows
        .into_iter()
        .map(|r| {
            let share = if total_window_profit > 0 {
                (r.gross_profit * 100) / total_window_profit
            } else {
                0
            };
            TopProfitProductItem {
                product_name: r.product_name,
                outlet_name: r.outlet_name,
                profit_share_pct: share,
                gross_profit: r.gross_profit,
            }
        })
        .collect();

    // Deteksi anomali deterministik (rasio batal > 5%, antrean pending batal, piutang tertahan tinggi)
    let mut anomalies = Vec::new();
    let seven_days_ago = today - ChronoDuration::days(7);

    let void_rows = sqlx::query_as::<_, VoidAnomalySqlRow>(
        "SELECT o.name AS outlet_name,
                COUNT(*)::bigint AS total_tx,
                COUNT(*) FILTER (WHERE t.status = 'VOIDED')::bigint AS voided_tx,
                COUNT(*) FILTER (WHERE t.status = 'PENDING_VOID')::bigint AS pending_tx
         FROM transactions t
         INNER JOIN outlets o ON o.id = t.outlet_id
         WHERE t.business_date >= $1
           AND ($2::uuid IS NULL OR t.outlet_id = $2)
         GROUP BY o.name",
    )
    .bind(seven_days_ago)
    .bind(q.outlet_id)
    .fetch_all(pool)
    .await?;

    for row in void_rows {
        if row.total_tx >= 20 {
            let void_pct = (row.voided_tx * 100) / row.total_tx;
            if void_pct > 5 {
                anomalies.push(AnomalyItem {
                    severity: "HIGH".to_string(),
                    outlet_name: row.outlet_name.clone(),
                    message: format!(
                        "Rasio pembatalan 7 hari terakhir mencapai {}% ({} dari {} transaksi).",
                        void_pct, row.voided_tx, row.total_tx
                    ),
                });
            }
        }
        if row.pending_tx >= 2 {
            anomalies.push(AnomalyItem {
                severity: "MEDIUM".to_string(),
                outlet_name: row.outlet_name,
                message: format!(
                    "Ada {} pengajuan pembatalan yang masih menunggu persetujuan Anda.",
                    row.pending_tx
                ),
            });
        }
    }

    let rec_rows = sqlx::query_as::<_, RecAnomalySqlRow>(
        "SELECT o.name AS outlet_name,
                COALESCE(SUM(r.amount - r.paid_amount), 0)::bigint AS outstanding
         FROM receivables r
         INNER JOIN outlets o ON o.id = r.outlet_id
         WHERE r.status IN ('OPEN', 'PARTIAL')
           AND ($1::uuid IS NULL OR r.outlet_id = $1)
         GROUP BY o.name
         HAVING SUM(r.amount - r.paid_amount) >= 500000",
    )
    .bind(q.outlet_id)
    .fetch_all(pool)
    .await?;

    for r in rec_rows {
        anomalies.push(AnomalyItem {
            severity: "MEDIUM".to_string(),
            outlet_name: r.outlet_name,
            message: format!(
                "Total uang belum kembali (kasbon/salah TF/talangan) mencapai {}.",
                format_rupiah(r.outstanding)
            ),
        });
    }

    let deterministic_bullets = build_deterministic_bullets(
        &crowd_status_today,
        day_of_week_pattern.as_ref(),
        &top_profit_products,
        &anomalies,
        has_weekly_pattern,
    );

    let stats_for_llm = serde_json::json!({
        "hasWeeklyPattern": has_weekly_pattern,
        "crowdStatusToday": &crowd_status_today,
        "dayOfWeekPattern": &day_of_week_pattern,
        "topProfitProducts": &top_profit_products,
        "anomalies": &anomalies
    });

    let (source, summary_bullets) = match try_gemini_narration(&state, &stats_for_llm).await {
        Some(ai_bullets) => ("AI_ENHANCED".to_string(), ai_bullets),
        None => ("DETERMINISTIC_FALLBACK".to_string(), deterministic_bullets),
    };

    let response = AiInsightsResponse {
        generated_at: now,
        source,
        has_weekly_pattern,
        crowd_status_today,
        day_of_week_pattern,
        top_profit_products,
        anomalies,
        summary_bullets: summary_bullets.clone(),
    };

    // Simpan ke ai_insights_cache (upsert 30 menit)
    if let Ok(metrics_val) = serde_json::to_value(&response) {
        let narrative_val = serde_json::json!({ "bullets": summary_bullets });
        let _ = sqlx::query(
            "INSERT INTO ai_insights_cache (scope_key, metrics_json, narrative_json, generated_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (scope_key) DO UPDATE
             SET metrics_json = EXCLUDED.metrics_json,
                 narrative_json = EXCLUDED.narrative_json,
                 generated_at = EXCLUDED.generated_at",
        )
        .bind(&scope_key)
        .bind(metrics_val)
        .bind(narrative_val)
        .bind(now)
        .execute(pool)
        .await;
    }

    Ok(Json(ApiSuccess { data: response }))
}
