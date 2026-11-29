use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::{AuthUser, OwnerUser};
use crate::domain::lifecycle::{ExpenseStatus, UserRole, transition_void_expense};
use crate::domain::money::{MAX_PRINCIPAL_RP, MIN_EXPENSE_RP};
use crate::domain::time::{business_date_wib, validate_date_range};
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::WRITE_POLICY;
use crate::state::AppState;

const VALID_EXPENSE_CATEGORIES: &[&str] = &[
    "KERTAS_STRUK",
    "LISTRIK_AIR",
    "INTERNET",
    "GAJI",
    "SEWA",
    "KONSUMSI",
    "TRANSPORT",
    "LAINNYA",
];

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseDto {
    pub id: Uuid,
    pub outlet_id: Option<Uuid>,
    pub outlet_name: Option<String>,
    pub category: String,
    pub amount: i64,
    pub note: String,
    pub receipt_key: Option<String>,
    pub status: String,
    pub void_reason: Option<String>,
    pub voided_by: Option<Uuid>,
    pub voided_at: Option<DateTime<Utc>>,
    pub business_date: NaiveDate,
    pub created_by: Uuid,
    pub created_by_name: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListExpensesQuery {
    pub outlet_id: Option<Uuid>,
    /// Khusus Owner: "CENTRAL" menampilkan pengeluaran Pusat (`outlet_id IS NULL`)
    pub scope: Option<String>,
    pub category: Option<String>,
    pub status: Option<String>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListExpensesResponse {
    pub data: Vec<ExpenseDto>,
    pub total_active_amount: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateExpenseRequest {
    pub outlet_id: Option<Uuid>,
    pub category: String,
    pub amount: i64,
    pub note: String,
    pub receipt_key: Option<String>,
    pub business_date: Option<NaiveDate>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidExpenseRequest {
    pub reason: String,
}

#[derive(sqlx::FromRow)]
struct LockedExpenseRow {
    id: Uuid,
    status: String,
    amount: i64,
}

const EXPENSE_SELECT_SQL: &str = "
    SELECT e.id,
           e.outlet_id,
           o.name AS outlet_name,
           e.category,
           e.amount,
           e.note,
           e.receipt_key,
           e.status,
           e.void_reason,
           e.voided_by,
           e.voided_at,
           e.business_date,
           e.created_by,
           u.name AS created_by_name,
           e.created_at
    FROM expenses e
    LEFT JOIN outlets o ON o.id = e.outlet_id
    INNER JOIN users u ON u.id = e.created_by
";

/// API-09: GET /api/v1/expenses — STAFF hanya gerainya sendiri (tidak melihat pengeluaran Pusat!).
pub async fn list_expenses_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListExpensesQuery>,
) -> Result<Json<ListExpensesResponse>, AppError> {
    let today = business_date_wib(Utc::now());
    let start_date = q.start_date.unwrap_or(today);
    let end_date = q.end_date.unwrap_or(today);
    validate_date_range(start_date, end_date, None).map_err(|_| AppError::InvalidDateRange)?;

    let pool = state.require_db()?;

    let rows = match user.role {
        UserRole::Staff => {
            let staff_outlet = user.outlet_id.ok_or(AppError::Forbidden)?;
            let sql = format!(
                "{EXPENSE_SELECT_SQL}
                 WHERE e.outlet_id = $1
                   AND e.business_date >= $2
                   AND e.business_date <= $3
                   AND ($4::text IS NULL OR e.category = $4)
                   AND ($5::text IS NULL OR e.status = $5)
                 ORDER BY e.created_at DESC
                 LIMIT 200"
            );
            sqlx::query_as::<_, ExpenseDto>(&sql)
                .bind(staff_outlet)
                .bind(start_date)
                .bind(end_date)
                .bind(q.category.as_deref())
                .bind(q.status.as_deref())
                .fetch_all(pool)
                .await?
        }
        UserRole::Owner => {
            let central_only = q
                .scope
                .as_deref()
                .is_some_and(|s| s.eq_ignore_ascii_case("CENTRAL"));
            let sql = format!(
                "{EXPENSE_SELECT_SQL}
                 WHERE e.business_date >= $1
                   AND e.business_date <= $2
                   AND (
                       ($3::boolean = TRUE AND e.outlet_id IS NULL)
                       OR ($3::boolean = FALSE AND ($4::uuid IS NULL OR e.outlet_id = $4))
                   )
                   AND ($5::text IS NULL OR e.category = $5)
                   AND ($6::text IS NULL OR e.status = $6)
                 ORDER BY e.created_at DESC
                 LIMIT 200"
            );
            sqlx::query_as::<_, ExpenseDto>(&sql)
                .bind(start_date)
                .bind(end_date)
                .bind(central_only)
                .bind(q.outlet_id)
                .bind(q.category.as_deref())
                .bind(q.status.as_deref())
                .fetch_all(pool)
                .await?
        }
    };

    let total_active_amount: i64 = rows
        .iter()
        .filter(|e| e.status == "ACTIVE")
        .map(|e| e.amount)
        .sum();

    Ok(Json(ListExpensesResponse {
        data: rows,
        total_active_amount,
    }))
}

/// API-09: POST /api/v1/expenses — Catat pengeluaran kios (STAFF) atau gerai/PUSAT (OWNER) (BR-11).
pub async fn create_expense_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<CreateExpenseRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<ExpenseDto>>), AppError> {
    let rl = state.rate_limiter.check(WRITE_POLICY, &user.id.to_string());
    if !rl.allowed {
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    let outlet_id = match user.role {
        UserRole::Staff => Some(user.outlet_id.ok_or(AppError::Forbidden)?),
        UserRole::Owner => payload.outlet_id, // None = Pengeluaran Pusat
    };

    let category = payload.category.trim().to_ascii_uppercase();
    if !VALID_EXPENSE_CATEGORIES.contains(&category.as_str()) {
        return Err(AppError::validation(
            "Kategori pengeluaran tidak valid.",
            None,
        ));
    }
    if !(MIN_EXPENSE_RP..=MAX_PRINCIPAL_RP).contains(&payload.amount) {
        return Err(AppError::validation(
            "Nominal pengeluaran minimal Rp500 dan maksimal Rp500.000.000.",
            Some("CP-006"),
        ));
    }
    let note = payload.note.trim().to_string();
    if !(2..=200).contains(&note.chars().count()) {
        return Err(AppError::validation(
            "Keterangan pengeluaran wajib diisi (2–200 karakter).",
            None,
        ));
    }

    let receipt_key = payload
        .receipt_key
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let business_date = payload
        .business_date
        .unwrap_or_else(|| business_date_wib(Utc::now()));

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let new_id: Uuid = sqlx::query_scalar(
        "INSERT INTO expenses (outlet_id, category, amount, note, receipt_key, status, business_date, created_by)
         VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7)
         RETURNING id",
    )
    .bind(outlet_id)
    .bind(&category)
    .bind(payload.amount)
    .bind(&note)
    .bind(&receipt_key)
    .bind(business_date)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'EXPENSE_CREATED', 'expenses', $2, $3)",
    )
    .bind(user.id)
    .bind(new_id)
    .bind(serde_json::json!({
        "outletId": outlet_id,
        "category": category,
        "amount": payload.amount,
        "businessDate": business_date
    }))
    .execute(&mut *tx)
    .await?;

    let fetch_sql = format!("{EXPENSE_SELECT_SQL} WHERE e.id = $1");
    let created = sqlx::query_as::<_, ExpenseDto>(&fetch_sql)
        .bind(new_id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// API-09: POST /api/v1/expenses/{id}/void — OWNER ONLY (BR-11, anti-hard-delete).
pub async fn void_expense_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<VoidExpenseRequest>,
) -> Result<Json<ApiSuccess<ExpenseDto>>, AppError> {
    let reason = payload.reason.trim().to_string();
    if reason.chars().count() < 5 {
        return Err(AppError::InvalidReason);
    }
    if reason.chars().count() > 300 {
        return Err(AppError::validation(
            "Alasan pembatalan maksimal 300 karakter.",
            None,
        ));
    }

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let locked = sqlx::query_as::<_, LockedExpenseRow>(
        "SELECT id, status, amount FROM expenses WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Pengeluaran tidak ditemukan.".to_string()))?;

    let current = if locked.status == "VOIDED" {
        ExpenseStatus::Voided
    } else {
        ExpenseStatus::Active
    };
    transition_void_expense(owner.role, current)?;

    sqlx::query(
        "UPDATE expenses
         SET status = 'VOIDED',
             void_reason = $1,
             voided_by = $2,
             voided_at = NOW()
         WHERE id = $3",
    )
    .bind(&reason)
    .bind(owner.id)
    .bind(locked.id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'EXPENSE_VOIDED', 'expenses', $2, $3, $4)",
    )
    .bind(owner.id)
    .bind(locked.id)
    .bind(serde_json::json!({ "status": "ACTIVE", "amount": locked.amount }))
    .bind(serde_json::json!({ "status": "VOIDED", "voidReason": reason }))
    .execute(&mut *tx)
    .await?;

    let fetch_sql = format!("{EXPENSE_SELECT_SQL} WHERE e.id = $1");
    let updated = sqlx::query_as::<_, ExpenseDto>(&fetch_sql)
        .bind(locked.id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}
