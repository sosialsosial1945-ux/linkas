use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::OwnerUser;
use crate::auth::password::hash_secret;
use crate::domain::auth::{is_valid_secret_for_role, is_valid_user_code, normalize_user_code};
use crate::domain::lifecycle::UserRole;
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::ACCOUNT_ADMIN_POLICY;
use crate::state::AppState;

/// DTO user untuk Owner — TIDAK PERNAH menyertakan `password_hash` (UU PDP & OWASP).
#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct UserListItemDto {
    pub id: Uuid,
    pub user_code: String,
    pub name: String,
    pub role: String,
    pub outlet_id: Option<Uuid>,
    pub outlet_name: Option<String>,
    pub failed_login_count: i32,
    pub locked_until: Option<DateTime<Utc>>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Waktu login terakhir (sesi terbaru); None bila belum pernah masuk.
    #[sqlx(default)]
    pub last_login_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListUsersQuery {
    pub outlet_id: Option<Uuid>,
    pub role: Option<String>,
    pub active_only: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUserRequest {
    pub user_code: String,
    pub name: String,
    pub role: UserRole,
    pub outlet_id: Option<Uuid>,
    pub secret: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserRequest {
    pub name: Option<String>,
    pub outlet_id: Option<Uuid>,
    pub reset_secret: Option<String>,
    pub unlock_account: Option<bool>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeactivateUserResponse {
    pub user_id: Uuid,
    pub is_active: bool,
    pub revoked_sessions: u64,
}

/// API-14: GET /api/v1/users — OWNER ONLY.
pub async fn list_users_handler(
    State(state): State<AppState>,
    OwnerUser(_owner): OwnerUser,
    Query(q): Query<ListUsersQuery>,
) -> Result<Json<ApiSuccess<Vec<UserListItemDto>>>, AppError> {
    let pool = state.require_db()?;

    let rows = sqlx::query_as::<_, UserListItemDto>(
        "SELECT u.id,
                u.user_code,
                u.name,
                u.role,
                u.outlet_id,
                o.name AS outlet_name,
                u.failed_login_count,
                u.locked_until,
                u.is_active,
                u.created_at,
                u.updated_at,
                (SELECT MAX(s.created_at) FROM user_sessions s WHERE s.user_id = u.id) AS last_login_at
         FROM users u
         LEFT JOIN outlets o ON o.id = u.outlet_id
         WHERE ($1::uuid IS NULL OR u.outlet_id = $1)
           AND ($2::text IS NULL OR u.role = $2)
           AND ($3::boolean IS NOT TRUE OR u.is_active = TRUE)
         ORDER BY u.role ASC, u.user_code ASC",
    )
    .bind(q.outlet_id)
    .bind(q.role.as_deref())
    .bind(q.active_only.unwrap_or(false))
    .fetch_all(pool)
    .await?;

    Ok(Json(ApiSuccess { data: rows }))
}

/// API-14: POST /api/v1/users — OWNER ONLY.
pub async fn create_user_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Json(payload): Json<CreateUserRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<UserListItemDto>>), AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(ACCOUNT_ADMIN_POLICY, &owner.id.to_string())?;
    let user_code = normalize_user_code(&payload.user_code);
    let name = payload.name.trim().to_string();

    if !is_valid_user_code(&user_code) {
        return Err(AppError::validation(
            "Kode pengguna harus 3–20 karakter alfanumerik atau tanda hubung (contoh: PEG-G1-02).",
            None,
        ));
    }
    if !(2..=100).contains(&name.chars().count()) {
        return Err(AppError::validation(
            "Nama lengkap harus antara 2 sampai 100 karakter.",
            None,
        ));
    }
    if !is_valid_secret_for_role(payload.role, &payload.secret) {
        let msg = match payload.role {
            UserRole::Staff => "PIN pegawai wajib tepat 6 digit angka.",
            UserRole::Owner => "Kata sandi Owner wajib 8–64 karakter.",
        };
        return Err(AppError::validation(msg, None));
    }

    let outlet_id = match payload.role {
        UserRole::Staff => {
            let Some(oid) = payload.outlet_id else {
                return Err(AppError::validation(
                    "Pegawai wajib ditugaskan ke salah satu gerai aktif.",
                    None,
                ));
            };
            Some(oid)
        }
        UserRole::Owner => None,
    };

    let pool = state.require_db()?;

    if let Some(oid) = outlet_id {
        let active_outlet: Option<bool> =
            sqlx::query_scalar("SELECT is_active FROM outlets WHERE id = $1")
                .bind(oid)
                .fetch_optional(pool)
                .await?;
        if active_outlet != Some(true) {
            return Err(AppError::validation(
                "Gerai yang dipilih tidak ditemukan atau sedang nonaktif.",
                None,
            ));
        }
    }

    let plain = payload.secret;
    let password_hash = tokio::task::spawn_blocking(move || hash_secret(&plain))
        .await
        .map_err(|e| AppError::Internal(format!("spawn_blocking failed: {e}")))?
        .map_err(AppError::Internal)?;

    let mut tx = pool.begin().await?;

    let new_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (user_code, name, role, outlet_id, password_hash)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id",
    )
    .bind(&user_code)
    .bind(&name)
    .bind(payload.role.as_db_str())
    .bind(outlet_id)
    .bind(&password_hash)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| {
        if let sqlx::Error::Database(db_err) = &err
            && db_err.code().as_deref() == Some("23505")
        {
            return AppError::DuplicateUserCode {
                user_code: user_code.clone(),
            };
        }
        AppError::from(err)
    })?;

    let created = sqlx::query_as::<_, UserListItemDto>(
        "SELECT u.id, u.user_code, u.name, u.role, u.outlet_id, o.name AS outlet_name,
                u.failed_login_count, u.locked_until, u.is_active, u.created_at, u.updated_at
         FROM users u
         LEFT JOIN outlets o ON o.id = u.outlet_id
         WHERE u.id = $1",
    )
    .bind(new_id)
    .fetch_one(&mut *tx)
    .await?;

    // Audit log — TIDAK PERNAH menyertakan PIN/password!
    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'USER_CREATED', 'users', $2, $3)",
    )
    .bind(owner.id)
    .bind(new_id)
    .bind(serde_json::json!({
        "userCode": created.user_code,
        "name": created.name,
        "role": created.role,
        "outletId": created.outlet_id
    }))
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// API-14: PATCH /api/v1/users/{id} — OWNER ONLY (ubah nama/gerai, reset PIN, buka lockout, aktif/nonaktif).
pub async fn update_user_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateUserRequest>,
) -> Result<Json<ApiSuccess<UserListItemDto>>, AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(ACCOUNT_ADMIN_POLICY, &owner.id.to_string())?;
    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let existing = sqlx::query_as::<_, UserListItemDto>(
        "SELECT u.id, u.user_code, u.name, u.role, u.outlet_id, o.name AS outlet_name,
                u.failed_login_count, u.locked_until, u.is_active, u.created_at, u.updated_at
         FROM users u
         LEFT JOIN outlets o ON o.id = u.outlet_id
         WHERE u.id = $1
         FOR UPDATE OF u",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Akun pengguna tidak ditemukan.".to_string()))?;

    let role = UserRole::from_db_str(&existing.role)
        .ok_or_else(|| AppError::Internal("Unknown user role".to_string()))?;

    if payload.is_active == Some(false) && id == owner.id {
        return Err(AppError::validation(
            "Anda tidak dapat menonaktifkan akun Owner yang sedang digunakan.",
            None,
        ));
    }

    let next_name = match payload.name {
        Some(n) => {
            let trimmed = n.trim().to_string();
            if !(2..=100).contains(&trimmed.chars().count()) {
                return Err(AppError::validation(
                    "Nama lengkap harus antara 2 sampai 100 karakter.",
                    None,
                ));
            }
            trimmed
        }
        None => existing.name.clone(),
    };

    let next_outlet_id = match (role, payload.outlet_id) {
        (UserRole::Staff, Some(oid)) => {
            let active_outlet: Option<bool> =
                sqlx::query_scalar("SELECT is_active FROM outlets WHERE id = $1")
                    .bind(oid)
                    .fetch_optional(&mut *tx)
                    .await?;
            if active_outlet != Some(true) {
                return Err(AppError::validation(
                    "Gerai yang dipilih tidak ditemukan atau sedang nonaktif.",
                    None,
                ));
            }
            Some(oid)
        }
        (UserRole::Staff, None) => existing.outlet_id,
        (UserRole::Owner, _) => None,
    };

    let next_active = payload.is_active.unwrap_or(existing.is_active);
    let mut secret_was_reset = false;

    if let Some(new_secret) = payload.reset_secret {
        if !is_valid_secret_for_role(role, &new_secret) {
            let msg = match role {
                UserRole::Staff => "PIN pegawai wajib tepat 6 digit angka.",
                UserRole::Owner => "Kata sandi Owner wajib 8–64 karakter.",
            };
            return Err(AppError::validation(msg, None));
        }
        let hashed = tokio::task::spawn_blocking(move || hash_secret(&new_secret))
            .await
            .map_err(|e| AppError::Internal(format!("spawn_blocking failed: {e}")))?
            .map_err(AppError::Internal)?;

        sqlx::query(
            "UPDATE users
             SET password_hash = $1, failed_login_count = 0, locked_until = NULL, updated_at = NOW()
             WHERE id = $2",
        )
        .bind(&hashed)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        secret_was_reset = true;
    } else if payload.unlock_account == Some(true) {
        sqlx::query(
            "UPDATE users
             SET failed_login_count = 0, locked_until = NULL, updated_at = NOW()
             WHERE id = $1",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }

    sqlx::query(
        "UPDATE users
         SET name = $1,
             outlet_id = $2,
             is_active = $3,
             deactivated_at = CASE WHEN $3 THEN NULL ELSE COALESCE(deactivated_at, NOW()) END,
             updated_at = NOW()
         WHERE id = $4",
    )
    .bind(&next_name)
    .bind(next_outlet_id)
    .bind(next_active)
    .bind(id)
    .execute(&mut *tx)
    .await?;

    // BR-16: jika dinonaktifkan atau PIN direset, cabut seluruh sesi aktif secara instan
    if !next_active || secret_was_reset {
        sqlx::query(
            "UPDATE user_sessions
             SET revoked_at = NOW()
             WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }

    let updated = sqlx::query_as::<_, UserListItemDto>(
        "SELECT u.id, u.user_code, u.name, u.role, u.outlet_id, o.name AS outlet_name,
                u.failed_login_count, u.locked_until, u.is_active, u.created_at, u.updated_at
         FROM users u
         LEFT JOIN outlets o ON o.id = u.outlet_id
         WHERE u.id = $1",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'USER_UPDATED', 'users', $2, $3, $4)",
    )
    .bind(owner.id)
    .bind(id)
    .bind(serde_json::json!({
        "name": existing.name,
        "outletId": existing.outlet_id,
        "isActive": existing.is_active
    }))
    .bind(serde_json::json!({
        "name": updated.name,
        "outletId": updated.outlet_id,
        "isActive": updated.is_active,
        "secretReset": secret_was_reset,
        "unlocked": payload.unlock_account.unwrap_or(false)
    }))
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}

/// API-14: POST /api/v1/users/{id}/deactivate — OWNER ONLY (BR-16 instant offboarding).
pub async fn deactivate_user_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
) -> Result<Json<ApiSuccess<DeactivateUserResponse>>, AppError> {
    // Rate limit endpoint sensitif (uang/akun): 429 bila kuota habis
    state
        .rate_limiter
        .enforce(ACCOUNT_ADMIN_POLICY, &owner.id.to_string())?;
    if id == owner.id {
        return Err(AppError::validation(
            "Anda tidak dapat menonaktifkan akun Owner yang sedang digunakan.",
            None,
        ));
    }

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let exists: Option<String> =
        sqlx::query_scalar("SELECT user_code FROM users WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some(user_code) = exists else {
        return Err(AppError::NotFound(
            "Akun pengguna tidak ditemukan.".to_string(),
        ));
    };

    sqlx::query(
        "UPDATE users
         SET is_active = FALSE,
             deactivated_at = COALESCE(deactivated_at, NOW()),
             updated_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;

    let revoked = sqlx::query(
        "UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?
    .rows_affected();

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'USER_DEACTIVATED', 'users', $2, $3)",
    )
    .bind(owner.id)
    .bind(id)
    .bind(serde_json::json!({
        "userCode": user_code,
        "revokedSessions": revoked
    }))
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    tracing::info!(
        domain = "auth",
        actor_id = %owner.id,
        target_user_id = %id,
        revoked_sessions = revoked,
        "User deactivated and sessions revoked (BR-16)"
    );

    Ok(Json(ApiSuccess {
        data: DeactivateUserResponse {
            user_id: id,
            is_active: false,
            revoked_sessions: revoked,
        },
    }))
}
