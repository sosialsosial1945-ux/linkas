use axum::Json;
use axum::extract::{Path, Query, State};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::{AuthUser, OwnerUser};
use crate::domain::lifecycle::{
    TxStatus, UserRole, VoidDecision, transition_decide_void, transition_owner_direct_void,
    transition_request_void,
};
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::WRITE_POLICY;
use crate::routes::transactions::PageMeta;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestVoidPayload {
    pub reason: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestVoidResponse {
    pub transaction_id: Uuid,
    pub status: TxStatus,
    pub void_request_id: Uuid,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidDecisionPayload {
    pub decision: VoidDecision,
    pub owner_note: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidDecisionResponse {
    pub void_request_id: Uuid,
    pub transaction_id: Uuid,
    pub new_transaction_status: TxStatus,
    pub reviewed_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListVoidRequestsQuery {
    pub status: Option<String>,
    pub outlet_id: Option<Uuid>,
    pub start_date: Option<NaiveDate>,
    pub end_date: Option<NaiveDate>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct VoidRequestDetailDto {
    pub id: Uuid,
    pub transaction_id: Uuid,
    pub tx_number: String,
    pub outlet_id: Uuid,
    pub outlet_name: String,
    pub product_name: String,
    /// Bank / e-wallet pilihan kasir (untuk judul "Transfer BCA").
    pub provider: Option<String>,
    pub channel: String,
    pub payment_method: String,
    pub principal_amount: i64,
    pub profit_amount: i64,
    pub total_amount: i64,
    pub net_profit: i64,
    pub tx_status: String,
    pub business_date: NaiveDate,
    pub requested_by: Uuid,
    pub requested_by_code: String,
    pub requested_by_name: String,
    pub reason: String,
    pub status: String,
    pub reviewed_by: Option<Uuid>,
    pub reviewed_by_name: Option<String>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub owner_note: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidRequestCounts {
    pub pending_count: i64,
    pub voided_count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListVoidRequestsResponse {
    pub data: Vec<VoidRequestDetailDto>,
    pub counts: VoidRequestCounts,
    pub meta: PageMeta,
}

#[derive(sqlx::FromRow)]
struct LockedTxRow {
    id: Uuid,
    outlet_id: Uuid,
    status: String,
    total_amount: i64,
}

#[derive(sqlx::FromRow)]
struct LockedVoidRow {
    id: Uuid,
    transaction_id: Uuid,
    outlet_id: Uuid,
    status: String,
    tx_status: String,
}

#[derive(sqlx::FromRow)]
struct VoidCountsRow {
    total_rows: i64,
    pending_count: i64,
    voided_count: i64,
}

fn parse_tx_status(raw: &str) -> TxStatus {
    match raw {
        "PENDING_VOID" => TxStatus::PendingVoid,
        "VOIDED" => TxStatus::Voided,
        _ => TxStatus::Posted,
    }
}

fn tx_status_to_db(status: TxStatus) -> &'static str {
    match status {
        TxStatus::Posted => "POSTED",
        TxStatus::PendingVoid => "PENDING_VOID",
        TxStatus::Voided => "VOIDED",
    }
}

/// API-06: POST /api/v1/transactions/{id}/request-void
/// - STAFF (gerai sendiri): `POSTED -> PENDING_VOID` (Hold Cash segera per BR-08).
/// - OWNER: langsung `POSTED -> VOIDED` + buat baris `void_requests (APPROVED)` permanen.
pub async fn request_void_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Path(tx_id): Path<Uuid>,
    Json(payload): Json<RequestVoidPayload>,
) -> Result<Json<ApiSuccess<RequestVoidResponse>>, AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(WRITE_POLICY, &user.id.to_string())?;
    let reason = payload.reason.trim().to_string();
    if reason.chars().count() > 300 {
        return Err(AppError::validation(
            "Alasan pembatalan maksimal 300 karakter.",
            None,
        ));
    }

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let locked = sqlx::query_as::<_, LockedTxRow>(
        "SELECT id, outlet_id, status, total_amount
         FROM transactions
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(tx_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Transaksi tidak ditemukan.".to_string()))?;

    // BR-10: STAFF hanya boleh mengajukan batal untuk transaksi gerainya sendiri
    user.assert_outlet_access(locked.outlet_id)?;

    let current_status = parse_tx_status(&locked.status);
    let next_status = match user.role {
        UserRole::Staff => transition_request_void(current_status, &reason)?,
        UserRole::Owner => transition_owner_direct_void(user.role, current_status, &reason)?,
    };

    sqlx::query("UPDATE transactions SET status = $1, updated_at = NOW() WHERE id = $2")
        .bind(tx_status_to_db(next_status))
        .bind(locked.id)
        .execute(&mut *tx)
        .await?;

    let void_request_id: Uuid = match user.role {
        UserRole::Staff => {
            sqlx::query_scalar(
                "INSERT INTO void_requests (transaction_id, outlet_id, requested_by, reason, status)
                 VALUES ($1, $2, $3, $4, 'PENDING')
                 RETURNING id",
            )
            .bind(locked.id)
            .bind(locked.outlet_id)
            .bind(user.id)
            .bind(&reason)
            .fetch_one(&mut *tx)
            .await?
        }
        UserRole::Owner => {
            sqlx::query_scalar(
                "INSERT INTO void_requests
                    (transaction_id, outlet_id, requested_by, reason, status, reviewed_by, reviewed_at, owner_note)
                 VALUES ($1, $2, $3, $4, 'APPROVED', $3, NOW(), 'Dibatalkan langsung oleh Owner')
                 RETURNING id",
            )
            .bind(locked.id)
            .bind(locked.outlet_id)
            .bind(user.id)
            .bind(&reason)
            .fetch_one(&mut *tx)
            .await?
        }
    };

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, $2, 'transactions', $3, $4, $5)",
    )
    .bind(user.id)
    .bind(if next_status == TxStatus::Voided {
        "TX_VOIDED_DIRECT_OWNER"
    } else {
        "TX_VOID_REQUESTED"
    })
    .bind(locked.id)
    .bind(serde_json::json!({ "status": locked.status }))
    .bind(serde_json::json!({
        "status": tx_status_to_db(next_status),
        "voidRequestId": void_request_id,
        "heldAmount": locked.total_amount,
        "reason": reason
    }))
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    tracing::info!(
        domain = "payment",
        transaction_id = %locked.id,
        outlet_id = %locked.outlet_id,
        from_status = %locked.status,
        to_status = tx_status_to_db(next_status),
        "Transaction void requested/applied"
    );

    Ok(Json(ApiSuccess {
        data: RequestVoidResponse {
            transaction_id: locked.id,
            status: next_status,
            void_request_id,
        },
    }))
}

/// API-07: POST /api/v1/void-requests/{id}/decision — OWNER ONLY (BR-08, BR-09, BR-10).
pub async fn decide_void_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(void_id): Path<Uuid>,
    Json(payload): Json<VoidDecisionPayload>,
) -> Result<Json<ApiSuccess<VoidDecisionResponse>>, AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(WRITE_POLICY, &owner.id.to_string())?;
    let owner_note = payload
        .owner_note
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref note) = owner_note
        && note.chars().count() > 300
    {
        return Err(AppError::validation(
            "Catatan Owner maksimal 300 karakter.",
            None,
        ));
    }

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let locked = sqlx::query_as::<_, LockedVoidRow>(
        "SELECT vr.id, vr.transaction_id, vr.outlet_id, vr.status, t.status AS tx_status
         FROM void_requests vr
         INNER JOIN transactions t ON t.id = vr.transaction_id
         WHERE vr.id = $1
         FOR UPDATE OF vr, t",
    )
    .bind(void_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Pengajuan pembatalan tidak ditemukan.".to_string()))?;

    if locked.status != "PENDING" {
        return Err(AppError::ImmutableStatus);
    }

    let current_tx_status = parse_tx_status(&locked.tx_status);
    let next_tx_status = transition_decide_void(owner.role, current_tx_status, payload.decision)?;
    let next_vr_status = match payload.decision {
        VoidDecision::Approve => "APPROVED",
        VoidDecision::Reject => "REJECTED",
    };

    let reviewed_at = Utc::now();

    sqlx::query(
        "UPDATE void_requests
         SET status = $1, reviewed_by = $2, reviewed_at = $3, owner_note = $4
         WHERE id = $5",
    )
    .bind(next_vr_status)
    .bind(owner.id)
    .bind(reviewed_at)
    .bind(&owner_note)
    .bind(locked.id)
    .execute(&mut *tx)
    .await?;

    sqlx::query("UPDATE transactions SET status = $1, updated_at = NOW() WHERE id = $2")
        .bind(tx_status_to_db(next_tx_status))
        .bind(locked.transaction_id)
        .execute(&mut *tx)
        .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, $2, 'void_requests', $3, $4, $5)",
    )
    .bind(owner.id)
    .bind(if payload.decision == VoidDecision::Approve {
        "VOID_APPROVED"
    } else {
        "VOID_REJECTED"
    })
    .bind(locked.id)
    .bind(serde_json::json!({ "txStatus": locked.tx_status, "voidStatus": locked.status }))
    .bind(serde_json::json!({
        "txStatus": tx_status_to_db(next_tx_status),
        "voidStatus": next_vr_status,
        "ownerNote": owner_note
    }))
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    tracing::info!(
        domain = "payment",
        void_request_id = %locked.id,
        transaction_id = %locked.transaction_id,
        outlet_id = %locked.outlet_id,
        decision = next_vr_status,
        new_tx_status = tx_status_to_db(next_tx_status),
        "Void request decided by OWNER"
    );

    Ok(Json(ApiSuccess {
        data: VoidDecisionResponse {
            void_request_id: locked.id,
            transaction_id: locked.transaction_id,
            new_transaction_status: next_tx_status,
            reviewed_at,
        },
    }))
}

