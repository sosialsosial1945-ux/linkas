use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Serialize;

use crate::domain::lifecycle::LifecycleError;
use crate::domain::money::MoneyError;
use crate::domain::tariff::TariffError;

/// Response JSON standar sukses (docs/06-api-spec.md §6.1).
#[derive(Debug, Serialize)]
pub struct ApiSuccess<T: Serialize> {
    pub data: T,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiErrorBody {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub copy_id: Option<&'static str>,
}

#[derive(Debug, Serialize)]
pub struct ApiErrorEnvelope {
    pub error: ApiErrorBody,
}

/// Katalog error standar LinkKas (docs/06-api-spec.md §6.3 + Amartha Copy CP-001..022).
#[derive(Debug)]
pub enum AppError {
    InvalidCredentials,
    AccountInactive,
    AccountLocked {
        minutes_remaining: i64,
    },
    Unauthorized,
    /// `BR-19`: sesi dicabut karena akun masuk di perangkat lain.
    SessionReplaced,
    Forbidden,
    Validation {
        message: String,
        copy_id: Option<&'static str>,
    },
    InvalidReason,
    InvalidDateRange,
    NotFound(String),
    InvalidStateTransition,
    ImmutableStatus,
    DuplicateUserCode {
        user_code: String,
    },
    Conflict {
        code: &'static str,
        message: String,
        copy_id: Option<&'static str>,
    },
    RateLimited {
        retry_after_secs: u64,
    },
    EmptyExport,
    Internal(String),
}

impl AppError {
    pub fn validation(message: impl Into<String>, copy_id: Option<&'static str>) -> Self {
        Self::Validation {
            message: message.into(),
            copy_id,
        }
    }
}

impl From<MoneyError> for AppError {
    fn from(err: MoneyError) -> Self {
        let copy_id = match err {
            MoneyError::PrincipalTooSmall => Some("CP-006"),
            _ => None,
        };
        Self::Validation {
            message: err.to_string(),
            copy_id,
        }
    }
}

impl From<TariffError> for AppError {
    fn from(err: TariffError) -> Self {
        match err {
            TariffError::OverlappingRange => Self::Conflict {
                code: "OVERLAPPING_TARIFF_RANGE",
                message: err.to_string(),
                copy_id: None,
            },
            other => Self::Validation {
                message: other.to_string(),
                copy_id: None,
            },
        }
    }
}

impl From<LifecycleError> for AppError {
    fn from(err: LifecycleError) -> Self {
        match err {
            LifecycleError::ImmutableVoided => Self::ImmutableStatus,
            LifecycleError::InvalidStateTransition => Self::InvalidStateTransition,
            LifecycleError::ForbiddenRole => Self::Forbidden,
            LifecycleError::ReasonTooShort => Self::InvalidReason,
            LifecycleError::ReceivableImmutable => Self::Conflict {
                code: "IMMUTABLE_RECEIVABLE",
                message: err.to_string(),
                copy_id: None,
            },
            LifecycleError::Overpayment => Self::Validation {
                message: err.to_string(),
                copy_id: None,
            },
        }
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        tracing::error!(error = %err, "Database query error");
        Self::Internal("Database error".to_string())
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message, copy_id) = match self {
            AppError::InvalidCredentials => (
                StatusCode::UNAUTHORIZED,
                "INVALID_CREDENTIALS",
                "Kode pengguna atau PIN/kata sandi belum sesuai. Cek lagi, ya.".to_string(),
                Some("CP-001"),
            ),
            AppError::AccountInactive => (
                StatusCode::FORBIDDEN,
                "ACCOUNT_INACTIVE",
                "Akun Anda sedang dinonaktifkan. Hubungi Owner untuk bantuan.".to_string(),
                Some("CP-002"),
            ),
            AppError::AccountLocked { minutes_remaining } => (
                StatusCode::LOCKED,
                "ACCOUNT_LOCKED",
                format!(
                    "Terlalu banyak percobaan gagal. Coba lagi dalam {minutes_remaining} menit, ya."
                ),
                Some("CP-003"),
            ),
            AppError::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "UNAUTHORIZED",
                "Sesi Anda sudah berakhir. Silakan masuk lagi, ya.".to_string(),
                None,
            ),
            AppError::SessionReplaced => (
                StatusCode::UNAUTHORIZED,
                "SESSION_REPLACED",
                "Akun Anda baru saja masuk di perangkat lain, jadi perangkat ini keluar otomatis. Satu akun penjaga hanya bisa aktif di satu HP."
                    .to_string(),
                Some("CP-023"),
            ),
            AppError::Forbidden => (
                StatusCode::FORBIDDEN,
                "FORBIDDEN",
                "Anda tidak memiliki izin untuk mengakses tindakan ini.".to_string(),
                None,
            ),
            AppError::Validation { message, copy_id } => (
                StatusCode::BAD_REQUEST,
                "VALIDATION_ERROR",
                message,
                copy_id,
            ),
            AppError::InvalidReason => (
                StatusCode::BAD_REQUEST,
                "INVALID_REASON",
                "Alasan pembatalan wajib diisi minimal 5 karakter.".to_string(),
                Some("CP-008"),
            ),
            AppError::InvalidDateRange => (
                StatusCode::BAD_REQUEST,
                "INVALID_DATE_RANGE",
                "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.".to_string(),
                Some("CP-013"),
            ),
            AppError::NotFound(message) => (StatusCode::NOT_FOUND, "NOT_FOUND", message, None),
            AppError::InvalidStateTransition => (
                StatusCode::CONFLICT,
                "INVALID_STATE_TRANSITION",
                "Transaksi ini sudah diajukan batal atau sudah dibatalkan.".to_string(),
                Some("CP-009"),
            ),
            AppError::ImmutableStatus => (
                StatusCode::CONFLICT,
                "IMMUTABLE_STATUS",
                "Transaksi yang sudah dibatalkan bersifat permanen dan tidak bisa diubah lagi."
                    .to_string(),
                Some("CP-019"),
            ),
            AppError::DuplicateUserCode { user_code } => (
                StatusCode::CONFLICT,
                "DUPLICATE_USER_CODE",
                format!("Kode pengguna \"{user_code}\" sudah dipakai. Gunakan kode lain, ya."),
                Some("CP-017"),
            ),
            AppError::Conflict {
                code,
                message,
                copy_id,
            } => (StatusCode::CONFLICT, code, message, copy_id),
            AppError::RateLimited { retry_after_secs } => {
                let mins = (retry_after_secs.div_ceil(60)).max(1);
                (
                    StatusCode::TOO_MANY_REQUESTS,
                    "RATE_LIMITED",
                    format!("Terlalu banyak permintaan. Coba lagi dalam {mins} menit, ya."),
                    None,
                )
            }
            AppError::EmptyExport => (
                StatusCode::BAD_REQUEST,
                "EMPTY_EXPORT",
                "Belum ada data yang bisa di-download pada filter saat ini.".to_string(),
                Some("CP-018"),
            ),
            AppError::Internal(detail) => {
                // Jangan pernah bocorkan detail internal/stack trace ke client
                tracing::error!(internal_detail = %detail, "Internal server error returned as CP-020");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "INTERNAL_ERROR",
                    "Aduh, ada sedikit gangguan sistem. Muat ulang halaman atau coba lagi nanti, ya."
                        .to_string(),
                    Some("CP-020"),
                )
            }
        };

        (
            status,
            Json(ApiErrorEnvelope {
                error: ApiErrorBody {
                    code,
                    message,
                    copy_id,
                },
            }),
        )
            .into_response()
    }
}
