use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::OwnerUser;
use crate::domain::time::{business_date_wib, validate_date_range};
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::AI_EXPORT_POLICY;
use crate::routes::transactions::PageMeta;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardQuery {
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub outlet_id: Option<Uuid>,
    pub bypass_cache: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardKpi {
    pub net_business_profit: i64,
    pub gross_profit: i64,
    pub total_turnover: i64,
    pub total_cash: i64,
    pub total_non_cash: i64,
    pub total_expense: i64,
    pub outlet_expense: i64,
    pub central_expense: i64,
    pub active_tx_count: i64,
    pub pending_void_count: i64,
    pub pending_void_amount: i64,
    pub voided_count: i64,
    /// BR-18: Arus uang fisik laci vs non-tunai
    pub physical_cash_in: i64,
    pub physical_cash_out: i64,
    pub physical_cash_net_delta: i64,
    /// BR-17: Uang belum kembali (Kasbon, Salah TF, Dana Talangan)
    pub open_receivable_count: i64,
    pub open_receivable_amount: i64,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct OutletReportRow {
    pub outlet_id: Uuid,
    pub code: String,
    pub name: String,
    pub tx_count: i64,
    pub total_cash: i64,
    pub total_non_cash: i64,
    pub total_turnover: i64,
    pub gross_profit: i64,
    pub expense: i64,
    pub net_profit: i64,
    pub pending_void_count: i64,
    pub voided_count: i64,
    pub open_receivable_amount: i64,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct PaymentMethodReportRow {
    pub method: String,
    pub count: i64,
    pub total_amount: i64,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProductReportRow {
    pub product_id: Uuid,
    pub code: String,
    pub name: String,
    pub category: String,
    pub count: i64,
    pub total_amount: i64,
    pub gross_profit: i64,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct DailyTrendRow {
    pub date: NaiveDate,
    pub tx_count: i64,
    pub gross_profit: i64,
    pub expense: i64,
    pub net_profit: i64,
}

/// Rincian per bank / e-wallet / biller / operator (kartu "Rincian Bank & E-Wallet").
#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProviderReportRow {
    pub product_id: Uuid,
    pub product_code: String,
    pub product_name: String,
    pub provider_group: String,
    pub provider: String,
    pub count: i64,
    pub total_amount: i64,
    pub gross_profit: i64,
}

/// Tren per jam WIB (untuk rentang "Hari Ini").
#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct HourlyTrendRow {
    pub hour: i32,
    pub tx_count: i64,
    pub gross_profit: i64,
    pub expense: i64,
    pub net_profit: i64,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardReportResponse {
    pub start_date: NaiveDate,
    pub end_date: NaiveDate,
    pub outlet_id: Option<Uuid>,
    pub kpi: DashboardKpi,
    pub by_outlet: Vec<OutletReportRow>,
    pub by_payment_method: Vec<PaymentMethodReportRow>,
    pub by_product: Vec<ProductReportRow>,
    pub by_provider: Vec<ProviderReportRow>,
    pub daily_trend: Vec<DailyTrendRow>,
    pub hourly_trend: Vec<HourlyTrendRow>,
}

#[derive(sqlx::FromRow)]
struct TxKpiAggRow {
    active_tx_count: i64,
    gross_profit: i64,
    total_turnover: i64,
    total_cash: i64,
    total_non_cash: i64,
    pending_void_count: i64,
    pending_void_amount: i64,
    voided_count: i64,
    tx_physical_cash_in: i64,
    tx_physical_cash_out: i64,
}

#[derive(sqlx::FromRow)]
struct ExpenseKpiAggRow {
    outlet_expense: i64,
    central_expense: i64,
}

#[derive(sqlx::FromRow)]
struct ReceivableKpiAggRow {
    open_count: i64,
    open_amount: i64,
}

/// API-10: GET /api/v1/reports/dashboard — OWNER ONLY (BR-05, BR-06, BR-08, BR-17, BR-18, Invarian 2.4).
pub async fn owner_dashboard_handler(
    State(state): State<AppState>,
    OwnerUser(_owner): OwnerUser,
    Query(q): Query<DashboardQuery>,
) -> Result<Json<ApiSuccess<DashboardReportResponse>>, AppError> {
    let today = business_date_wib(Utc::now());
    let start_date = q.start_date.unwrap_or(today);
    let end_date = q.end_date.unwrap_or(today);
    validate_date_range(start_date, end_date, Some(366)).map_err(|_| AppError::InvalidDateRange)?;

    // v2: menambah by_provider & hourly_trend (29 Nov 2026)
    let cache_key = format!(
        "dashboard:v2:{start_date}:{end_date}:{}",
        q.outlet_id
            .map(|id| id.to_string())
            .unwrap_or_else(|| "ALL".to_string())
    );
    if !q.bypass_cache.unwrap_or(false)
        && let Some(cached) = state.cache.get(&cache_key)
        && let Ok(parsed) = serde_json::from_str::<DashboardReportResponse>(&cached)
    {
        return Ok(Json(ApiSuccess { data: parsed }));
    }

    let pool = state.require_db()?;

    // Jalankan 8 query agregasi secara paralel agar latensi dashboard minimal
    let tx_kpi_fut = sqlx::query_as::<_, TxKpiAggRow>(
        "SELECT
            COUNT(*) FILTER (WHERE t.status = 'POSTED')::bigint AS active_tx_count,
            COALESCE(SUM(t.net_profit) FILTER (WHERE t.status = 'POSTED'), 0)::bigint AS gross_profit,
            COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'POSTED'), 0)::bigint AS total_turnover,
            COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'POSTED' AND t.payment_method = 'CASH'), 0)::bigint AS total_cash,
            COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'POSTED' AND t.payment_method <> 'CASH'), 0)::bigint AS total_non_cash,
            COUNT(*) FILTER (WHERE t.status = 'PENDING_VOID')::bigint AS pending_void_count,
            COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'PENDING_VOID'), 0)::bigint AS pending_void_amount,
            COUNT(*) FILTER (WHERE t.status = 'VOIDED')::bigint AS voided_count,
            COALESCE(SUM(
                CASE
                    WHEN t.status = 'POSTED' AND p.cash_flow_direction = 'INFLOW' AND t.payment_method = 'CASH' THEN t.total_amount
                    WHEN t.status = 'POSTED' AND p.cash_flow_direction = 'OUTFLOW' AND t.payment_method = 'CASH' THEN t.profit_amount
                    ELSE 0
                END
            ), 0)::bigint AS tx_physical_cash_in,
            COALESCE(SUM(
                CASE
                    WHEN t.status = 'POSTED' AND p.cash_flow_direction = 'OUTFLOW' THEN t.principal_amount
                    ELSE 0
                END
            ), 0)::bigint AS tx_physical_cash_out
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         WHERE t.business_date >= $1
           AND t.business_date <= $2
           AND ($3::uuid IS NULL OR t.outlet_id = $3)",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_one(pool);

    let exp_kpi_fut = sqlx::query_as::<_, ExpenseKpiAggRow>(
        "SELECT
            COALESCE(SUM(amount) FILTER (WHERE outlet_id IS NOT NULL AND ($3::uuid IS NULL OR outlet_id = $3)), 0)::bigint AS outlet_expense,
            COALESCE(SUM(amount) FILTER (WHERE outlet_id IS NULL AND $3::uuid IS NULL), 0)::bigint AS central_expense
         FROM expenses
         WHERE status = 'ACTIVE'
           AND business_date >= $1
           AND business_date <= $2",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_one(pool);

    let rec_cash_in_fut = sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE(SUM(rp.amount), 0)::bigint
         FROM receivable_payments rp
         INNER JOIN receivables r ON r.id = rp.receivable_id
         WHERE rp.payment_method = 'CASH'
           AND rp.business_date >= $1
           AND rp.business_date <= $2
           AND ($3::uuid IS NULL OR r.outlet_id = $3)",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_one(pool);

    let rec_kpi_fut = sqlx::query_as::<_, ReceivableKpiAggRow>(
        "SELECT
            COUNT(*)::bigint AS open_count,
            COALESCE(SUM(amount - paid_amount), 0)::bigint AS open_amount
         FROM receivables
         WHERE status IN ('OPEN', 'PARTIAL')
           AND ($1::uuid IS NULL OR outlet_id = $1)",
    )
    .bind(q.outlet_id)
    .fetch_one(pool);

    let by_outlet_fut = sqlx::query_as::<_, OutletReportRow>(
        "WITH tx_agg AS (
            SELECT outlet_id,
                   COUNT(*) FILTER (WHERE status = 'POSTED')::bigint AS tx_count,
                   COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED' AND payment_method = 'CASH'), 0)::bigint AS total_cash,
                   COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED' AND payment_method <> 'CASH'), 0)::bigint AS total_non_cash,
                   COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED'), 0)::bigint AS total_turnover,
                   COALESCE(SUM(net_profit) FILTER (WHERE status = 'POSTED'), 0)::bigint AS gross_profit,
                   COUNT(*) FILTER (WHERE status = 'PENDING_VOID')::bigint AS pending_void_count,
                   COUNT(*) FILTER (WHERE status = 'VOIDED')::bigint AS voided_count
            FROM transactions
            WHERE business_date >= $1 AND business_date <= $2
            GROUP BY outlet_id
        ),
        exp_agg AS (
            SELECT outlet_id, COALESCE(SUM(amount), 0)::bigint AS expense
            FROM expenses
            WHERE status = 'ACTIVE' AND outlet_id IS NOT NULL
              AND business_date >= $1 AND business_date <= $2
            GROUP BY outlet_id
        ),
        rec_agg AS (
            SELECT outlet_id, COALESCE(SUM(amount - paid_amount), 0)::bigint AS open_receivable_amount
            FROM receivables
            WHERE status IN ('OPEN', 'PARTIAL')
            GROUP BY outlet_id
        )
        SELECT o.id AS outlet_id,
               o.code,
               o.name,
               COALESCE(t.tx_count, 0)::bigint AS tx_count,
               COALESCE(t.total_cash, 0)::bigint AS total_cash,
               COALESCE(t.total_non_cash, 0)::bigint AS total_non_cash,
               COALESCE(t.total_turnover, 0)::bigint AS total_turnover,
               COALESCE(t.gross_profit, 0)::bigint AS gross_profit,
               COALESCE(e.expense, 0)::bigint AS expense,
               (COALESCE(t.gross_profit, 0) - COALESCE(e.expense, 0))::bigint AS net_profit,
               COALESCE(t.pending_void_count, 0)::bigint AS pending_void_count,
               COALESCE(t.voided_count, 0)::bigint AS voided_count,
               COALESCE(r.open_receivable_amount, 0)::bigint AS open_receivable_amount
        FROM outlets o
        LEFT JOIN tx_agg t ON t.outlet_id = o.id
        LEFT JOIN exp_agg e ON e.outlet_id = o.id
        LEFT JOIN rec_agg r ON r.outlet_id = o.id
        WHERE ($3::uuid IS NULL OR o.id = $3)
        ORDER BY net_profit DESC, o.code ASC",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_all(pool);

    let by_payment_method_fut = sqlx::query_as::<_, PaymentMethodReportRow>(
        "SELECT payment_method AS method,
                COUNT(*)::bigint AS count,
                COALESCE(SUM(total_amount), 0)::bigint AS total_amount
         FROM transactions
         WHERE status = 'POSTED'
           AND business_date >= $1
           AND business_date <= $2
           AND ($3::uuid IS NULL OR outlet_id = $3)
         GROUP BY payment_method
         ORDER BY total_amount DESC",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_all(pool);

    let by_product_fut = sqlx::query_as::<_, ProductReportRow>(
        "SELECT p.id AS product_id,
                p.code,
                p.name,
                p.category,
                COUNT(*)::bigint AS count,
                COALESCE(SUM(t.total_amount), 0)::bigint AS total_amount,
                COALESCE(SUM(t.net_profit), 0)::bigint AS gross_profit
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         WHERE t.status = 'POSTED'
           AND t.business_date >= $1
           AND t.business_date <= $2
           AND ($3::uuid IS NULL OR t.outlet_id = $3)
         GROUP BY p.id, p.code, p.name, p.category
         ORDER BY gross_profit DESC, count DESC
         LIMIT 12",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_all(pool);

    let daily_trend_fut = sqlx::query_as::<_, DailyTrendRow>(
        "WITH tx_days AS (
            SELECT business_date AS dt,
                   COUNT(*)::bigint AS tx_count,
                   COALESCE(SUM(net_profit), 0)::bigint AS gross_profit
            FROM transactions
            WHERE status = 'POSTED'
              AND business_date >= $1
              AND business_date <= $2
              AND ($3::uuid IS NULL OR outlet_id = $3)
            GROUP BY business_date
        ),
        exp_days AS (
            SELECT business_date AS dt,
                   COALESCE(SUM(amount), 0)::bigint AS expense
            FROM expenses
            WHERE status = 'ACTIVE'
              AND business_date >= $1
              AND business_date <= $2
              AND (
                  ($3::uuid IS NULL)
                  OR (outlet_id = $3)
              )
            GROUP BY business_date
        ),
        all_days AS (
            SELECT dt FROM tx_days
            UNION
            SELECT dt FROM exp_days
        )
        SELECT d.dt AS date,
               COALESCE(t.tx_count, 0)::bigint AS tx_count,
               COALESCE(t.gross_profit, 0)::bigint AS gross_profit,
               COALESCE(e.expense, 0)::bigint AS expense,
               (COALESCE(t.gross_profit, 0) - COALESCE(e.expense, 0))::bigint AS net_profit
        FROM all_days d
        LEFT JOIN tx_days t ON t.dt = d.dt
        LEFT JOIN exp_days e ON e.dt = d.dt
        ORDER BY d.dt ASC",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_all(pool);

    let by_provider_fut = sqlx::query_as::<_, ProviderReportRow>(
        "SELECT p.id AS product_id,
                p.code AS product_code,
                p.name AS product_name,
                p.provider_group,
                COALESCE(t.provider, '') AS provider,
                COUNT(*)::bigint AS count,
                COALESCE(SUM(t.total_amount), 0)::bigint AS total_amount,
                COALESCE(SUM(t.net_profit), 0)::bigint AS gross_profit
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         WHERE t.status = 'POSTED'
           AND t.business_date >= $1
           AND t.business_date <= $2
           AND ($3::uuid IS NULL OR t.outlet_id = $3)
         GROUP BY p.id, p.code, p.name, p.provider_group, COALESCE(t.provider, '')
         ORDER BY gross_profit DESC, count DESC
         LIMIT 20",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_all(pool);

    let hourly_trend_fut = sqlx::query_as::<_, HourlyTrendRow>(
        "WITH tx_h AS (
            SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::int AS hr,
                   COUNT(*)::bigint AS tx_count,
                   COALESCE(SUM(net_profit), 0)::bigint AS gross_profit
            FROM transactions
            WHERE status = 'POSTED'
              AND business_date >= $1
              AND business_date <= $2
              AND ($3::uuid IS NULL OR outlet_id = $3)
            GROUP BY 1
        ),
        exp_h AS (
            SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::int AS hr,
                   COALESCE(SUM(amount), 0)::bigint AS expense
            FROM expenses
            WHERE status = 'ACTIVE'
              AND business_date >= $1
              AND business_date <= $2
              AND (($3::uuid IS NULL) OR outlet_id = $3)
            GROUP BY 1
        ),
        hrs AS (SELECT hr FROM tx_h UNION SELECT hr FROM exp_h)
        SELECT h.hr AS hour,
               COALESCE(t.tx_count, 0)::bigint AS tx_count,
               COALESCE(t.gross_profit, 0)::bigint AS gross_profit,
               COALESCE(e.expense, 0)::bigint AS expense,
               (COALESCE(t.gross_profit, 0) - COALESCE(e.expense, 0))::bigint AS net_profit
        FROM hrs h
        LEFT JOIN tx_h t ON t.hr = h.hr
        LEFT JOIN exp_h e ON e.hr = h.hr
        ORDER BY h.hr ASC",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(q.outlet_id)
    .fetch_all(pool);

    let (
        tx_kpi,
        exp_kpi,
        rec_cash_in,
        rec_kpi,
        by_outlet,
        by_payment_method,
        by_product,
        daily_trend,
        by_provider,
        hourly_trend,
    ) = tokio::try_join!(
        tx_kpi_fut,
        exp_kpi_fut,
        rec_cash_in_fut,
        rec_kpi_fut,
        by_outlet_fut,
        by_payment_method_fut,
        by_product_fut,
        daily_trend_fut,
        by_provider_fut,
        hourly_trend_fut,
    )?;

    let total_expense = exp_kpi.outlet_expense + exp_kpi.central_expense;
    let net_business_profit = tx_kpi.gross_profit - total_expense;
    let physical_cash_in = tx_kpi.tx_physical_cash_in + rec_cash_in;
    let physical_cash_out = tx_kpi.tx_physical_cash_out + exp_kpi.outlet_expense;

    let response = DashboardReportResponse {
        start_date,
        end_date,
        outlet_id: q.outlet_id,
        kpi: DashboardKpi {
            net_business_profit,
            gross_profit: tx_kpi.gross_profit,
            total_turnover: tx_kpi.total_turnover,
            total_cash: tx_kpi.total_cash,
            total_non_cash: tx_kpi.total_non_cash,
            total_expense,
            outlet_expense: exp_kpi.outlet_expense,
            central_expense: exp_kpi.central_expense,
            active_tx_count: tx_kpi.active_tx_count,
            pending_void_count: tx_kpi.pending_void_count,
            pending_void_amount: tx_kpi.pending_void_amount,
            voided_count: tx_kpi.voided_count,
            physical_cash_in,
            physical_cash_out,
            physical_cash_net_delta: physical_cash_in - physical_cash_out,
            open_receivable_count: rec_kpi.open_count,
            open_receivable_amount: rec_kpi.open_amount,
        },
        by_outlet,
        by_payment_method,
        by_product,
        by_provider,
        daily_trend,
        hourly_trend,
    };

    if let Ok(serialized) = serde_json::to_string(&response) {
        state
            .cache
            .set(cache_key, serialized, Duration::from_secs(60));
    }

    Ok(Json(ApiSuccess { data: response }))
}

// =============================================================================
// API-16: Ekspor Laporan CSV (Excel-friendly UTF-8 BOM + OWASP CSV-Injection safe)
// =============================================================================

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReportQuery {
    #[serde(rename = "type")]
    pub report_type: String,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub outlet_id: Option<Uuid>,
}

#[derive(sqlx::FromRow)]
struct ExportTxRow {
    tx_number: String,
    business_date: NaiveDate,
    outlet_code: String,
    outlet_name: String,
    user_code: String,
    product_name: String,
    channel: String,
    payment_method: String,
    principal_amount: i64,
    profit_amount: i64,
    cost_amount: i64,
    total_amount: i64,
    net_profit: i64,
    status: String,
    note: Option<String>,
}

#[derive(sqlx::FromRow)]
struct ExportVoidRow {
    tx_number: String,
    business_date: NaiveDate,
    outlet_name: String,
    product_name: String,
    total_amount: i64,
    net_profit: i64,
    requested_by_name: String,
    reason: String,
    reviewed_by_name: Option<String>,
    owner_note: Option<String>,
}

fn escape_csv_cell(raw: &str) -> String {
    // OWASP CSV Formula Injection defense
    let safe = if raw.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{raw}")
    } else {
        raw.to_string()
    };
    if safe.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", safe.replace('"', "\"\""))
    } else {
        safe
    }
}

/// API-16: GET /api/v1/exports/report?type=transactions|voided|pnl&startDate=...&endDate=...
pub async fn export_report_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Query(q): Query<ExportReportQuery>,
) -> Result<Response, AppError> {
    let rl = state
        .rate_limiter
        .check(AI_EXPORT_POLICY, &owner.id.to_string());
    if !rl.allowed {
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    let today = business_date_wib(Utc::now());
    let start_date = q.start_date.unwrap_or(today);
    let end_date = q.end_date.unwrap_or(today);
    validate_date_range(start_date, end_date, Some(90)).map_err(|err| match err {
        crate::domain::time::DateRangeError::EndBeforeStart => AppError::InvalidDateRange,
        crate::domain::time::DateRangeError::RangeExceeded(_) => {
            AppError::validation("Rentang tanggal ekspor maksimal 90 hari per unduhan.", None)
        }
    })?;

    let pool = state.require_db()?;
    let report_type = q.report_type.trim().to_ascii_lowercase();
    let mut csv = String::from("\u{FEFF}"); // UTF-8 BOM agar Excel langsung membaca karakter dengan rapi

    match report_type.as_str() {
        "transactions" => {
            let rows = sqlx::query_as::<_, ExportTxRow>(
                "SELECT t.tx_number, t.business_date, o.code AS outlet_code, o.name AS outlet_name,
                        u.user_code, p.name AS product_name, t.channel, t.payment_method,
                        t.principal_amount, t.profit_amount, t.cost_amount, t.total_amount,
                        t.net_profit, t.status, t.note
                 FROM transactions t
                 INNER JOIN outlets o ON o.id = t.outlet_id
                 INNER JOIN users u ON u.id = t.user_id
                 INNER JOIN products p ON p.id = t.product_id
                 WHERE t.business_date >= $1
                   AND t.business_date <= $2
                   AND ($3::uuid IS NULL OR t.outlet_id = $3)
                 ORDER BY t.business_date ASC, t.created_at ASC",
            )
            .bind(start_date)
            .bind(end_date)
            .bind(q.outlet_id)
            .fetch_all(pool)
            .await?;

            if rows.is_empty() {
                return Err(AppError::EmptyExport);
            }

            csv.push_str("No Transaksi,Tanggal Bisnis,Kode Gerai,Nama Gerai,Kode Pegawai,Produk,Kanal,Metode Bayar,Nominal Pokok,Keuntungan,Biaya Bank,Total Transaksi,Keuntungan Bersih Transaksi,Status,Catatan\n");
            for r in rows {
                csv.push_str(&format!(
                    "{},{},{},{},{},{},{},{},{},{},{},{},{},{},{}\n",
                    escape_csv_cell(&r.tx_number),
                    r.business_date,
                    escape_csv_cell(&r.outlet_code),
                    escape_csv_cell(&r.outlet_name),
                    escape_csv_cell(&r.user_code),
                    escape_csv_cell(&r.product_name),
                    escape_csv_cell(&r.channel),
                    escape_csv_cell(&r.payment_method),
                    r.principal_amount,
                    r.profit_amount,
                    r.cost_amount,
                    r.total_amount,
                    r.net_profit,
                    escape_csv_cell(&r.status),
                    escape_csv_cell(r.note.as_deref().unwrap_or("")),
                ));
            }
        }
        "voided" => {
            let rows = sqlx::query_as::<_, ExportVoidRow>(
                "SELECT t.tx_number, t.business_date, o.name AS outlet_name, p.name AS product_name,
                        t.total_amount, t.net_profit, req.name AS requested_by_name,
                        vr.reason, rev.name AS reviewed_by_name, vr.owner_note
                 FROM void_requests vr
                 INNER JOIN transactions t ON t.id = vr.transaction_id
                 INNER JOIN outlets o ON o.id = vr.outlet_id
                 INNER JOIN products p ON p.id = t.product_id
                 INNER JOIN users req ON req.id = vr.requested_by
                 LEFT JOIN users rev ON rev.id = vr.reviewed_by
                 WHERE vr.status = 'APPROVED'
                   AND t.business_date >= $1
                   AND t.business_date <= $2
                   AND ($3::uuid IS NULL OR vr.outlet_id = $3)
                 ORDER BY vr.reviewed_at DESC",
            )
            .bind(start_date)
            .bind(end_date)
            .bind(q.outlet_id)
            .fetch_all(pool)
            .await?;

            if rows.is_empty() {
                return Err(AppError::EmptyExport);
            }

            csv.push_str("No Transaksi,Tanggal Bisnis,Gerai,Produk,Total Dibatalkan,Potensi Keuntungan Batal,Diajukan Oleh,Alasan,Disetujui Oleh,Catatan Owner\n");
            for r in rows {
                csv.push_str(&format!(
                    "{},{},{},{},{},{},{},{},{},{}\n",
                    escape_csv_cell(&r.tx_number),
                    r.business_date,
                    escape_csv_cell(&r.outlet_name),
                    escape_csv_cell(&r.product_name),
                    r.total_amount,
                    r.net_profit,
                    escape_csv_cell(&r.requested_by_name),
                    escape_csv_cell(&r.reason),
                    escape_csv_cell(r.reviewed_by_name.as_deref().unwrap_or("")),
                    escape_csv_cell(r.owner_note.as_deref().unwrap_or("")),
                ));
            }
        }
        "pnl" => {
            let rows = sqlx::query_as::<_, OutletReportRow>(
                "WITH tx_agg AS (
                    SELECT outlet_id,
                           COUNT(*) FILTER (WHERE status = 'POSTED')::bigint AS tx_count,
                           COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED' AND payment_method = 'CASH'), 0)::bigint AS total_cash,
                           COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED' AND payment_method <> 'CASH'), 0)::bigint AS total_non_cash,
                           COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED'), 0)::bigint AS total_turnover,
                           COALESCE(SUM(net_profit) FILTER (WHERE status = 'POSTED'), 0)::bigint AS gross_profit,
                           COUNT(*) FILTER (WHERE status = 'PENDING_VOID')::bigint AS pending_void_count,
                           COUNT(*) FILTER (WHERE status = 'VOIDED')::bigint AS voided_count
                    FROM transactions
                    WHERE business_date >= $1 AND business_date <= $2
                    GROUP BY outlet_id
                ),
                exp_agg AS (
                    SELECT outlet_id, COALESCE(SUM(amount), 0)::bigint AS expense
                    FROM expenses
                    WHERE status = 'ACTIVE' AND outlet_id IS NOT NULL
                      AND business_date >= $1 AND business_date <= $2
                    GROUP BY outlet_id
                )
                SELECT o.id AS outlet_id, o.code, o.name,
                       COALESCE(t.tx_count, 0)::bigint AS tx_count,
                       COALESCE(t.total_cash, 0)::bigint AS total_cash,
                       COALESCE(t.total_non_cash, 0)::bigint AS total_non_cash,
                       COALESCE(t.total_turnover, 0)::bigint AS total_turnover,
                       COALESCE(t.gross_profit, 0)::bigint AS gross_profit,
                       COALESCE(e.expense, 0)::bigint AS expense,
                       (COALESCE(t.gross_profit, 0) - COALESCE(e.expense, 0))::bigint AS net_profit,
                       COALESCE(t.pending_void_count, 0)::bigint AS pending_void_count,
                       COALESCE(t.voided_count, 0)::bigint AS voided_count,
                       0::bigint AS open_receivable_amount
                FROM outlets o
                LEFT JOIN tx_agg t ON t.outlet_id = o.id
                LEFT JOIN exp_agg e ON e.outlet_id = o.id
                WHERE ($3::uuid IS NULL OR o.id = $3)
                ORDER BY o.code ASC",
            )
            .bind(start_date)
            .bind(end_date)
            .bind(q.outlet_id)
            .fetch_all(pool)
            .await?;

            if rows.is_empty() {
                return Err(AppError::EmptyExport);
            }

            csv.push_str("Kode Gerai,Nama Gerai,Transaksi Aktif,Total Tunai,Total Non-Tunai,Total Perputaran,Keuntungan Kotor,Pengeluaran Gerai,Keuntungan Bersih,Pending Batal,Dibatalkan\n");
            for r in rows {
                csv.push_str(&format!(
                    "{},{},{},{},{},{},{},{},{},{},{}\n",
                    escape_csv_cell(&r.code),
                    escape_csv_cell(&r.name),
                    r.tx_count,
                    r.total_cash,
                    r.total_non_cash,
                    r.total_turnover,
                    r.gross_profit,
                    r.expense,
                    r.net_profit,
                    r.pending_void_count,
                    r.voided_count,
                ));
            }
        }
        _ => {
            return Err(AppError::validation(
                "Tipe ekspor harus transactions, voided, atau pnl.",
                None,
            ));
        }
    }

    let filename = format!("linkkas-{report_type}-{start_date}-{end_date}.csv");
    let content_disp = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
        .unwrap_or_else(|_| {
            HeaderValue::from_static("attachment; filename=\"linkkas-report.csv\"")
        });

    Ok((
        StatusCode::OK,
        [
            (
                CONTENT_TYPE,
                HeaderValue::from_static("text/csv; charset=utf-8"),
            ),
            (CONTENT_DISPOSITION, content_disp),
        ],
        csv,
    )
        .into_response())
}

