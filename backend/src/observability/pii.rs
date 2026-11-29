use std::collections::HashMap;

/// Lapis pertama penyaringan PII (UU PDP — AGENTS.md aturan #7 & docs/09 bagian 6).
/// Memblokir PIN, password, OTP, nomor WA/HP, payload QRIS EMV, NIK, rekening/kartu,
/// token/secret, serta info query DB mentah.
pub fn is_forbidden_pii_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "pin"
            | "password"
            | "password_hash"
            | "passwordhash"
            | "passphrase"
            | "user.pin"
            | "user.password"
            | "otp"
            | "otp_code"
            | "otpcode"
            | "verification_code"
            | "verificationcode"
            | "auth.otp"
            | "wa"
            | "whatsapp"
            | "no_wa"
            | "nowa"
            | "no_hp"
            | "nohp"
            | "hp"
            | "phone"
            | "phone_number"
            | "phonenumber"
            | "mobile"
            | "msisdn"
            | "customer.phone"
            | "customer.wa"
            | "customer.account_number"
            | "customer.card_number"
            | "customer.nik"
            | "account_number"
            | "accountnumber"
            | "card_number"
            | "cardnumber"
            | "nik"
            | "ktp"
            | "qris_payload"
            | "qrispayload"
            | "qris_raw"
            | "qrisraw"
            | "qris_data"
            | "qris_string"
            | "qr_payload"
            | "qr_string"
            | "emv_payload"
            | "emvpayload"
            | "payment.qris_payload"
            | "secret"
            | "token"
            | "access_token"
            | "refresh_token"
            | "session_secret"
            | "session_id"
            | "sessionid"
            | "api_key"
            | "apikey"
            | "x-api-key"
            | "private_key"
            | "authorization"
            | "cookie"
            | "cookies"
            | "set-cookie"
            | "db.user"
            | "db.statement"
            | "http.request.header.authorization"
            | "http.request.header.cookie"
            | "http.request.header.x_api_key"
            | "http.response.header.set_cookie"
    ) || lower.contains("password")
        || lower.contains("passphrase")
        || lower.contains("secret")
        || lower.contains("private_key")
        || lower.contains("api_key")
        || lower.contains("apikey")
        || lower.contains("token")
        || lower.ends_with(".pin")
        || lower.ends_with("_pin")
        || lower.ends_with(".otp")
        || lower.ends_with("_otp")
        || lower.contains("otp_code")
        || lower.contains("otpcode")
        || lower.contains("verification_code")
        || lower.contains("whatsapp")
        || lower.contains("phone")
        || lower.ends_with(".wa")
        || lower.ends_with("_wa")
        || lower.ends_with(".hp")
        || lower.ends_with("_hp")
        || lower.contains("qris_payload")
        || lower.contains("qrispayload")
        || lower.contains("qris_raw")
        || lower.contains("qrisraw")
        || lower.contains("qris_data")
        || lower.contains("qris_string")
        || lower.contains("qr_payload")
        || lower.contains("qr_string")
        || lower.contains("emv_payload")
        || lower.contains("emvpayload")
        || lower.contains("card_number")
        || lower.contains("cardnumber")
        || lower.contains("account_number")
        || lower.contains("accountnumber")
        || lower.contains("authorization")
        || lower.contains("cookie")
}

/// Label yang DILARANG keras muncul di metrik Prometheus/Grafana
/// (password/secret/PII, identitas admin/owner/user, IP private/client/server, kardinalitas tinggi).
pub fn is_forbidden_metric_label(key: &str) -> bool {
    if is_forbidden_pii_key(key) {
        return true;
    }
    let lower = key.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "admin_id"
            | "admin.id"
            | "adminid"
            | "owner_id"
            | "owner.id"
            | "ownerid"
            | "user_id"
            | "user.id"
            | "userid"
            | "user_code"
            | "user.code"
            | "usercode"
            | "username"
            | "user.name"
            | "email"
            | "process.owner"
            | "process.command_args"
            | "server.address"
            | "server.port"
            | "client.address"
            | "client.port"
            | "network.peer.address"
            | "network.peer.port"
            | "network.local.address"
            | "network.local.port"
            | "net.peer.ip"
            | "net.peer.name"
            | "net.host.ip"
            | "net.host.name"
            | "host.ip"
            | "host.name"
            | "ip"
            | "ip_address"
            | "transaction_id"
            | "transaction.id"
            | "nominal"
            | "amount"
    ) || lower.contains("admin")
        || lower.contains("owner")
        || lower.contains("user_id")
        || lower.contains("user.id")
        || lower.contains("user_code")
        || lower.contains("username")
        || lower.contains("email")
        || lower.ends_with(".ip")
        || lower.ends_with("_ip")
        || lower.ends_with(".address")
}

