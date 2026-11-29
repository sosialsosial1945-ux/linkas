use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use serde::Serialize;
use uuid::Uuid;

use crate::auth::password::hash_session_token;
use crate::auth::session::extract_session_token;
use crate::domain::auth::resolve_effective_outlet_scope;
use crate::domain::lifecycle::UserRole;
use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthUserDto {
    pub id: Uuid,
    pub user_code: String,
    pub name: String,
    pub role: UserRole,
    pub outlet_id: Option<Uuid>,
    pub outlet_name: Option<String>,
}

/// Identitas user terautentikasi dari `user_sessions` DB (BR-10, BR-16).
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: Uuid,
    pub user_code: String,
    pub name: String,
    pub role: UserRole,
    pub outlet_id: Option<Uuid>,
    pub outlet_name: Option<String>,
    pub session_id: Uuid,
}

impl AuthUser {
    pub fn to_dto(&self) -> AuthUserDto {
        AuthUserDto {
            id: self.id,
            user_code: self.user_code.clone(),
            name: self.name.clone(),
            role: self.role,
            outlet_id: self.outlet_id,
            outlet_name: self.outlet_name.clone(),
        }
    }

    /// BR-10 & 3.3 (IDOR prevention):
    /// Untuk STAFF selalu memaksa `self.outlet_id` dan mengabaikan parameter dari client.
    pub fn effective_outlet_id(&self, requested: Option<Uuid>) -> Option<Uuid> {
        resolve_effective_outlet_scope(self.role, self.outlet_id, requested)
    }

    /// Pastikan STAFF hanya dapat menyentuh resource milik gerainya sendiri.
    pub fn assert_outlet_access(&self, target_outlet_id: Uuid) -> Result<(), AppError> {
        match self.role {
            UserRole::Owner => Ok(()),
            UserRole::Staff => {
                if self.outlet_id == Some(target_outlet_id) {
                    Ok(())
                } else {
                    tracing::warn!(
                        user_id = %self.id,
                        user_outlet = ?self.outlet_id,
                        target_outlet = %target_outlet_id,
                        "Blocked cross-outlet access attempt by STAFF (BR-10)"
                    );
                    Err(AppError::Forbidden)
                }
            }
        }
    }
}

/// Extractor khusus endpoint `OWNER ONLY` (`API-07`, `API-10`, `API-12`, `API-14`, `API-16`, dsb.).
#[derive(Debug, Clone)]
pub struct OwnerUser(pub AuthUser);

#[derive(sqlx::FromRow)]
struct SessionLookupRow {
    session_id: Uuid,
    user_id: Uuid,
    user_code: String,
    name: String,
    role: String,
    outlet_id: Option<Uuid>,
    outlet_name: Option<String>,
    is_active: bool,
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let raw_token = extract_session_token(&parts.headers).ok_or(AppError::Unauthorized)?;
        let token_hash = hash_session_token(&raw_token);
        let pool = state.require_db()?;

        let row = sqlx::query_as::<_, SessionLookupRow>(
            "SELECT s.id AS session_id,
                    u.id AS user_id,
                    u.user_code,
                    u.name,
                    u.role,
                    u.outlet_id,
                    o.name AS outlet_name,
                    u.is_active
             FROM user_sessions s
             INNER JOIN users u ON u.id = s.user_id
             LEFT JOIN outlets o ON o.id = u.outlet_id
             WHERE s.token_hash = $1
               AND s.revoked_at IS NULL
               AND s.expires_at > NOW()
             LIMIT 1",
        )
        .bind(&token_hash)
        .fetch_optional(pool)
        .await?;

        let Some(row) = row else {
            // BR-19: bila sesi ini dicabut karena akun masuk di perangkat lain,
            // beri kode khusus agar HP lama bisa menjelaskan ke penjaga.
            let replaced: Option<bool> = sqlx::query_scalar(
                "SELECT EXISTS (
                     SELECT 1 FROM user_sessions s2
                     WHERE s2.user_id = s.user_id
                       AND s2.id <> s.id
                       AND s2.revoked_at IS NULL
                       AND s2.expires_at > NOW()
                       AND s2.created_at >= s.revoked_at
                 )
                 FROM user_sessions s
                 WHERE s.token_hash = $1 AND s.revoked_at IS NOT NULL
                 LIMIT 1",
            )
            .bind(&token_hash)
            .fetch_optional(pool)
            .await?;
            return Err(if replaced == Some(true) {
                AppError::SessionReplaced
            } else {
                AppError::Unauthorized
            });
        };

        // BR-16: akun nonaktif langsung ditolak meski session row belum kedaluwarsa
        if !row.is_active {
            return Err(AppError::Unauthorized);
        }

        let role = UserRole::from_db_str(&row.role)
            .ok_or_else(|| AppError::Internal("Unknown user role in database".to_string()))?;

        Ok(AuthUser {
            id: row.user_id,
            user_code: row.user_code,
            name: row.name,
            role,
            outlet_id: row.outlet_id,
            outlet_name: row.outlet_name,
            session_id: row.session_id,
        })
    }
}

impl FromRequestParts<AppState> for OwnerUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if user.role != UserRole::Owner {
            tracing::warn!(
                user_id = %user.id,
                user_code = %user.user_code,
                "Blocked STAFF from OWNER-only endpoint (BR-10)"
            );
            return Err(AppError::Forbidden);
        }
        Ok(OwnerUser(user))
    }
}
