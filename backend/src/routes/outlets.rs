use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::{AuthUser, OwnerUser};
use crate::domain::lifecycle::UserRole;
use crate::error::{ApiSuccess, AppError};
use crate::state::AppState;

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct OutletDto {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub address: Option<String>,
    pub timezone: String,
    pub is_active: bool,
    pub deactivated_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOutletRequest {
    pub code: String,
    pub name: String,
    pub address: Option<String>,
    pub timezone: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOutletRequest {
    pub name: Option<String>,
    pub address: Option<String>,
    pub timezone: Option<String>,
    pub is_active: Option<bool>,
}

/// API-13: GET /api/v1/outlets — OWNER melihat semua gerai; STAFF hanya gerainya sendiri (BR-10).
pub async fn list_outlets_handler(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<ApiSuccess<Vec<OutletDto>>>, AppError> {
    let pool = state.require_db()?;

    let rows = match user.role {
        UserRole::Owner => {
            sqlx::query_as::<_, OutletDto>(
                "SELECT id, code, name, address, timezone, is_active, deactivated_at, created_at, updated_at
                 FROM outlets
                 ORDER BY code ASC",
            )
            .fetch_all(pool)
            .await?
        }
        UserRole::Staff => {
            let outlet_id = user.outlet_id.ok_or(AppError::Forbidden)?;
            sqlx::query_as::<_, OutletDto>(
                "SELECT id, code, name, address, timezone, is_active, deactivated_at, created_at, updated_at
                 FROM outlets
                 WHERE id = $1",
            )
            .bind(outlet_id)
            .fetch_all(pool)
            .await?
        }
    };

    Ok(Json(ApiSuccess { data: rows }))
}

/// API-13: POST /api/v1/outlets — OWNER ONLY.
pub async fn create_outlet_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Json(payload): Json<CreateOutletRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<OutletDto>>), AppError> {
    let code = payload.code.trim().to_ascii_uppercase();
    let name = payload.name.trim().to_string();
    let address = payload
        .address
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty());
    let timezone = payload
        .timezone
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "Asia/Jakarta".to_string());

    if !(2..=16).contains(&code.len())
        || !code
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::validation(
            "Kode gerai harus 2–16 karakter alfanumerik (contoh: G7).",
            None,
        ));
    }
    if !(2..=100).contains(&name.chars().count()) {
        return Err(AppError::validation(
            "Nama gerai harus antara 2 sampai 100 karakter.",
            None,
        ));
    }

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let created = sqlx::query_as::<_, OutletDto>(
        "INSERT INTO outlets (code, name, address, timezone)
         VALUES ($1, $2, $3, $4)
         RETURNING id, code, name, address, timezone, is_active, deactivated_at, created_at, updated_at",
    )
    .bind(&code)
    .bind(&name)
    .bind(&address)
    .bind(&timezone)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| {
        if let sqlx::Error::Database(db_err) = &err
            && db_err.code().as_deref() == Some("23505")
        {
            return AppError::Conflict {
                code: "DUPLICATE_OUTLET_CODE",
                message: format!("Kode gerai \"{code}\" sudah dipakai. Gunakan kode lain, ya."),
                copy_id: None,
            };
        }
        AppError::from(err)
    })?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'OUTLET_CREATED', 'outlets', $2, $3)",
    )
    .bind(owner.id)
    .bind(created.id)
    .bind(serde_json::to_value(&created).unwrap_or_default())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// API-13: PATCH /api/v1/outlets/{id} — OWNER ONLY (soft deactivate, anti-hard-delete).
pub async fn update_outlet_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateOutletRequest>,
) -> Result<Json<ApiSuccess<OutletDto>>, AppError> {
    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let existing = sqlx::query_as::<_, OutletDto>(
        "SELECT id, code, name, address, timezone, is_active, deactivated_at, created_at, updated_at
         FROM outlets
         WHERE id = $1
         FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Gerai tidak ditemukan.".to_string()))?;

    let next_name = match payload.name {
        Some(n) => {
            let trimmed = n.trim().to_string();
            if !(2..=100).contains(&trimmed.chars().count()) {
                return Err(AppError::validation(
                    "Nama gerai harus antara 2 sampai 100 karakter.",
                    None,
                ));
            }
            trimmed
        }
        None => existing.name.clone(),
    };
    let next_address = match payload.address {
        Some(a) => {
            let trimmed = a.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => existing.address.clone(),
    };
    let next_tz = payload
        .timezone
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| existing.timezone.clone());
    let next_active = payload.is_active.unwrap_or(existing.is_active);

    let updated = sqlx::query_as::<_, OutletDto>(
        "UPDATE outlets
         SET name = $1,
             address = $2,
             timezone = $3,
             is_active = $4,
             deactivated_at = CASE WHEN $4 THEN NULL ELSE COALESCE(deactivated_at, NOW()) END,
             updated_at = NOW()
         WHERE id = $5
         RETURNING id, code, name, address, timezone, is_active, deactivated_at, created_at, updated_at",
    )
    .bind(&next_name)
    .bind(&next_address)
    .bind(&next_tz)
    .bind(next_active)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'OUTLET_UPDATED', 'outlets', $2, $3, $4)",
    )
    .bind(owner.id)
    .bind(id)
    .bind(serde_json::to_value(&existing).unwrap_or_default())
    .bind(serde_json::to_value(&updated).unwrap_or_default())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}
