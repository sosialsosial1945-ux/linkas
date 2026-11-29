use chrono::{DateTime, Duration, Utc};
use uuid::Uuid;

use crate::domain::lifecycle::UserRole;

/// BR-15: Maksimal 5× gagal login berturut-turut, kunci akun 15 menit.
pub const MAX_FAILED_LOGINS: i32 = 5;
pub const LOCKOUT_DURATION_MINUTES: i64 = 15;

/// Normalisasi kode pengguna sesuai BR-15 (trim + uppercase).
pub fn normalize_user_code(raw: &str) -> String {
    raw.trim().to_ascii_uppercase()
}

/// Validasi format kode pengguna (3..=20 karakter alfanumerik / `-` / `_`).
pub fn is_valid_user_code(code: &str) -> bool {
    let len = code.len();
    (3..=20).contains(&len)
        && code
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Validasi format PIN (6 digit untuk STAFF) atau Password (8..=64 karakter untuk OWNER).
pub fn is_valid_secret_for_role(role: UserRole, secret: &str) -> bool {
    match role {
        UserRole::Staff => secret.len() == 6 && secret.bytes().all(|b| b.is_ascii_digit()),
        UserRole::Owner => (8..=64).contains(&secret.len()) && !secret.trim().is_empty(),
    }
}

/// Cek apakah akun sedang terkunci dan kembalikan sisa menit (dibulatkan ke atas min 1 menit).
pub fn lock_remaining_minutes(
    locked_until: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Option<i64> {
    let until = locked_until?;
    if until <= now {
        return None;
    }
    let secs = (until - now).num_seconds();
    let mins = (secs + 59) / 60;
    Some(mins.max(1))
}

/// Hitung state lockout setelah 1 kali gagal login (BR-15).
pub fn next_failed_login_state(
    current_failed_count: i32,
    now: DateTime<Utc>,
) -> (i32, Option<DateTime<Utc>>, bool) {
    let next_count = current_failed_count.saturating_add(1);
    if next_count >= MAX_FAILED_LOGINS {
        (
            next_count,
            Some(now + Duration::minutes(LOCKOUT_DURATION_MINUTES)),
            true,
        )
    } else {
        (next_count, None, false)
    }
}

/// BR-10 & 3.3 (IDOR Prevention):
/// Untuk STAFF, parameter `requested_outlet_id` dari client SELALU diabaikan dan dipaksa ke `actor_outlet_id`.
/// Untuk OWNER, dapat melihat semua gerai (`None`) atau filter gerai tertentu (`requested_outlet_id`).
pub fn resolve_effective_outlet_scope(
    actor_role: UserRole,
    actor_outlet_id: Option<Uuid>,
    requested_outlet_id: Option<Uuid>,
) -> Option<Uuid> {
    match actor_role {
        UserRole::Staff => actor_outlet_id,
        UserRole::Owner => requested_outlet_id,
    }
}

/// Redirect landing page login 1 pintu (API-01 / US-001).
/// `BR-19`: satu akun penjaga (`STAFF`) hanya boleh aktif di satu perangkat.
/// Login baru mencabut seluruh sesi lama akun itu. Owner tidak dibatasi
/// (boleh laptop + HP sekaligus).
pub fn enforces_single_device(role: UserRole) -> bool {
    matches!(role, UserRole::Staff)
}

pub fn default_redirect_for_role(role: UserRole) -> &'static str {
    match role {
        UserRole::Owner => "/owner/dashboard",
        UserRole::Staff => "/kasir",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn br15_normalizes_user_code_and_validates_credentials() {
        assert_eq!(normalize_user_code("  peg-g1-01 "), "PEG-G1-01");
        assert!(is_valid_user_code("OWN-01"));
        assert!(is_valid_user_code("PEG-G1-01"));
        assert!(!is_valid_user_code("AB"));
        assert!(!is_valid_user_code("BAD CODE!"));

        assert!(is_valid_secret_for_role(UserRole::Staff, "123456"));
        assert!(!is_valid_secret_for_role(UserRole::Staff, "12345"));
        assert!(!is_valid_secret_for_role(UserRole::Staff, "12345a"));
        assert!(is_valid_secret_for_role(UserRole::Owner, "LinkKas2026!"));
        assert!(!is_valid_secret_for_role(UserRole::Owner, "short7!"));
    }

    #[test]
    fn br15_locks_account_on_fifth_failure_for_15_minutes() {
        let now = Utc.with_ymd_and_hms(2026, 11, 28, 7, 0, 0).unwrap();
        let (c4, lock4, locked4) = next_failed_login_state(3, now);
        assert_eq!(c4, 4);
        assert!(lock4.is_none());
        assert!(!locked4);

        let (c5, lock5, locked5) = next_failed_login_state(4, now);
        assert_eq!(c5, 5);
        assert!(locked5);
        assert_eq!(lock_remaining_minutes(lock5, now), Some(15));
        assert_eq!(
            lock_remaining_minutes(lock5, now + Duration::minutes(14) + Duration::seconds(10)),
            Some(1)
        );
        assert_eq!(
            lock_remaining_minutes(lock5, now + Duration::minutes(15)),
            None
        );
    }

    #[test]
    fn br10_idor_prevention_forces_staff_outlet_scope() {
        let g1 = Uuid::new_v4();
        let g2 = Uuid::new_v4();

        // STAFF mencoba meminta G2 -> tetap dipaksa G1
        assert_eq!(
            resolve_effective_outlet_scope(UserRole::Staff, Some(g1), Some(g2)),
            Some(g1)
        );
        assert_eq!(
            resolve_effective_outlet_scope(UserRole::Staff, Some(g1), None),
            Some(g1)
        );

        // OWNER boleh memilih G2 atau semua (None)
        assert_eq!(
            resolve_effective_outlet_scope(UserRole::Owner, None, Some(g2)),
            Some(g2)
        );
        assert_eq!(
            resolve_effective_outlet_scope(UserRole::Owner, None, None),
            None
        );
    }

    #[test]
    fn br19_single_device_only_for_staff() {
        assert!(enforces_single_device(UserRole::Staff));
        assert!(!enforces_single_device(UserRole::Owner));
    }
}
