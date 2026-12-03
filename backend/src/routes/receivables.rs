use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::{AuthUser, OwnerUser};
use crate::domain::lifecycle::{
    ReceivableStatus, ReceivableType, UserRole, transition_receivable_payment,
    transition_receivable_write_off,
};
use crate::domain::money::{MAX_PRINCIPAL_RP, MIN_PRINCIPAL_RP};
use crate::domain::time::business_date_wib;
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::WRITE_POLICY;
use crate::state::AppState;

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ReceivableDto {
    pub id: Uuid,
    pub outlet_id: Uuid,
    pub outlet_name: String,
    pub source_transaction_id: Option<Uuid>,
    pub source_tx_number: Option<String>,
    #[sqlx(rename = "type")]
    #[serde(rename = "type")]
    pub receivable_type: String,
    pub party_name: String,
    pub amount: i64,
    pub paid_amount: i64,
    pub remaining_amount: i64,
    pub status: String,
    pub note: String,
    pub due_date: Option<NaiveDate>,
    pub business_date: NaiveDate,
    pub created_by: Uuid,
    pub created_by_name: String,
    pub resolved_by: Option<Uuid>,
    pub resolved_at: Option<DateTime<Utc>>,
    pub write_off_expense_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceivablesSummary {
    pub open_count: i64,
    pub partial_count: i64,
    pub total_outstanding: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListReceivablesResponse {
    pub data: Vec<ReceivableDto>,
    pub summary: ReceivablesSummary,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListReceivablesQuery {
    pub outlet_id: Option<Uuid>,
    #[serde(rename = "type")]
    pub receivable_type: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateReceivableRequest {
    pub outlet_id: Option<Uuid>,
    pub source_transaction_id: Option<Uuid>,
    #[serde(rename = "type")]
    pub receivable_type: ReceivableType,
    pub party_name: String,
    pub amount: i64,
    pub note: String,
    pub due_date: Option<NaiveDate>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordPaymentRequest {
    pub amount: i64,
    pub payment_method: String,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteOffRequest {
    pub reason: String,
}

#[derive(sqlx::FromRow)]
struct LockedReceivableRow {
    id: Uuid,
    outlet_id: Uuid,
    #[sqlx(rename = "type")]
    receivable_type: String,
    party_name: String,
    amount: i64,
    paid_amount: i64,
    status: String,
}

fn receivable_type_to_db(t: ReceivableType) -> &'static str {
    match t {
        ReceivableType::Kasbon => "KASBON",
        ReceivableType::SalahTf => "SALAH_TF",
        ReceivableType::DanaTalangan => "DANA_TALANGAN",
    }
}

fn parse_receivable_status(raw: &str) -> ReceivableStatus {
    match raw {
        "PARTIAL" => ReceivableStatus::Partial,
        "SETTLED" => ReceivableStatus::Settled,
        "WRITTEN_OFF" => ReceivableStatus::WrittenOff,
        _ => ReceivableStatus::Open,
    }
}

fn receivable_status_to_db(s: ReceivableStatus) -> &'static str {
    match s {
        ReceivableStatus::Open => "OPEN",
        ReceivableStatus::Partial => "PARTIAL",
        ReceivableStatus::Settled => "SETTLED",
        ReceivableStatus::WrittenOff => "WRITTEN_OFF",
    }
}

const REC_SELECT_SQL: &str = "
    SELECT r.id,
           r.outlet_id,
           o.name AS outlet_name,
           r.source_transaction_id,
           t.tx_number AS source_tx_number,
           r.type,
           r.party_name,
           r.amount,
           r.paid_amount,
           (r.amount - r.paid_amount)::bigint AS remaining_amount,
           r.status,
           r.note,
           r.due_date,
           r.business_date,
           r.created_by,
           u.name AS created_by_name,
           r.resolved_by,
           r.resolved_at,
           r.write_off_expense_id,
           r.created_at,
           r.updated_at
    FROM receivables r
    INNER JOIN outlets o ON o.id = r.outlet_id
    INNER JOIN users u ON u.id = r.created_by
    LEFT JOIN transactions t ON t.id = r.source_transaction_id
";

/// BR-17: GET /api/v1/receivables — Daftar Uang Belum Kembali (Kasbon, Salah TF, Dana Talangan).
pub async fn list_receivables_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListReceivablesQuery>,
) -> Result<Json<ListReceivablesResponse>, AppError> {
    let effective_outlet = user.effective_outlet_id(q.outlet_id);
    let pool = state.require_db()?;

    let sql = format!(
        "{REC_SELECT_SQL}
         WHERE ($1::uuid IS NULL OR r.outlet_id = $1)
           AND ($2::text IS NULL OR r.type = $2)
           AND ($3::text IS NULL OR r.status = $3)
         ORDER BY CASE WHEN r.status IN ('OPEN', 'PARTIAL') THEN 0 ELSE 1 END, r.created_at DESC
         LIMIT 200"
    );

    let rows = sqlx::query_as::<_, ReceivableDto>(&sql)
        .bind(effective_outlet)
        .bind(q.receivable_type.as_deref())
        .bind(q.status.as_deref())
        .fetch_all(pool)
        .await?;

    let mut open_count = 0_i64;
    let mut partial_count = 0_i64;
    let mut total_outstanding = 0_i64;
    for r in &rows {
        if r.status == "OPEN" {
            open_count += 1;
            total_outstanding += r.remaining_amount;
        } else if r.status == "PARTIAL" {
            partial_count += 1;
            total_outstanding += r.remaining_amount;
        }
    }

    Ok(Json(ListReceivablesResponse {
        data: rows,
        summary: ReceivablesSummary {
            open_count,
            partial_count,
            total_outstanding,
        },
    }))
}

/// BR-17: POST /api/v1/receivables — Catat Kasbon, Salah TF (opsional tautkan transaksi lama), atau Dana Talangan.
pub async fn create_receivable_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<CreateReceivableRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<ReceivableDto>>), AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(WRITE_POLICY, &user.id.to_string())?;
    let outlet_id = match user.role {
        UserRole::Staff => user.outlet_id.ok_or(AppError::Forbidden)?,
        UserRole::Owner => payload.outlet_id.ok_or_else(|| {
            AppError::validation("Owner wajib memilih gerai untuk catatan ini.", None)
        })?,
    };

    let party_name = payload.party_name.trim().to_string();
    let note = payload.note.trim().to_string();
    if !(2..=100).contains(&party_name.chars().count()) {
        return Err(AppError::validation(
            "Nama pelanggan atau pihak terkait wajib 2–100 karakter.",
            None,
        ));
    }
    if !(MIN_PRINCIPAL_RP..=MAX_PRINCIPAL_RP).contains(&payload.amount) {
        return Err(AppError::validation(
            "Nominal minimal Rp1.000 dan tidak boleh kosong.",
            Some("CP-006"),
        ));
    }
    if !(5..=300).contains(&note.chars().count()) {
        return Err(AppError::validation(
            "Catatan wajib diisi minimal 5 karakter.",
            None,
        ));
    }

    let pool = state.require_db()?;

    // Jika ditautkan ke transaksi lama (misal Salah TF yang baru disadari belakangan), pastikan milik gerai yang sama
    if let Some(src_tx_id) = payload.source_transaction_id {
        let tx_outlet: Option<Uuid> =
            sqlx::query_scalar("SELECT outlet_id FROM transactions WHERE id = $1")
                .bind(src_tx_id)
                .fetch_optional(pool)
                .await?;
        let Some(src_outlet) = tx_outlet else {
            return Err(AppError::NotFound(
                "Transaksi sumber tidak ditemukan.".to_string(),
            ));
        };
        if src_outlet != outlet_id {
            return Err(AppError::Forbidden);
        }
    }

    let business_date = business_date_wib(Utc::now());
    let mut tx = pool.begin().await?;

    let new_id: Uuid = sqlx::query_scalar(
        "INSERT INTO receivables
            (outlet_id, source_transaction_id, type, party_name, amount, paid_amount, status, note, due_date, business_date, created_by)
         VALUES ($1, $2, $3, $4, $5, 0, 'OPEN', $6, $7, $8, $9)
         RETURNING id",
    )
    .bind(outlet_id)
    .bind(payload.source_transaction_id)
    .bind(receivable_type_to_db(payload.receivable_type))
    .bind(&party_name)
    .bind(payload.amount)
    .bind(&note)
    .bind(payload.due_date)
    .bind(business_date)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'RECEIVABLE_CREATED', 'receivables', $2, $3)",
    )
    .bind(user.id)
    .bind(new_id)
    .bind(serde_json::json!({
        "type": receivable_type_to_db(payload.receivable_type),
        "outletId": outlet_id,
        "amount": payload.amount,
        "sourceTransactionId": payload.source_transaction_id
    }))
    .execute(&mut *tx)
    .await?;

    let fetch_sql = format!("{REC_SELECT_SQL} WHERE r.id = $1");
    let created = sqlx::query_as::<_, ReceivableDto>(&fetch_sql)
        .bind(new_id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// BR-17: POST /api/v1/receivables/{id}/payments — Catat cicilan atau pelunasan.
pub async fn record_receivable_payment_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<RecordPaymentRequest>,
) -> Result<Json<ApiSuccess<ReceivableDto>>, AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(WRITE_POLICY, &user.id.to_string())?;
    let method = payload.payment_method.trim().to_ascii_uppercase();
    if !matches!(method.as_str(), "CASH" | "TRANSFER" | "QRIS") {
        return Err(AppError::validation(
            "Metode pelunasan harus CASH, TRANSFER, atau QRIS.",
            None,
        ));
    }
    if payload.amount < MIN_PRINCIPAL_RP {
        return Err(AppError::validation(
            "Nominal pelunasan minimal Rp1.000.",
            Some("CP-006"),
        ));
    }
    let note = payload
        .note
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let locked = sqlx::query_as::<_, LockedReceivableRow>(
        "SELECT id, outlet_id, type, party_name, amount, paid_amount, status
         FROM receivables
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Catatan uang belum kembali tidak ditemukan.".to_string()))?;

    user.assert_outlet_access(locked.outlet_id)?;

    let current = parse_receivable_status(&locked.status);
    let (next_status, new_paid) =
        transition_receivable_payment(current, locked.amount, locked.paid_amount, payload.amount)?;

    let now = Utc::now();
    let business_date = business_date_wib(now);

    sqlx::query(
        "INSERT INTO receivable_payments (receivable_id, amount, payment_method, note, business_date, received_by)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(locked.id)
    .bind(payload.amount)
    .bind(&method)
    .bind(&note)
    .bind(business_date)
    .bind(user.id)
    .execute(&mut *tx)
    .await?;

    let (resolved_by, resolved_at) = if next_status == ReceivableStatus::Settled {
        (Some(user.id), Some(now))
    } else {
        (None, None)
    };

    sqlx::query(
        "UPDATE receivables
         SET paid_amount = $1,
             status = $2,
             resolved_by = $3,
             resolved_at = $4,
             updated_at = NOW()
         WHERE id = $5",
    )
    .bind(new_paid)
    .bind(receivable_status_to_db(next_status))
    .bind(resolved_by)
    .bind(resolved_at)
    .bind(locked.id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'RECEIVABLE_PAYMENT_RECORDED', 'receivables', $2, $3, $4)",
    )
    .bind(user.id)
    .bind(locked.id)
    .bind(serde_json::json!({ "paidAmount": locked.paid_amount, "status": locked.status }))
    .bind(serde_json::json!({
        "paymentAmount": payload.amount,
        "paymentMethod": method,
        "paidAmount": new_paid,
        "status": receivable_status_to_db(next_status)
    }))
    .execute(&mut *tx)
    .await?;

    let fetch_sql = format!("{REC_SELECT_SQL} WHERE r.id = $1");
    let updated = sqlx::query_as::<_, ReceivableDto>(&fetch_sql)
        .bind(locked.id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}

/// BR-17: POST /api/v1/receivables/{id}/write-off — OWNER ONLY.
/// Mengubah sisa uang tak kembali menjadi kerugian (otomatis catat expense ACTIVE agar P&L akurat).
pub async fn write_off_receivable_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<WriteOffRequest>,
) -> Result<Json<ApiSuccess<ReceivableDto>>, AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(WRITE_POLICY, &owner.id.to_string())?;
    let reason = payload.reason.trim().to_string();
    if reason.chars().count() < 5 {
        return Err(AppError::validation(
            "Alasan penghapusan wajib diisi minimal 5 karakter.",
            None,
        ));
    }

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let locked = sqlx::query_as::<_, LockedReceivableRow>(
        "SELECT id, outlet_id, type, party_name, amount, paid_amount, status
         FROM receivables
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Catatan uang belum kembali tidak ditemukan.".to_string()))?;

    let current = parse_receivable_status(&locked.status);
    let next_status = transition_receivable_write_off(owner.role, current)?;
    let remaining = locked.amount - locked.paid_amount;

    let now = Utc::now();
    let business_date = business_date_wib(now);
    let expense_note: String = format!(
        "Kerugian {} ({}): {}",
        locked.receivable_type, locked.party_name, reason
    )
    .chars()
    .take(200)
    .collect();

    let expense_id: Uuid = sqlx::query_scalar(
        "INSERT INTO expenses (outlet_id, category, amount, note, status, business_date, created_by)
         VALUES ($1, 'LAINNYA', $2, $3, 'ACTIVE', $4, $5)
         RETURNING id",
    )
    .bind(locked.outlet_id)
    .bind(remaining)
    .bind(&expense_note)
    .bind(business_date)
    .bind(owner.id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE receivables
         SET status = $1,
             resolved_by = $2,
             resolved_at = $3,
             write_off_expense_id = $4,
             updated_at = NOW()
         WHERE id = $5",
    )
    .bind(receivable_status_to_db(next_status))
    .bind(owner.id)
    .bind(now)
    .bind(expense_id)
    .bind(locked.id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'RECEIVABLE_WRITTEN_OFF', 'receivables', $2, $3, $4)",
    )
    .bind(owner.id)
    .bind(locked.id)
    .bind(serde_json::json!({ "status": locked.status, "remainingAmount": remaining }))
    .bind(serde_json::json!({
        "status": "WRITTEN_OFF",
        "writeOffExpenseId": expense_id,
        "reason": reason
    }))
    .execute(&mut *tx)
    .await?;

    let fetch_sql = format!("{REC_SELECT_SQL} WHERE r.id = $1");
    let updated = sqlx::query_as::<_, ReceivableDto>(&fetch_sql)
        .bind(locked.id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}
