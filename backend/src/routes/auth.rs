use axum::Json;
use axum::extract::State;
use axum::http::header::SET_COOKIE;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::{AuthUser, AuthUserDto};
use crate::auth::password::{generate_session_token, hash_session_token, verify_secret};
use crate::auth::session::{
    OWNER_SESSION_TTL_SECS, STAFF_SESSION_TTL_SECS, build_clear_cookie_header,
    build_set_cookie_header, extract_session_token,
};
use crate::domain::auth::{
    default_redirect_for_role, enforces_single_device, lock_remaining_minutes,
    next_failed_login_state, normalize_user_code,
};
use crate::domain::lifecycle::UserRole;
use crate::error::{ApiSuccess, AppError};
use crate::reliability::rate_limit::LOGIN_POLICY;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginRequest {
    pub user_code: String,
    pub secret: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponseData {
    pub user: AuthUserDto,
    pub redirect_to: &'static str,
}

#[derive(Debug, Serialize)]
pub struct LogoutResponseData {
    pub ok: bool,
}

#[derive(Debug, Serialize)]
pub struct MeResponseData {
    pub user: AuthUserDto,
}

#[derive(sqlx::FromRow)]
struct UserAuthRow {
    id: Uuid,
    user_code: String,
    name: String,
    role: String,
    outlet_id: Option<Uuid>,
    outlet_name: Option<String>,
    password_hash: String,
    failed_login_count: i32,
    locked_until: Option<DateTime<Utc>>,
    is_active: bool,
}

/// Ekstrak IP klien dengan perlindungan anti-spoofing:
/// - Jika `trust_proxy == false`, header `X-Forwarded-For`/`X-Real-IP` diabaikan
///   agar penyerang tidak bisa bypass rate limit login dengan mengganti-ganti header.
/// - Jika `trust_proxy == true` (di belakang reverse proxy tepercaya seperti Caddy),
///   prioritaskan `X-Real-IP` (di-set langsung oleh Caddy dari `{remote_host}`), lalu
///   hop PALING KANAN dari `X-Forwarded-For` (yang ditambahkan proxy, bukan hop kiri dari klien).
pub(crate) fn extract_client_ip(headers: &HeaderMap, trust_proxy: bool) -> String {
    if !trust_proxy {
        return "127.0.0.1".to_string();
    }
    if let Some(real_ip) = headers.get("x-real-ip").and_then(|v| v.to_str().ok()) {
        let trimmed = real_ip.trim();
        if !trimmed.is_empty() {
            return trimmed.chars().take(45).collect();
        }
    }
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok())
        && let Some(rightmost) = xff.split(',').map(str::trim).rfind(|part| !part.is_empty())
    {
        return rightmost.chars().take(45).collect();
    }
    "127.0.0.1".to_string()
}

/// `BR-19`: untuk role yang dibatasi satu perangkat, cabut semua sesi aktif lain
/// milik user ini dan catat ke audit_logs (tanpa token/secret apa pun).
async fn revoke_other_sessions_if_single_device(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: Uuid,
    role: UserRole,
    client_ip: &str,
) -> Result<u64, AppError> {
    if !enforces_single_device(role) {
        return Ok(0);
    }
    let revoked = sqlx::query(
        "UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()",
    )
    .bind(user_id)
    .execute(&mut **tx)
    .await?
    .rows_affected();

    if revoked > 0 {
        sqlx::query(
            "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value, ip_address)
             VALUES ($1, 'SESSION_REPLACED', 'user_sessions', $1, $2, $3)",
        )
        .bind(user_id)
        .bind(serde_json::json!({ "revokedSessions": revoked, "rule": "BR-19" }))
        .bind(client_ip)
        .execute(&mut **tx)
        .await?;
        tracing::info!(
            domain = "auth",
            user_id = %user_id,
            revoked_sessions = revoked,
            "Previous device sessions revoked (BR-19 single device)"
        );
    }
    Ok(revoked)
}

