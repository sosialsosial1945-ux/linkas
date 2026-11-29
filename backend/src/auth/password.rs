use argon2::password_hash::{PasswordHash, SaltString};
use argon2::{Argon2, PasswordHasher, PasswordVerifier};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use rand_core::{OsRng, RngCore};
use scrypt::{Params as ScryptParams, scrypt};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

/// Hash PIN/Password baru dengan Argon2id (OWASP recommended).
pub fn hash_secret(plain: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(plain.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| e.to_string())
}

/// Verifikasi format `scrypt$N$r$p$<salt_b64>$<hash_b64>` (kompatibel penuh dengan `drizzle/seed/index.ts`).
fn verify_scrypt(plain: &str, stored: &str) -> bool {
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 6 || parts[0] != "scrypt" {
        return false;
    }
    let Ok(n) = parts[1].parse::<u32>() else {
        return false;
    };
    let Ok(r) = parts[2].parse::<u32>() else {
        return false;
    };
    let Ok(p) = parts[3].parse::<u32>() else {
        return false;
    };
    if n == 0 || !n.is_power_of_two() {
        return false;
    }
    let log_n = n.trailing_zeros() as u8;
    let Ok(salt) = BASE64.decode(parts[4]) else {
        return false;
    };
    let Ok(expected) = BASE64.decode(parts[5]) else {
        return false;
    };
    if expected.is_empty() || expected.len() > 128 {
        return false;
    }
    let Ok(params) = ScryptParams::new(log_n, r, p, expected.len()) else {
        return false;
    };
    let mut derived = vec![0u8; expected.len()];
    if scrypt(plain.as_bytes(), &salt, &params, &mut derived).is_err() {
        return false;
    }
    derived.ct_eq(&expected).into()
}

/// Verifikasi PIN/Password secara constant-time: mendukung Argon2id (`$argon2...`)
/// maupun `scrypt$N$r$p$...` (dari seed Drizzle).
pub fn verify_secret(plain: &str, encoded_hash: &str) -> bool {
    if encoded_hash.starts_with("scrypt$") {
        return verify_scrypt(plain, encoded_hash);
    }
    let Ok(parsed) = PasswordHash::new(encoded_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok()
}

/// Generate token sesi kriptografis 32-byte acak (64 char hex).
pub fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Hash SHA-256 token sesi sebelum disimpan di tabel `user_sessions.token_hash`.
pub fn hash_session_token(raw_token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw_token.as_bytes());
    hex::encode(hasher.finalize())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_and_verifies_argon2id_secret() {
        let h = hash_secret("123456").unwrap();
        assert!(verify_secret("123456", &h));
        assert!(!verify_secret("654321", &h));
    }

    #[test]
    fn verifies_drizzle_node_scrypt_hash_format() {
        let salt = b"0123456789abcdef";
        let params = ScryptParams::new(14, 8, 1, 32).unwrap();
        let mut derived = [0u8; 32];
        scrypt(b"123456", salt, &params, &mut derived).unwrap();
        let stored = format!(
            "scrypt$16384$8$1${}${}",
            BASE64.encode(salt),
            BASE64.encode(derived)
        );
        assert!(verify_secret("123456", &stored));
        assert!(!verify_secret("000000", &stored));
    }

    #[test]
    fn session_tokens_are_unique_and_deterministically_hashed() {
        let t1 = generate_session_token();
        let t2 = generate_session_token();
        assert_eq!(t1.len(), 64);
        assert_ne!(t1, t2);
        assert_eq!(hash_session_token(&t1), hash_session_token(&t1));
        assert_ne!(hash_session_token(&t1), hash_session_token(&t2));
    }
}
