use axum::Json;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::AuthUser;
use crate::domain::cashflow::{
    CashFlowDirection, DailyCashAndProfitSummary, ExpenseLedgerRow, PaymentMethod,
    ReceivablePaymentRow, TxLedgerRow, summarize_ledger,
};
use crate::domain::lifecycle::{TxStatus, UserRole};
use crate::domain::money::compute_transaction_amounts;
use crate::domain::tariff::{
    CalcMode, ProfitRule, effective_cost_amount, is_interbank_provider, resolve_profit,
};
use crate::domain::time::{business_date_wib, validate_date_range};
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::WRITE_POLICY;
use crate::state::AppState;

const VALID_CHANNELS: &[&str] = &["EDC_FISIK", "BRILINK_MOBILE", "LAINNYA"];
const VALID_PAYMENT_METHODS: &[&str] = &["CASH", "TRANSFER", "QRIS", "DEBIT_EDC"];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTransactionRequest {
    pub outlet_id: Option<Uuid>,
    pub product_id: Uuid,
    pub channel: String,
    pub payment_method: String,
    pub principal_amount: i64,
    pub profit_amount: Option<i64>,
    pub cost_amount: Option<i64>,
    pub reference_no: Option<String>,
    pub note: Option<String>,
    /// Bank / e-wallet / biller / operator pilihan kasir (`BCA`, `DANA`, `PLN`).
    pub provider: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TransactionDto {
    pub id: Uuid,
    pub tx_number: String,
    pub outlet_id: Uuid,
    pub outlet_name: String,
    pub user_id: Uuid,
    pub user_code: String,
    pub user_name: String,
    pub product_id: Uuid,
    pub product_code: String,
    pub product_name: String,
    pub product_category: String,
    pub cash_flow_direction: String,
    pub channel: String,
    pub payment_method: String,
    pub principal_amount: i64,
    pub profit_amount: i64,
    pub cost_amount: i64,
    pub total_amount: i64,
    pub net_profit: i64,
    pub is_profit_overridden: bool,
    pub provider: Option<String>,
    pub reference_no: Option<String>,
    pub note: Option<String>,
    pub status: String,
    pub business_date: NaiveDate,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTransactionsQuery {
    pub outlet_id: Option<Uuid>,
    pub product_id: Option<Uuid>,
    pub channel: Option<String>,
    pub payment_method: Option<String>,
    pub user_id: Option<Uuid>,
    pub status: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub search: Option<String>,
    /// Filter bank / e-wallet / biller / operator (`transactions.provider`).
    pub provider: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransactionListSummary {
    pub count: i64,
    pub total_principal: i64,
    pub total_profit: i64,
    pub total_amount: i64,
    pub total_cash: i64,
    pub pending_void_count: i64,
    pub pending_void_amount: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMeta {
    pub page: i64,
    pub page_size: i64,
    pub total: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListTransactionsResponse {
    pub data: Vec<TransactionDto>,
    pub summary: TransactionListSummary,
    pub meta: PageMeta,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KasirSummaryQuery {
    pub outlet_id: Option<Uuid>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct LastTxTemplateDto {
    pub product_id: Uuid,
    pub product_name: String,
    pub channel: String,
    pub payment_method: String,
    pub provider: Option<String>,
    pub principal_amount: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KasirTodaySummaryResponse {
    pub outlet_id: Uuid,
    pub outlet_name: String,
    pub business_date: NaiveDate,
    pub ledger: DailyCashAndProfitSummary,
    pub open_receivable_count: i64,
    pub open_receivable_remaining: i64,
    pub last_posted_tx_template: Option<LastTxTemplateDto>,
}

#[derive(sqlx::FromRow)]
struct ProductLookupRow {
    id: Uuid,
    code: String,
    default_cost_amount: i64,
    provider_group: String,
    interbank_extra_cost: i64,
}

#[derive(sqlx::FromRow)]
struct RuleLookupRow {
    id: Uuid,
    outlet_id: Option<Uuid>,
    product_id: Uuid,
    calc_mode: String,
    min_amount: i64,
    max_amount: i64,
    profit_amount: i64,
    rate_bps: i32,
    min_profit: i64,
    max_profit: Option<i64>,
    rounding_unit: i32,
    tier_step: i64,
    tier_fee: i64,
    interbank_profit_add: i64,
    is_active: bool,
}

#[derive(sqlx::FromRow)]
struct SummaryAggRow {
    total_rows: i64,
    posted_count: i64,
    total_principal: i64,
    total_profit: i64,
    total_amount: i64,
    total_cash: i64,
    pending_void_count: i64,
    pending_void_amount: i64,
}

#[derive(sqlx::FromRow)]
struct LedgerTxQueryRow {
    status: String,
    cash_flow_direction: String,
    payment_method: String,
    principal_amount: i64,
    profit_amount: i64,
    cost_amount: i64,
}

#[derive(sqlx::FromRow)]
struct LedgerExpenseQueryRow {
    amount: i64,
}

#[derive(sqlx::FromRow)]
struct LedgerRecPayQueryRow {
    payment_method: String,
    amount: i64,
}

#[derive(sqlx::FromRow)]
struct OpenReceivableAggRow {
    open_count: i64,
    remaining_total: i64,
}

fn parse_calc_mode(raw: &str) -> CalcMode {
    CalcMode::from_db_str(raw)
}

fn parse_tx_status(raw: &str) -> TxStatus {
    match raw {
        "PENDING_VOID" => TxStatus::PendingVoid,
        "VOIDED" => TxStatus::Voided,
        _ => TxStatus::Posted,
    }
}

fn parse_direction(raw: &str) -> CashFlowDirection {
    match raw {
        "OUTFLOW" => CashFlowDirection::Outflow,
        _ => CashFlowDirection::Inflow,
    }
}

fn parse_payment_method(raw: &str) -> PaymentMethod {
    match raw {
        "TRANSFER" => PaymentMethod::Transfer,
        "QRIS" => PaymentMethod::Qris,
        "DEBIT_EDC" => PaymentMethod::DebitEdc,
        _ => PaymentMethod::Cash,
    }
}

fn generate_tx_number(business_date: NaiveDate) -> String {
    let suffix = &Uuid::new_v4().simple().to_string()[..8].to_ascii_uppercase();
    format!("LK-{}-{suffix}", business_date.format("%Y%m%d"))
}

const TX_SELECT_SQL: &str = "
    SELECT t.id,
           t.tx_number,
           t.outlet_id,
           o.name AS outlet_name,
           t.user_id,
           u.user_code,
           u.name AS user_name,
           t.product_id,
           p.code AS product_code,
           p.name AS product_name,
           p.category AS product_category,
           p.cash_flow_direction,
           t.channel,
           t.payment_method,
           t.principal_amount,
           t.profit_amount,
           t.cost_amount,
           t.total_amount,
           t.net_profit,
           t.is_profit_overridden,
           t.provider,
           t.reference_no,
           t.note,
           t.status,
           t.business_date,
           t.created_at,
           t.updated_at
    FROM transactions t
    INNER JOIN outlets o ON o.id = t.outlet_id
    INNER JOIN users u ON u.id = t.user_id
    INNER JOIN products p ON p.id = t.product_id
";

/// API-04: POST /api/v1/transactions — Catat transaksi baru dengan Idempotency-Key (BR-01..06, BR-13).
pub async fn create_transaction_handler(
    State(state): State<AppState>,
    user: AuthUser,
    headers: HeaderMap,
    Json(payload): Json<CreateTransactionRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<TransactionDto>>), AppError> {
    // Rate limit 6.1: maks 60 write/menit/user
    let rl = state.rate_limiter.check(WRITE_POLICY, &user.id.to_string());
    if !rl.allowed {
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    // BR-13: Header Idempotency-Key wajib (anti double-submit jaringan lambat)
    let idempotency_key = headers
        .get("idempotency-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|k| (8..=64).contains(&k.len()))
        .ok_or_else(|| {
            AppError::validation("Header Idempotency-Key wajib diisi (8–64 karakter).", None)
        })?
        .to_string();

    // BR-10: STAFF selalu dipaksa ke gerai sendiri; OWNER wajib memilih outletId
    let outlet_id = match user.role {
        UserRole::Staff => user.outlet_id.ok_or(AppError::Forbidden)?,
        UserRole::Owner => payload.outlet_id.ok_or_else(|| {
            AppError::validation("Owner wajib memilih gerai tujuan transaksi.", None)
        })?,
    };

    let channel = payload.channel.trim().to_ascii_uppercase();
    if !VALID_CHANNELS.contains(&channel.as_str()) {
        return Err(AppError::validation(
            "Kanal transaksi harus EDC_FISIK, BRILINK_MOBILE, atau LAINNYA.",
            None,
        ));
    }
    let payment_method = payload.payment_method.trim().to_ascii_uppercase();
    if !VALID_PAYMENT_METHODS.contains(&payment_method.as_str()) {
        return Err(AppError::validation(
            "Metode pembayaran harus CASH, TRANSFER, QRIS, atau DEBIT_EDC.",
            None,
        ));
    }

    let reference_no = payload
        .reference_no
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref r) = reference_no
        && r.chars().count() > 40
    {
        return Err(AppError::validation(
            "Nomor referensi maksimal 40 karakter.",
            None,
        ));
    }

    let note = payload
        .note
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref n) = note
        && n.chars().count() > 200
    {
        return Err(AppError::validation("Catatan maksimal 200 karakter.", None));
    }

    let pool = state.require_db()?;

    // Cek idempotency terlebih dahulu (BR-13 / TC-008)
    let existing_sql = format!("{TX_SELECT_SQL} WHERE t.idempotency_key = $1 LIMIT 1");
    if let Some(existing) = sqlx::query_as::<_, TransactionDto>(&existing_sql)
        .bind(&idempotency_key)
        .fetch_optional(pool)
        .await?
    {
        user.assert_outlet_access(existing.outlet_id)?;
        return Ok((StatusCode::OK, Json(ApiSuccess { data: existing })));
    }

    // Pastikan outlet aktif
    let outlet_active: Option<bool> =
        sqlx::query_scalar("SELECT is_active FROM outlets WHERE id = $1")
            .bind(outlet_id)
            .fetch_optional(pool)
            .await?;
    if outlet_active != Some(true) {
        return Err(AppError::NotFound(
            "Gerai tidak ditemukan atau sedang nonaktif.".to_string(),
        ));
    }

    // Ambil produk aktif
    let product = sqlx::query_as::<_, ProductLookupRow>(
        "SELECT id, code, default_cost_amount, provider_group, interbank_extra_cost
         FROM products WHERE id = $1 AND is_active = TRUE",
    )
    .bind(payload.product_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| {
        AppError::NotFound("Produk tidak ditemukan atau sedang nonaktif.".to_string())
    })?;

    // Resolve tarif 3 mode otomatis (BR-01: outlet-specific > global)
    let rule_rows = sqlx::query_as::<_, RuleLookupRow>(
        "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                tier_step, tier_fee, interbank_profit_add, is_active
         FROM profit_rules
         WHERE product_id = $1
           AND is_active = TRUE
           AND (outlet_id IS NULL OR outlet_id = $2)",
    )
    .bind(product.id)
    .bind(outlet_id)
    .fetch_all(pool)
    .await?;

    let rules: Vec<ProfitRule> = rule_rows
        .iter()
        .map(|r| ProfitRule {
            id: r.id,
            outlet_id: r.outlet_id,
            product_id: r.product_id,
            calc_mode: parse_calc_mode(&r.calc_mode),
            min_amount: r.min_amount,
            max_amount: r.max_amount,
            profit_amount: r.profit_amount,
            rate_bps: r.rate_bps,
            min_profit: r.min_profit,
            max_profit: r.max_profit,
            rounding_unit: r.rounding_unit,
            tier_step: r.tier_step,
            tier_fee: r.tier_fee,
            interbank_profit_add: r.interbank_profit_add,
            is_active: r.is_active,
        })
        .collect();

    // Provider (bank/e-wallet) menentukan tarif antar bank pada mode TIER_STEP.
    let provider = payload
        .provider
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref p) = provider
        && p.chars().count() > 40
    {
        return Err(AppError::validation(
            "Nama bank / e-wallet maksimal 40 karakter.",
            None,
        ));
    }
    let is_interbank = is_interbank_provider(&product.provider_group, provider.as_deref());

    let default_profit = resolve_profit(
        &rules,
        outlet_id,
        product.id,
        payload.principal_amount,
        is_interbank,
    )
    .map(|(p, _)| p)
    .unwrap_or(0);

    let (chosen_profit, is_overridden) = match payload.profit_amount {
        Some(custom) => (custom, custom != default_profit),
        None => (default_profit, false),
    };
    let default_cost = effective_cost_amount(
        product.default_cost_amount,
        product.interbank_extra_cost,
        is_interbank,
    );
    let cost_amount = payload.cost_amount.unwrap_or(default_cost);

    // Validasi integer murni BR-02, BR-03, BR-04
    let amounts =
        compute_transaction_amounts(payload.principal_amount, chosen_profit, cost_amount)?;
    let now = Utc::now();
    let business_date = business_date_wib(now);
    let tx_number = generate_tx_number(business_date);

    let mut tx = pool.begin().await?;
    let inserted_id: Result<Uuid, sqlx::Error> = sqlx::query_scalar(
        "INSERT INTO transactions (
            tx_number, idempotency_key, outlet_id, user_id, product_id,
            channel, payment_method, principal_amount, profit_amount, cost_amount,
            total_amount, net_profit, is_profit_overridden, reference_no, note,
            status, business_date, provider
         ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15,
            'POSTED', $16, $17
         ) RETURNING id",
    )
    .bind(&tx_number)
    .bind(&idempotency_key)
    .bind(outlet_id)
    .bind(user.id)
    .bind(product.id)
    .bind(&channel)
    .bind(&payment_method)
    .bind(amounts.principal_amount)
    .bind(amounts.profit_amount)
    .bind(amounts.cost_amount)
    .bind(amounts.total_amount)
    .bind(amounts.net_profit)
    .bind(is_overridden)
    .bind(&reference_no)
    .bind(&note)
    .bind(business_date)
    .bind(&provider)
    .fetch_one(&mut *tx)
    .await;

    let new_id = match inserted_id {
        Ok(id) => id,
        Err(err) => {
            // Tangani race condition double-click serentak pada Idempotency-Key (23505)
            if let sqlx::Error::Database(db_err) = &err
                && db_err.code().as_deref() == Some("23505")
                && db_err.constraint() == Some("transactions_idempotency_key_unique")
            {
                let _ = tx.rollback().await;
                if let Some(winner) = sqlx::query_as::<_, TransactionDto>(&existing_sql)
                    .bind(&idempotency_key)
                    .fetch_optional(pool)
                    .await?
                {
                    user.assert_outlet_access(winner.outlet_id)?;
                    return Ok((StatusCode::OK, Json(ApiSuccess { data: winner })));
                }
            }
            return Err(AppError::from(err));
        }
    };

    // BR-01 / TC-006: Catat override keuntungan di audit_logs
    if is_overridden {
        sqlx::query(
            "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
             VALUES ($1, 'TX_PROFIT_OVERRIDDEN', 'transactions', $2, $3, $4)",
        )
        .bind(user.id)
        .bind(new_id)
        .bind(serde_json::json!({ "defaultProfitAmount": default_profit }))
        .bind(serde_json::json!({
            "profitAmount": amounts.profit_amount,
            "productCode": product.code,
            "principalAmount": amounts.principal_amount
        }))
        .execute(&mut *tx)
        .await?;
    }

    let created_sql = format!("{TX_SELECT_SQL} WHERE t.id = $1");
    let created = sqlx::query_as::<_, TransactionDto>(&created_sql)
        .bind(new_id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;

    tracing::info!(
        domain = "order",
        outlet_id = %outlet_id,
        product_code = %product.code,
        channel = %channel,
        payment_method = %payment_method,
        profit_overridden = is_overridden,
        "Transaction posted"
    );

    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// API-05: GET /api/v1/transactions — Filter multi-dimensi + isolasi gerai STAFF (BR-05, BR-10).
pub async fn list_transactions_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListTransactionsQuery>,
) -> Result<Json<ListTransactionsResponse>, AppError> {
    let today = business_date_wib(Utc::now());
    let start_date = q.start_date.unwrap_or(today);
    let end_date = q.end_date.unwrap_or(today);
    validate_date_range(start_date, end_date, None).map_err(|_| AppError::InvalidDateRange)?;

    // BR-10 / TC-016: STAFF selalu dipaksa ke gerai sendiri (abaikan outletId dari client!)
    let effective_outlet = user.effective_outlet_id(q.outlet_id);
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(25).clamp(1, 100);
    let offset = (page - 1) * page_size;
    let search_pattern = q
        .search
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let provider_filter = q
        .provider
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let pool = state.require_db()?;

    let list_sql = format!(
        "{TX_SELECT_SQL}
         WHERE t.business_date >= $1
           AND t.business_date <= $2
           AND ($3::uuid IS NULL OR t.outlet_id = $3)
           AND ($4::uuid IS NULL OR t.product_id = $4)
           AND ($5::text IS NULL OR t.channel = $5)
           AND ($6::text IS NULL OR t.payment_method = $6)
           AND ($7::uuid IS NULL OR t.user_id = $7)
           AND ($8::text IS NULL OR t.status = $8)
           AND (
               $9::text IS NULL
               OR t.tx_number ILIKE $9
               OR COALESCE(t.reference_no, '') ILIKE $9
               OR COALESCE(t.note, '') ILIKE $9
               OR p.name ILIKE $9
               OR COALESCE(t.provider, '') ILIKE $9
               OR o.name ILIKE $9
               OR u.name ILIKE $9
           )
           AND ($10::text IS NULL OR t.provider = $10)
         ORDER BY t.created_at DESC
         LIMIT $11 OFFSET $12"
    );

    let rows = sqlx::query_as::<_, TransactionDto>(&list_sql)
        .bind(start_date)
        .bind(end_date)
        .bind(effective_outlet)
        .bind(q.product_id)
        .bind(q.channel.as_deref())
        .bind(q.payment_method.as_deref())
        .bind(q.user_id)
        .bind(q.status.as_deref())
        .bind(search_pattern.as_deref())
        .bind(provider_filter.as_deref())
        .bind(page_size)
        .bind(offset)
        .fetch_all(pool)
        .await?;

    // Subtotal deterministik sesuai filter aktif — HANYA POSTED di total aktif, PENDING_VOID terpisah (BR-05, BR-08)
    let agg = sqlx::query_as::<_, SummaryAggRow>(
        "SELECT COUNT(*)::bigint AS total_rows,
                COUNT(*) FILTER (WHERE t.status = 'POSTED')::bigint AS posted_count,
                COALESCE(SUM(t.principal_amount) FILTER (WHERE t.status = 'POSTED'), 0)::bigint AS total_principal,
                COALESCE(SUM(t.net_profit) FILTER (WHERE t.status = 'POSTED'), 0)::bigint AS total_profit,
                COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'POSTED'), 0)::bigint AS total_amount,
                COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'POSTED' AND t.payment_method = 'CASH'), 0)::bigint AS total_cash,
                COUNT(*) FILTER (WHERE t.status = 'PENDING_VOID')::bigint AS pending_void_count,
                COALESCE(SUM(t.total_amount) FILTER (WHERE t.status = 'PENDING_VOID'), 0)::bigint AS pending_void_amount
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         INNER JOIN outlets o ON o.id = t.outlet_id
         INNER JOIN users u ON u.id = t.user_id
         WHERE t.business_date >= $1
           AND t.business_date <= $2
           AND ($3::uuid IS NULL OR t.outlet_id = $3)
           AND ($4::uuid IS NULL OR t.product_id = $4)
           AND ($5::text IS NULL OR t.channel = $5)
           AND ($6::text IS NULL OR t.payment_method = $6)
           AND ($7::uuid IS NULL OR t.user_id = $7)
           AND ($8::text IS NULL OR t.status = $8)
           AND (
               $9::text IS NULL
               OR t.tx_number ILIKE $9
               OR COALESCE(t.reference_no, '') ILIKE $9
               OR COALESCE(t.note, '') ILIKE $9
               OR p.name ILIKE $9
               OR COALESCE(t.provider, '') ILIKE $9
               OR o.name ILIKE $9
               OR u.name ILIKE $9
           )
           AND ($10::text IS NULL OR t.provider = $10)",
    )
    .bind(start_date)
    .bind(end_date)
    .bind(effective_outlet)
    .bind(q.product_id)
    .bind(q.channel.as_deref())
    .bind(q.payment_method.as_deref())
    .bind(q.user_id)
    .bind(q.status.as_deref())
    .bind(search_pattern.as_deref())
    .bind(provider_filter.as_deref())
    .fetch_one(pool)
    .await?;

    Ok(Json(ListTransactionsResponse {
        data: rows,
        summary: TransactionListSummary {
            count: agg.posted_count,
            total_principal: agg.total_principal,
            total_profit: agg.total_profit,
            total_amount: agg.total_amount,
            total_cash: agg.total_cash,
            pending_void_count: agg.pending_void_count,
            pending_void_amount: agg.pending_void_amount,
        },
        meta: PageMeta {
            page,
            page_size,
            total: agg.total_rows,
        },
    }))
}

/// API-11: GET /api/v1/kasir/today-summary — Ringkasan harian gerai (BR-05, BR-08, BR-17, BR-18).
pub async fn kasir_today_summary_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<KasirSummaryQuery>,
) -> Result<Json<ApiSuccess<KasirTodaySummaryResponse>>, AppError> {
    let outlet_id = match user.role {
        UserRole::Staff => user.outlet_id.ok_or(AppError::Forbidden)?,
        UserRole::Owner => q.outlet_id.ok_or_else(|| {
            AppError::validation("Parameter outletId wajib diisi untuk akun Owner.", None)
        })?,
    };

    let pool = state.require_db()?;
    let today = business_date_wib(Utc::now());

    let outlet_name: String = sqlx::query_scalar("SELECT name FROM outlets WHERE id = $1")
        .bind(outlet_id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Gerai tidak ditemukan.".to_string()))?;

    let tx_rows = sqlx::query_as::<_, LedgerTxQueryRow>(
        "SELECT t.status, p.cash_flow_direction, t.payment_method,
                t.principal_amount, t.profit_amount, t.cost_amount
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         WHERE t.outlet_id = $1 AND t.business_date = $2",
    )
    .bind(outlet_id)
    .bind(today)
    .fetch_all(pool)
    .await?;

    let exp_rows = sqlx::query_as::<_, LedgerExpenseQueryRow>(
        "SELECT amount FROM expenses
         WHERE outlet_id = $1 AND business_date = $2 AND status = 'ACTIVE'",
    )
    .bind(outlet_id)
    .bind(today)
    .fetch_all(pool)
    .await?;

    let rec_pay_rows = sqlx::query_as::<_, LedgerRecPayQueryRow>(
        "SELECT rp.payment_method, rp.amount
         FROM receivable_payments rp
         INNER JOIN receivables r ON r.id = rp.receivable_id
         WHERE r.outlet_id = $1 AND rp.business_date = $2",
    )
    .bind(outlet_id)
    .bind(today)
    .fetch_all(pool)
    .await?;

    let domain_txs: Vec<TxLedgerRow> = tx_rows
        .iter()
        .map(|r| TxLedgerRow {
            status: parse_tx_status(&r.status),
            direction: parse_direction(&r.cash_flow_direction),
            payment_method: parse_payment_method(&r.payment_method),
            principal_amount: r.principal_amount,
            profit_amount: r.profit_amount,
            cost_amount: r.cost_amount,
        })
        .collect();

    let domain_expenses: Vec<ExpenseLedgerRow> = exp_rows
        .iter()
        .map(|e| ExpenseLedgerRow {
            active: true,
            payment_method: PaymentMethod::Cash,
            amount: e.amount,
        })
        .collect();

    let domain_rec_pays: Vec<ReceivablePaymentRow> = rec_pay_rows
        .iter()
        .map(|rp| ReceivablePaymentRow {
            payment_method: parse_payment_method(&rp.payment_method),
            amount: rp.amount,
        })
        .collect();

    let ledger = summarize_ledger(&domain_txs, &domain_expenses, &domain_rec_pays);

    let open_rec = sqlx::query_as::<_, OpenReceivableAggRow>(
        "SELECT COUNT(*)::bigint AS open_count,
                COALESCE(SUM(amount - paid_amount), 0)::bigint AS remaining_total
         FROM receivables
         WHERE outlet_id = $1 AND status IN ('OPEN', 'PARTIAL')",
    )
    .bind(outlet_id)
    .fetch_one(pool)
    .await?;

    let last_template = sqlx::query_as::<_, LastTxTemplateDto>(
        "SELECT t.product_id, p.name AS product_name, t.channel, t.payment_method,
                t.provider, t.principal_amount
         FROM transactions t
         INNER JOIN products p ON p.id = t.product_id
         WHERE t.outlet_id = $1 AND t.business_date = $2 AND t.status = 'POSTED'
         ORDER BY t.created_at DESC
         LIMIT 1",
    )
    .bind(outlet_id)
    .bind(today)
    .fetch_optional(pool)
    .await?;

    Ok(Json(ApiSuccess {
        data: KasirTodaySummaryResponse {
            outlet_id,
            outlet_name,
            business_date: today,
            ledger,
            open_receivable_count: open_rec.open_count,
            open_receivable_remaining: open_rec.remaining_total,
            last_posted_tx_template: last_template,
        },
    }))
}