/// API-01: POST /api/v1/auth/login — Login 1 pintu (`userCode` + PIN/Password),
/// lockout 5× gagal 15 menit (BR-15), rate-limit 10 req / 15 menit / IP.
pub async fn login_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<LoginRequest>,
) -> Result<Response, AppError> {
    let client_ip = extract_client_ip(&headers, state.trust_proxy);

    // Rate limit 6.1: maks 10 request / 15 menit / IP
    let rl = state.rate_limiter.check(LOGIN_POLICY, &client_ip);
    if !rl.allowed {
        tracing::warn!(domain = "auth", "Login rate limit exceeded");
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    let user_code = normalize_user_code(&payload.user_code);
    if user_code.is_empty() || payload.secret.is_empty() {
        return Err(AppError::InvalidCredentials);
    }

    let pool = state.require_db()?;
    let now = Utc::now();

    let user_opt = sqlx::query_as::<_, UserAuthRow>(
        "SELECT u.id,
                u.user_code,
                u.name,
                u.role,
                u.outlet_id,
                o.name AS outlet_name,
                u.password_hash,
                u.failed_login_count,
                u.locked_until,
                u.is_active
         FROM users u
         LEFT JOIN outlets o ON o.id = u.outlet_id
         WHERE UPPER(u.user_code) = $1
         LIMIT 1",
    )
    .bind(&user_code)
    .fetch_optional(pool)
    .await?;

    let Some(user) = user_opt else {
        tracing::info!(domain = "auth", user_code = %user_code, "Login failed: unknown user_code");
        return Err(AppError::InvalidCredentials);
    };

    if !user.is_active {
        // Pastikan tidak ada sisa sesi aktif untuk akun nonaktif (BR-16)
        let _ = sqlx::query(
            "UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL",
        )
        .bind(user.id)
        .execute(pool)
        .await;
        tracing::warn!(domain = "auth", user_id = %user.id, "Login rejected: account inactive");
        return Err(AppError::AccountInactive);
    }

    if let Some(mins) = lock_remaining_minutes(user.locked_until, now) {
        tracing::warn!(
            domain = "auth",
            user_id = %user.id,
            minutes_remaining = mins,
            "Login rejected: account locked"
        );
        return Err(AppError::AccountLocked {
            minutes_remaining: mins,
        });
    }

    // Verifikasi Argon2id di blocking thread agar event loop Tokio tetap responsif
    let plain_secret = payload.secret;
    let stored_hash = user.password_hash.clone();
    let password_ok =
        tokio::task::spawn_blocking(move || verify_secret(&plain_secret, &stored_hash))
            .await
            .map_err(|e| AppError::Internal(format!("spawn_blocking failed: {e}")))?;

    if !password_ok {
        // Jika lockout sebelumnya sudah lewat, reset hitungan dasar ke 0 sebelum +1
        let base_failed = if user.locked_until.is_some_and(|u| u <= now) {
            0
        } else {
            user.failed_login_count
        };
        let (next_count, next_locked_until, just_locked) =
            next_failed_login_state(base_failed, now);

        sqlx::query(
            "UPDATE users
             SET failed_login_count = $1, locked_until = $2, updated_at = NOW()
             WHERE id = $3",
        )
        .bind(next_count)
        .bind(next_locked_until)
        .bind(user.id)
        .execute(pool)
        .await?;

        if just_locked {
            let _ = sqlx::query(
                "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value, ip_address)
                 VALUES ($1, 'ACCOUNT_LOCKED', 'users', $1, $2, $3)",
            )
            .bind(user.id)
            .bind(serde_json::json!({
                "failedLoginCount": next_count,
                "lockedMinutes": 15
            }))
            .bind(&client_ip)
            .execute(pool)
            .await;

            tracing::warn!(domain = "auth", user_id = %user.id, "Account locked after 5 failed logins");
            return Err(AppError::AccountLocked {
                minutes_remaining: 15,
            });
        }

        tracing::info!(
            domain = "auth",
            user_id = %user.id,
            failed_login_count = next_count,
            "Login failed: invalid secret"
        );
        return Err(AppError::InvalidCredentials);
    }

    let role = UserRole::from_db_str(&user.role)
        .ok_or_else(|| AppError::Internal("Unknown user role in database".to_string()))?;

    let raw_token = generate_session_token();
    let token_hash = hash_session_token(&raw_token);
    let ttl_secs = match role {
        UserRole::Owner => OWNER_SESSION_TTL_SECS,
        UserRole::Staff => STAFF_SESSION_TTL_SECS,
    };
    let expires_at = now + ChronoDuration::seconds(ttl_secs);

    let mut tx = pool.begin().await?;
    sqlx::query(
        "UPDATE users
         SET failed_login_count = 0, locked_until = NULL, updated_at = NOW()
         WHERE id = $1",
    )
    .bind(user.id)
    .execute(&mut *tx)
    .await?;

    // BR-19: satu akun penjaga hanya aktif di satu HP — cabut sesi lama lebih dulu.
    revoke_other_sessions_if_single_device(&mut tx, user.id, role, &client_ip).await?;

    sqlx::query(
        "INSERT INTO user_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)",
    )
    .bind(user.id)
    .bind(&token_hash)
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value, ip_address)
         VALUES ($1, 'USER_LOGIN', 'users', $1, $2, $3)",
    )
    .bind(user.id)
    .bind(serde_json::json!({ "role": role.as_db_str() }))
    .bind(&client_ip)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let cookie_header = build_set_cookie_header(&raw_token, ttl_secs, state.cookie_secure);
    let redirect_to = default_redirect_for_role(role);

    tracing::info!(
        domain = "auth",
        user_id = %user.id,
        role = role.as_db_str(),
        "User logged in successfully"
    );

    let body = Json(ApiSuccess {
        data: LoginResponseData {
            user: AuthUserDto {
                id: user.id,
                user_code: user.user_code,
                name: user.name,
                role,
                outlet_id: user.outlet_id,
                outlet_name: user.outlet_name,
            },
            redirect_to,
        },
    });

    Ok((StatusCode::OK, [(SET_COOKIE, cookie_header)], body).into_response())
}