// =============================================================================
// Audit Logs Endpoint untuk SCR-10 (OWNER ONLY)
// =============================================================================

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAuditLogsQuery {
    pub action: Option<String>,
    pub entity_type: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogDto {
    pub id: Uuid,
    pub actor_id: Option<Uuid>,
    pub actor_code: Option<String>,
    pub actor_name: Option<String>,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<Uuid>,
    pub old_value: Option<serde_json::Value>,
    pub new_value: Option<serde_json::Value>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAuditLogsResponse {
    pub data: Vec<AuditLogDto>,
    pub meta: PageMeta,
}

/// GET /api/v1/audit-logs — OWNER ONLY (append-only audit trail untuk SCR-10).
pub async fn list_audit_logs_handler(
    State(state): State<AppState>,
    OwnerUser(_owner): OwnerUser,
    Query(q): Query<ListAuditLogsQuery>,
) -> Result<Json<ListAuditLogsResponse>, AppError> {
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(25).clamp(1, 100);
    let offset = (page - 1) * page_size;
    let pool = state.require_db()?;

    let rows = sqlx::query_as::<_, AuditLogDto>(
        "SELECT a.id, a.actor_id, u.user_code AS actor_code, u.name AS actor_name,
                a.action, a.entity_type, a.entity_id, a.old_value, a.new_value, a.created_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE ($1::text IS NULL OR a.action = $1)
           AND ($2::text IS NULL OR a.entity_type = $2)
         ORDER BY a.created_at DESC
         LIMIT $3 OFFSET $4",
    )
    .bind(q.action.as_deref())
    .bind(q.entity_type.as_deref())
    .bind(page_size)
    .bind(offset)
    .fetch_all(pool)
    .await?;

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint
         FROM audit_logs
         WHERE ($1::text IS NULL OR action = $1)
           AND ($2::text IS NULL OR entity_type = $2)",
    )
    .bind(q.action.as_deref())
    .bind(q.entity_type.as_deref())
    .fetch_one(pool)
    .await?;

    Ok(Json(ListAuditLogsResponse {
        data: rows,
        meta: PageMeta {
            page,
            page_size,
            total,
        },
    }))
}