/// API-08: GET /api/v1/void-requests — Antrean approval & arsip permanen dibatalkan.
pub async fn list_void_requests_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListVoidRequestsQuery>,
) -> Result<Json<ListVoidRequestsResponse>, AppError> {
    let effective_outlet = user.effective_outlet_id(q.outlet_id);
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(25).clamp(1, 100);
    let offset = (page - 1) * page_size;
    let pool = state.require_db()?;

    let rows = sqlx::query_as::<_, VoidRequestDetailDto>(
        "SELECT vr.id,
                vr.transaction_id,
                t.tx_number,
                vr.outlet_id,
                o.name AS outlet_name,
                p.name AS product_name,
                t.provider,
                t.channel,
                t.payment_method,
                t.principal_amount,
                t.profit_amount,
                t.total_amount,
                t.net_profit,
                t.status AS tx_status,
                t.business_date,
                vr.requested_by,
                req.user_code AS requested_by_code,
                req.name AS requested_by_name,
                vr.reason,
                vr.status,
                vr.reviewed_by,
                rev.name AS reviewed_by_name,
                vr.reviewed_at,
                vr.owner_note,
                vr.created_at
         FROM void_requests vr
         INNER JOIN transactions t ON t.id = vr.transaction_id
         INNER JOIN outlets o ON o.id = vr.outlet_id
         INNER JOIN products p ON p.id = t.product_id
         INNER JOIN users req ON req.id = vr.requested_by
         LEFT JOIN users rev ON rev.id = vr.reviewed_by
         WHERE ($1::uuid IS NULL OR vr.outlet_id = $1)
           AND ($2::text IS NULL OR vr.status = $2)
           AND ($3::date IS NULL OR t.business_date >= $3)
           AND ($4::date IS NULL OR t.business_date <= $4)
         ORDER BY CASE WHEN vr.status = 'PENDING' THEN 0 ELSE 1 END, vr.created_at DESC
         LIMIT $5 OFFSET $6",
    )
    .bind(effective_outlet)
    .bind(q.status.as_deref())
    .bind(q.start_date)
    .bind(q.end_date)
    .bind(page_size)
    .bind(offset)
    .fetch_all(pool)
    .await?;

    let counts = sqlx::query_as::<_, VoidCountsRow>(
        "SELECT COUNT(*) FILTER (
                    WHERE ($2::text IS NULL OR vr.status = $2)
                      AND ($3::date IS NULL OR t.business_date >= $3)
                      AND ($4::date IS NULL OR t.business_date <= $4)
                )::bigint AS total_rows,
                COUNT(*) FILTER (WHERE vr.status = 'PENDING')::bigint AS pending_count,
                COUNT(*) FILTER (WHERE vr.status = 'APPROVED')::bigint AS voided_count
         FROM void_requests vr
         INNER JOIN transactions t ON t.id = vr.transaction_id
         WHERE ($1::uuid IS NULL OR vr.outlet_id = $1)",
    )
    .bind(effective_outlet)
    .bind(q.status.as_deref())
    .bind(q.start_date)
    .bind(q.end_date)
    .fetch_one(pool)
    .await?;

    Ok(Json(ListVoidRequestsResponse {
        data: rows,
        counts: VoidRequestCounts {
            pending_count: counts.pending_count,
            voided_count: counts.voided_count,
        },
        meta: PageMeta {
            page,
            page_size,
            total: counts.total_rows,
        },
    }))
}
