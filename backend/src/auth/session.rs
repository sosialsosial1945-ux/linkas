use axum::http::header::COOKIE;
use axum::http::{HeaderMap, HeaderValue};

pub const SESSION_COOKIE_NAME: &str = "linkkas_session";
pub const STAFF_SESSION_TTL_SECS: i64 = 12 * 60 * 60; // 12 jam shift kasir
pub const OWNER_SESSION_TTL_SECS: i64 = 24 * 60 * 60; // 24 jam Owner

/// Ekstrak nilai cookie `linkkas_session` dari header HTTP request.
pub fn extract_session_token(headers: &HeaderMap) -> Option<String> {
    for val in headers.get_all(COOKIE) {
        let Ok(raw) = val.to_str() else {
            continue;
        };
        for pair in raw.split(';') {
            let trimmed = pair.trim();
            if let Some((name, value)) = trimmed.split_once('=')
                && name.trim() == SESSION_COOKIE_NAME
            {
                let token = value.trim();
                if !token.is_empty() {
                    return Some(token.to_string());
                }
            }
        }
    }
    None
}

/// Susun header `Set-Cookie` HttpOnly + SameSite=Lax (+ Secure di produksi).
pub fn build_set_cookie_header(token: &str, max_age_secs: i64, secure: bool) -> HeaderValue {
    let secure_flag = if secure { "; Secure" } else { "" };
    let val = format!(
        "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age_secs}{secure_flag}"
    );
    HeaderValue::from_str(&val).expect("valid Set-Cookie header")
}

/// Hapus cookie sesi saat logout.
pub fn build_clear_cookie_header(secure: bool) -> HeaderValue {
    let secure_flag = if secure { "; Secure" } else { "" };
    let val =
        format!("{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure_flag}");
    HeaderValue::from_str(&val).expect("valid clear Set-Cookie header")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_session_cookie_among_multiple_cookies() {
        let mut headers = HeaderMap::new();
        headers.insert(
            COOKIE,
            HeaderValue::from_static("theme=light; linkkas_session=abc123def; foo=bar"),
        );
        assert_eq!(
            extract_session_token(&headers).as_deref(),
            Some("abc123def")
        );
    }

    #[test]
    fn builds_secure_and_local_cookies_correctly() {
        let prod = build_set_cookie_header("tok123", 3600, true);
        let prod_str = prod.to_str().unwrap();
        assert!(prod_str.contains("HttpOnly"));
        assert!(prod_str.contains("SameSite=Lax"));
        assert!(prod_str.contains("Secure"));

        let dev = build_set_cookie_header("tok123", 3600, false);
        assert!(!dev.to_str().unwrap().contains("Secure"));
    }
}