/// Menghapus kredensial & data sensitif inline dari string bebas (URL DB/Redis,
/// Bearer/Basic token, payload EMVCo QRIS, pola key=value/key:value sensitif,
/// dan nomor HP/WhatsApp Indonesia) sebelum dikirim ke log/trace/Sentry.
pub fn scrub_string_secrets(input: &str) -> String {
    let step1 = redact_uri_credentials(input);
    let step2 = redact_auth_schemes(&step1);
    let step3 = redact_qris_emv(&step2);
    let step4 = redact_inline_kv(&step3);
    redact_indonesian_phones(&step4)
}

fn redact_uri_credentials(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(scheme_pos) = rest.find("://") {
        let after_scheme = &rest[scheme_pos + 3..];
        let token_end = after_scheme
            .find(|c: char| c.is_whitespace() || matches!(c, '/' | '?' | '#' | '"' | '\''))
            .unwrap_or(after_scheme.len());
        let authority = &after_scheme[..token_end];
        if let Some(at_pos) = authority.rfind('@') {
            let userinfo = &authority[..at_pos];
            if userinfo.contains(':') {
                out.push_str(&rest[..scheme_pos + 3]);
                out.push_str("[REDACTED]:[REDACTED]");
                out.push_str(&authority[at_pos..]);
                rest = &after_scheme[token_end..];
                continue;
            }
        }
        out.push_str(&rest[..scheme_pos + 3]);
        rest = after_scheme;
    }
    out.push_str(rest);
    out
}