/// API-02: POST /api/v1/auth/logout — Revoke sesi di DB & hapus cookie HttpOnly.
pub async fn logout_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    if let (Some(raw_token), Some(pool)) = (extract_session_token(&headers), &state.db) {
        let token_hash = hash_session_token(&raw_token);
        let _ = sqlx::query(
            "UPDATE user_sessions
             SET revoked_at = NOW()
             WHERE token_hash = $1 AND revoked_at IS NULL",
        )
        .bind(&token_hash)
        .execute(pool)
        .await;
    }

    let clear_cookie = build_clear_cookie_header(state.cookie_secure);
    let body = Json(ApiSuccess {
        data: LogoutResponseData { ok: true },
    });

    Ok((StatusCode::OK, [(SET_COOKIE, clear_cookie)], body).into_response())
}

/// API-03: GET /api/v1/auth/me — Kembalikan profil sesi aktif.
pub async fn me_handler(user: AuthUser) -> Json<ApiSuccess<MeResponseData>> {
    Json(ApiSuccess {
        data: MeResponseData {
            user: user.to_dto(),
        },
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoAccountInfo {
    pub role: UserRole,
    pub user_code: &'static str,
    pub label: &'static str,
    pub subtitle: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoStatusResponse {
    pub enabled: bool,
    pub accounts: Vec<DemoAccountInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DemoLoginRequest {
    pub role: UserRole,
}

/// GET /api/v1/auth/demo-status — Informasikan apakah mode tombol demo cepat aktif.
/// Otomatis `enabled: false` di produksi (`ENABLE_DEMO_LOGIN=false`).
pub async fn demo_status_handler(
    State(state): State<AppState>,
) -> Json<ApiSuccess<DemoStatusResponse>> {
    let accounts = if state.demo_login_enabled {
        vec![
            DemoAccountInfo {
                role: UserRole::Owner,
                user_code: "OWN-01",
                label: "Masuk sebagai Owner",
                subtitle: "Jemmi (Owner) · Ringkasan 6 Gerai & AI Insights",
            },
            DemoAccountInfo {
                role: UserRole::Staff,
                user_code: "PEG-G1-01",
                label: "Masuk sebagai Penjaga Gerai",
                subtitle: "Siti Aminah · BRILink Pasar Baru (Kasir)",
            },
        ]
    } else {
        Vec::new()
    };

    Json(ApiSuccess {
        data: DemoStatusResponse {
            enabled: state.demo_login_enabled,
            accounts,
        },
    })
}

/// POST /api/v1/auth/demo-login — Masuk cepat 1 ketuk khusus mode demo presentasi.
/// Mengembalikan 404 saat `demo_login_enabled == false` (produksi) dan tidak pernah
/// menyimpan PIN/sandi di bundle frontend.
pub async fn demo_login_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<DemoLoginRequest>,
) -> Result<Response, AppError> {
    if !state.demo_login_enabled {
        return Err(AppError::NotFound("Mode demo tidak aktif.".to_string()));
    }

    let client_ip = extract_client_ip(&headers, state.trust_proxy);
    let rl = state.rate_limiter.check(LOGIN_POLICY, &client_ip);
    if !rl.allowed {
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    let target_code = match payload.role {
        UserRole::Owner => "OWN-01",
        UserRole::Staff => "PEG-G1-01",
    };

    let pool = state.require_db()?;
    let now = Utc::now();

    let user = sqlx::query_as::<_, UserAuthRow>(
        "SELECT u.id,
                u.user_code,
                u.name,
                u.role,
                u.outlet_id,
                o.name AS outlet_name,
                u.password_hash,
                u.failed_login_count,
                u.locked_until,
                u.is_active
         FROM users u
         LEFT JOIN outlets o ON o.id = u.outlet_id
         WHERE u.user_code = $1 AND u.is_active = TRUE
         LIMIT 1",
    )
    .bind(target_code)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Akun demo belum tersedia di database.".to_string()))?;

    let role = UserRole::from_db_str(&user.role)
        .ok_or_else(|| AppError::Internal("Unknown user role in database".to_string()))?;

    let raw_token = generate_session_token();
    let token_hash = hash_session_token(&raw_token);
    let ttl_secs = match role {
        UserRole::Owner => OWNER_SESSION_TTL_SECS,
        UserRole::Staff => STAFF_SESSION_TTL_SECS,
    };
    let expires_at = now + ChronoDuration::seconds(ttl_secs);

    let mut tx = pool.begin().await?;
    // BR-19: satu akun penjaga hanya aktif di satu HP — cabut sesi lama lebih dulu.
    revoke_other_sessions_if_single_device(&mut tx, user.id, role, &client_ip).await?;

    sqlx::query(
        "INSERT INTO user_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)",
    )
    .bind(user.id)
    .bind(&token_hash)
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value, ip_address)
         VALUES ($1, 'USER_DEMO_LOGIN', 'users', $1, $2, $3)",
    )
    .bind(user.id)
    .bind(serde_json::json!({ "role": role.as_db_str(), "mode": "demo" }))
    .bind(&client_ip)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let cookie_header = build_set_cookie_header(&raw_token, ttl_secs, state.cookie_secure);
    let redirect_to = default_redirect_for_role(role);

    let body = Json(ApiSuccess {
        data: LoginResponseData {
            user: AuthUserDto {
                id: user.id,
                user_code: user.user_code,
                name: user.name,
                role,
                outlet_id: user.outlet_id,
                outlet_name: user.outlet_name,
            },
            redirect_to,
        },
    });

    Ok((StatusCode::OK, [(SET_COOKIE, cookie_header)], body).into_response())
}