fn redact_auth_schemes(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let rem = &input[i..];
        let matched_len = if rem.len() >= 7
            && rem[..6].eq_ignore_ascii_case("bearer")
            && rem.as_bytes()[6].is_ascii_whitespace()
        {
            Some(6)
        } else if rem.len() >= 6
            && rem[..5].eq_ignore_ascii_case("basic")
            && rem.as_bytes()[5].is_ascii_whitespace()
        {
            Some(5)
        } else {
            None
        };

        let at_word_boundary = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if let Some(kw_len) = matched_len
            && at_word_boundary
        {
            out.push_str(&rem[..kw_len]);
            out.push(' ');
            let mut j = i + kw_len;
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            let token_start = j;
            while j < bytes.len()
                && !bytes[j].is_ascii_whitespace()
                && !matches!(bytes[j], b',' | b';' | b'"' | b'\'' | b'&')
            {
                j += 1;
            }
            if j > token_start {
                out.push_str("[REDACTED]");
                i = j;
                continue;
            }
        }
        let ch = rem.chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_qris_emv(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let at_boundary = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if at_boundary && input[i..].starts_with("000201") {
            let mut j = i;
            while j < bytes.len()
                && !bytes[j].is_ascii_whitespace()
                && !matches!(bytes[j], b'"' | b'\'' | b'&' | b',' | b';')
            {
                j += 1;
            }
            if j - i >= 30 {
                out.push_str("[REDACTED_QRIS]");
                i = j;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

const SENSITIVE_KV_PREFIXES: &[&str] = &[
    "password",
    "passphrase",
    "secret",
    "token",
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "qris_payload",
    "qrispayload",
    "qris_raw",
    "qrisraw",
    "whatsapp",
    "otp_code",
    "otpcode",
    "no_wa",
    "nowa",
    "no_hp",
    "nohp",
    "phone",
    "otp",
    "pin",
    "wa",
];

fn redact_inline_kv(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let at_boundary = i == 0 || !(bytes[i - 1].is_ascii_alphanumeric() || bytes[i - 1] == b'_');
        if at_boundary {
            let rem = &input[i..];
            let mut matched = None;
            for &kw in SENSITIVE_KV_PREFIXES {
                if rem.len() > kw.len() && rem[..kw.len()].eq_ignore_ascii_case(kw) {
                    let mut j = kw.len();
                    while j < rem.len() && rem.as_bytes()[j] == b' ' {
                        j += 1;
                    }
                    if j < rem.len() && matches!(rem.as_bytes()[j], b'=' | b':') {
                        matched = Some((kw.len(), j));
                        break;
                    }
                }
            }
            if let Some((_kw_len, sep_rel)) = matched {
                let sep_idx = i + sep_rel;
                let mut val_start = sep_idx + 1;
                while val_start < bytes.len() && bytes[val_start] == b' ' {
                    val_start += 1;
                }
                let mut val_end = val_start;
                while val_end < bytes.len()
                    && !bytes[val_end].is_ascii_whitespace()
                    && !matches!(bytes[val_end], b'&' | b',' | b';' | b'"' | b'\'')
                {
                    val_end += 1;
                }
                if val_end > val_start {
                    out.push_str(&input[i..val_start]);
                    out.push_str("[REDACTED]");
                    i = val_end;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn redact_indonesian_phones(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let at_boundary = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if at_boundary {
            let prefix_len = if input[i..].starts_with("+62") {
                Some(3)
            } else if input[i..].starts_with("62") {
                Some(2)
            } else if bytes[i] == b'0' {
                Some(1)
            } else {
                None
            };

            if let Some(plen) = prefix_len {
                let mut j = i + plen;
                if plen >= 2 && j < bytes.len() && matches!(bytes[j], b' ' | b'-') {
                    j += 1;
                }
                if j + 1 < bytes.len() && bytes[j] == b'8' && (b'1'..=b'9').contains(&bytes[j + 1])
                {
                    let mut digits = 2usize; // "8" + next digit
                    let mut k = j + 2;
                    let mut last_digit_end = k;
                    while k < bytes.len() && digits < 13 {
                        if bytes[k].is_ascii_digit() {
                            digits += 1;
                            k += 1;
                            last_digit_end = k;
                        } else if matches!(bytes[k], b' ' | b'-')
                            && k + 1 < bytes.len()
                            && bytes[k + 1].is_ascii_digit()
                        {
                            k += 1;
                        } else {
                            break;
                        }
                    }
                    let end_boundary = last_digit_end == bytes.len()
                        || !bytes[last_digit_end].is_ascii_alphanumeric();
                    if (9..=13).contains(&digits) && end_boundary {
                        out.push_str("[REDACTED_PHONE]");
                        i = last_digit_end;
                        continue;
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

pub fn sanitize_attributes(attrs: HashMap<String, String>) -> HashMap<String, String> {
    attrs
        .into_iter()
        .filter(|(k, _)| !is_forbidden_pii_key(k))
        .map(|(k, v)| (k, scrub_string_secrets(&v)))
        .collect()
}

pub fn sanitize_metric_attributes(attrs: HashMap<String, String>) -> HashMap<String, String> {
    attrs
        .into_iter()
        .filter(|(k, _)| !is_forbidden_metric_label(k))
        .map(|(k, v)| (k, scrub_string_secrets(&v)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_forbidden_pii_attributes() {
        let mut raw = HashMap::new();
        raw.insert("outlet.id".into(), "G1".into());
        raw.insert("user.pin".into(), "123456".into());
        raw.insert("customer.card_number".into(), "4111222233334444".into());
        raw.insert("no_wa".into(), "081234567890".into());
        raw.insert("otp_code".into(), "482910".into());
        raw.insert(
            "qris_payload".into(),
            "00020101021126610014COM.GO-JEK.WWW01189360091431234567890210G1234567896304ABCD".into(),
        );
        raw.insert("payment.method".into(), "QRIS".into());
        raw.insert("product.code".into(), "TARIK_TUNAI".into());

        let clean = sanitize_attributes(raw);
        assert_eq!(clean.len(), 3);
        assert_eq!(clean.get("outlet.id").map(String::as_str), Some("G1"));
        assert_eq!(
            clean.get("payment.method").map(String::as_str),
            Some("QRIS")
        );
        assert!(!clean.contains_key("user.pin"));
        assert!(!clean.contains_key("customer.card_number"));
        assert!(!clean.contains_key("no_wa"));
        assert!(!clean.contains_key("otp_code"));
        assert!(!clean.contains_key("qris_payload"));
    }

    #[test]
    fn scrubs_inline_secrets_wa_otp_qris_and_uri_credentials() {
        let qris = "00020101021126610014COM.GO-JEK.WWW01189360091431234567890210G1234567896304ABCD";
        let raw = format!(
            "DB postgresql://admin:superpass@db:5432/app Bearer secretTok123 WA +62 812-3456-7890 / 085712345678 otp=998877 QR {qris}"
        );
        let clean = scrub_string_secrets(&raw);
        assert!(!clean.contains("superpass"));
        assert!(!clean.contains("secretTok123"));
        assert!(!clean.contains("812-3456-7890"));
        assert!(!clean.contains("085712345678"));
        assert!(!clean.contains("998877"));
        assert!(!clean.contains("000201"));
        assert!(clean.contains("[REDACTED]"));
        assert!(clean.contains("[REDACTED_PHONE]"));
        assert!(clean.contains("[REDACTED_QRIS]"));
    }

    #[test]
    fn strips_admin_user_ip_and_secrets_from_metric_labels() {
        let mut raw = HashMap::new();
        raw.insert("outlet_code".into(), "G1".into());
        raw.insert("route".into(), "auth.login".into());
        raw.insert("admin_id".into(), "OWN-01".into());
        raw.insert("user_id".into(), "uuid-1".into());
        raw.insert("process.owner".into(), "root".into());
        raw.insert("client.address".into(), "192.168.1.50".into());
        raw.insert("password".into(), "secret".into());

        let clean = sanitize_metric_attributes(raw);
        assert_eq!(clean.len(), 2);
        assert_eq!(clean.get("outlet_code").map(String::as_str), Some("G1"));
        assert_eq!(clean.get("route").map(String::as_str), Some("auth.login"));
    }
}
