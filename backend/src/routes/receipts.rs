use std::env;
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::AuthUser;
use crate::domain::money::{MAX_PRINCIPAL_RP, MIN_PRINCIPAL_RP};
use crate::error::{ApiSuccess, AppError};
use crate::observability::pii::scrub_string_secrets;
use crate::reliability::rate_limit::WRITE_POLICY;
use crate::state::AppState;

const MAX_IMAGE_BASE64_LEN: usize = 5_600_000; // ~4 MB binary image
const MAX_RAW_TEXT_LEN: usize = 4_000;
const GEMINI_VISION_TIMEOUT_SECS: u64 = 8;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseReceiptRequest {
    pub image_base64: Option<String>,
    pub mime_type: Option<String>,
    pub raw_text: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseReceiptResponse {
    pub source: &'static str,
    pub confidence: &'static str,
    pub matched_product_id: Option<Uuid>,
    pub matched_product_name: Option<String>,
    pub principal_amount: Option<i64>,
    pub channel: String,
    pub payment_method: String,
    pub reference_no: Option<String>,
    pub note: String,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct ActiveProductRow {
    id: Uuid,
    code: String,
    name: String,
    category: String,
    cash_flow_direction: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiReceiptJson {
    product_code: Option<String>,
    product_hint: Option<String>,
    principal_amount: Option<i64>,
    channel: Option<String>,
    payment_method: Option<String>,
    reference_no: Option<String>,
    note: Option<String>,
    confidence: Option<String>,
}

fn is_allowed_mime(mime: &str) -> bool {
    matches!(mime, "image/jpeg" | "image/png" | "image/webp")
}

/// Mask nomor panjang (10–19 digit seperti nomor kartu ATM / rekening penuh / NIK)
/// menjadi `****1234` agar 100% patuh UU PDP (AGENTS.md aturan #7).
pub(crate) fn sanitize_receipt_text(input: &str) -> String {
    let scrubbed = scrub_string_secrets(input);
    let mut out = String::with_capacity(scrubbed.len());
    let chars: Vec<char> = scrubbed.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        if chars[i].is_ascii_digit() {
            let start = i;
            let mut digits = String::new();
            while i < chars.len()
                && (chars[i].is_ascii_digit() || chars[i] == '-' || chars[i] == ' ')
            {
                if chars[i].is_ascii_digit() {
                    digits.push(chars[i]);
                }
                i += 1;
            }
            if digits.len() >= 10 {
                let tail: String = digits
                    .chars()
                    .rev()
                    .take(4)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect();
                out.push_str(&format!("****{tail} "));
            } else {
                for c in &chars[start..i] {
                    out.push(*c);
                }
            }
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }

    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn sanitize_reference_no(raw: Option<&str>) -> Option<String> {
    let text = raw?.trim();
    if text.is_empty() {
        return None;
    }
    let clean: String = text
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '*' | '/'))
        .collect();
    if clean.is_empty() {
        return None;
    }
    let digit_count = clean.chars().filter(|c| c.is_ascii_digit()).count();
    if digit_count >= 10 {
        let tail: String = clean
            .chars()
            .filter(|c| c.is_ascii_digit())
            .rev()
            .take(4)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        return Some(format!("**{tail}"));
    }
    Some(clean.chars().take(32).collect())
}

fn normalize_channel(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_uppercase()).as_deref() {
        Some("EDC_FISIK") | Some("EDC") => "EDC_FISIK".to_string(),
        Some("BRILINK_MOBILE") | Some("MOBILE") => "BRILINK_MOBILE".to_string(),
        Some("LAINNYA") => "LAINNYA".to_string(),
        _ => "EDC_FISIK".to_string(),
    }
}

fn normalize_payment_method(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_uppercase()).as_deref() {
        Some("CASH") | Some("TUNAI") => "CASH".to_string(),
        Some("TRANSFER") => "TRANSFER".to_string(),
        Some("QRIS") => "QRIS".to_string(),
        Some("DEBIT_EDC") | Some("DEBIT") => "DEBIT_EDC".to_string(),
        _ => "CASH".to_string(),
    }
}

fn extract_rupiah_from_line(line: &str) -> Option<i64> {
    // Abaikan angka yang bagian dari tanggal / jam / nomor panjang (> 9 digit)
    let upper = line.to_ascii_uppercase();
    // Cari pola angka setelah Rp/IDR atau angka ribuan bertitik/berkoma
    let mut best: Option<i64> = None;

    let bytes = upper.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_digit() {
            let start = i;
            let mut has_sep = false;
            let mut digits = String::new();
            while i < bytes.len() {
                let b = bytes[i];
                if b.is_ascii_digit() {
                    digits.push(b as char);
                    i += 1;
                } else if (b == b'.' || b == b',')
                    && i + 1 < bytes.len()
                    && bytes[i + 1].is_ascii_digit()
                {
                    // Cek apakah bagian desimal `,00` atau `.00` di ujung angka
                    let rem_after = &upper[i + 1..];
                    let next_digits: String = rem_after
                        .chars()
                        .take_while(|c| c.is_ascii_digit())
                        .collect();
                    if next_digits.len() == 2 && (next_digits == "00") {
                        // Akhiri angka di sini, lewati sen `,00`
                        i += 3;
                        break;
                    }
                    has_sep = true;
                    i += 1;
                } else {
                    break;
                }
            }

            let prefix_window = &upper[start.saturating_sub(5)..start];
            let has_rp_prefix = prefix_window.contains("RP")
                || prefix_window.contains("IDR")
                || prefix_window.contains(':');

            if (has_sep || has_rp_prefix)
                && digits.len() >= 4
                && digits.len() <= 9
                && let Ok(val) = digits.parse::<i64>()
                && (MIN_PRINCIPAL_RP..=MAX_PRINCIPAL_RP).contains(&val)
                && best.is_none_or(|b| val > b)
            {
                best = Some(val);
            }
        } else {
            i += 1;
        }
    }

    best
}

fn match_product_by_keywords<'a>(
    text_upper: &str,
    products: &'a [ActiveProductRow],
) -> Option<&'a ActiveProductRow> {
    // 1. Cek kecocokan langsung nama atau kode produk
    for p in products {
        if text_upper.contains(&p.code.to_ascii_uppercase())
            || text_upper.contains(&p.name.to_ascii_uppercase())
        {
            return Some(p);
        }
    }

    // 2. Pemetaan kata kunci struk EDC / BRILink Mobile Indonesia
    let keyword_rules: &[(&[&str], &[&str])] = &[
        (
            &["TARIK TUNAI", "WITHDRAWAL", "CASH OUT", "TARIK"],
            &["TARIK"],
        ),
        (&["SETOR TUNAI", "DEPOSIT", "SETOR"], &["SETOR"]),
        (
            &[
                "ANTAR BANK",
                "BI-FAST",
                "BIFAST",
                "BCA",
                "MANDIRI",
                "BNI",
                "BSI",
                "CIMB",
            ],
            &["ANTAR_BANK", "ANTAR BANK"],
        ),
        (
            &["TRANSFER", "KIRIM UANG", "TRF"],
            &["TRANSFER_BRI", "TRANSFER"],
        ),
        (&["TOKEN", "PRABAYAR", "STROOM", "KWH"], &["TOKEN", "PLN"]),
        (
            &["TAGIHAN PLN", "PLN PASCA", "LISTRIK"],
            &["PLN", "LISTRIK"],
        ),
        (&["DANA"], &["DANA"]),
        (&["OVO"], &["OVO"]),
        (&["GOPAY", "GO-PAY"], &["GOPAY"]),
        (&["SHOPEEPAY", "SHOPEE"], &["SHOPEE"]),
        (&["LINKAJA"], &["LINKAJA"]),
        (&["BPJS"], &["BPJS"]),
        (&["PDAM", "AIR MINUM"], &["PDAM"]),
        (
            &["BRIZZI", "FLAZZ", "E-TOLL", "ETOLL", "E-MONEY"],
            &["BRIZZI", "EMONEY", "TOLL"],
        ),
        (
            &[
                "FIF",
                "ADIRA",
                "BAF",
                "WOM",
                "ANGSURAN",
                "CICILAN",
                "MULTIFINANCE",
            ],
            &["ANGSURAN", "ADIRA", "FIF"],
        ),
        (&["PAKET DATA", "KUOTA"], &["DATA", "PULSA"]),
        (&["PULSA", "TELKOMSEL", "INDOSAT", "XL", "TRI"], &["PULSA"]),
    ];

    for (receipt_terms, product_terms) in keyword_rules {
        if receipt_terms.iter().any(|kw| text_upper.contains(kw))
            && let Some(found) = products.iter().find(|p| {
                let hay = format!("{} {}", p.code, p.name).to_ascii_uppercase();
                product_terms.iter().any(|pt| hay.contains(pt))
            })
        {
            return Some(found);
        }
    }

    None
}

/// Parser deterministik murni (tanpa LLM) untuk teks struk EDC / BRILink Mobile / pesan transfer.
fn parse_receipt_text_deterministic(
    raw_text: &str,
    products: &[ActiveProductRow],
) -> ParseReceiptResponse {
    let upper = raw_text.to_ascii_uppercase();
    let matched_product = match_product_by_keywords(&upper, products);

    let mut priority_amount: Option<i64> = None;
    let mut fallback_amount: Option<i64> = None;
    let mut reference_no: Option<String> = None;

    for line in raw_text.lines() {
        let l_upper = line.to_ascii_uppercase();

        // Ekstrak nomor referensi aman (REF / RRN / TRACE / RESI)
        if reference_no.is_none()
            && (l_upper.contains("REF")
                || l_upper.contains("RRN")
                || l_upper.contains("TRACE")
                || l_upper.contains("RESI"))
            && let Some(after) = line.split([':', '=']).nth(1)
        {
            let token = after.split_whitespace().next();
            reference_no = sanitize_reference_no(token);
        }

        // Lewati baris biaya admin agar tidak tertukar dengan nominal pokok
        if l_upper.contains("ADMIN") || l_upper.contains("BIAYA") || l_upper.contains("FEE") {
            continue;
        }

        if let Some(val) = extract_rupiah_from_line(line) {
            let is_priority = l_upper.contains("NOMINAL")
                || l_upper.contains("JUMLAH")
                || l_upper.contains("AMOUNT")
                || l_upper.contains("POKOK")
                || l_upper.contains("TARIK")
                || l_upper.contains("TRANSFER")
                || l_upper.contains("SETOR")
                || l_upper.contains("TOTAL");
            if is_priority {
                if priority_amount.is_none_or(|p| val > p) {
                    priority_amount = Some(val);
                }
            } else if fallback_amount.is_none_or(|f| val > f) {
                fallback_amount = Some(val);
            }
        }
    }

    let principal_amount = priority_amount.or(fallback_amount);

    let channel = if upper.contains("BRILINK MOBILE")
        || upper.contains("BRIMO")
        || upper.contains("MOBILE")
        || upper.contains("APLIKASI")
    {
        "BRILINK_MOBILE".to_string()
    } else if upper.contains("EDC")
        || upper.contains("MINI ATM")
        || upper.contains("TERMINAL")
        || upper.contains("TID")
        || upper.contains("MID")
        || upper.contains("SWIPE")
    {
        "EDC_FISIK".to_string()
    } else if upper.contains("QRIS") {
        "LAINNYA".to_string()
    } else {
        "EDC_FISIK".to_string()
    };

    let payment_method = if upper.contains("QRIS") {
        "QRIS".to_string()
    } else if upper.contains("DEBIT")
        || upper.contains("KARTU")
        || upper.contains("CARD")
        || matched_product.is_some_and(|p| p.cash_flow_direction == "OUTFLOW")
    {
        "DEBIT_EDC".to_string()
    } else if upper.contains("TRANSFER REKENING") || upper.contains("NON TUNAI") {
        "TRANSFER".to_string()
    } else {
        "CASH".to_string()
    };

    let confidence = match (matched_product.is_some(), principal_amount.is_some()) {
        (true, true) => "HIGH",
        (true, false) | (false, true) => "MEDIUM",
        (false, false) => "LOW",
    };

    let note = if channel == "BRILINK_MOBILE" {
        "Hasil baca struk BRILink Mobile".to_string()
    } else {
        "Hasil baca struk EDC BRI".to_string()
    };

    let warning = if principal_amount.is_none() {
        Some(
            "Nominal belum terbaca otomatis dari teks struk. Masukkan nominal pokok secara manual, ya."
                .to_string(),
        )
    } else {
        None
    };

    ParseReceiptResponse {
        source: "DETERMINISTIC_TEXT",
        confidence,
        matched_product_id: matched_product.map(|p| p.id),
        matched_product_name: matched_product.map(|p| p.name.clone()),
        principal_amount,
        channel,
        payment_method,
        reference_no,
        note,
        warning,
    }
}

async fn try_gemini_vision_receipt(
    state: &AppState,
    image_base64: &str,
    mime_type: &str,
    products: &[ActiveProductRow],
) -> Option<ParseReceiptResponse> {
    let api_key = env::var("GEMINI_API_KEY").ok()?;
    if api_key.trim().is_empty() {
        return None;
    }

    let model = env::var("GEMINI_MODEL").unwrap_or_else(|_| "gemini-2.5-flash".to_string());
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    );

    let catalog_lines: String = products
        .iter()
        .map(|p| format!("- {} ({}, kategori: {})", p.code, p.name, p.category))
        .collect::<Vec<_>>()
        .join("\n");

    let prompt = format!(
        "Anda adalah pembaca struk keuangan internal agen BRILink (LinKas). \
         Baca foto struk mesin EDC BRI, screenshot BRILink Mobile, atau bukti transaksi ini dan ekstrak HANYA ringkasan pencatatan transaksi. \
         ATURAN PRIVASI WAJIB: JANGAN PERNAH menyertakan nomor rekening penuh, nomor kartu ATM penuh, NIK, atau nama/HP pribadi nasabah. \
         Pilih productCode paling cocok dari daftar berikut:\n{catalog_lines}\n\
         Balas HANYA JSON valid dengan format:\n\
         {{\"productCode\":\"KODE_ATAU_NULL\",\"productHint\":\"nama layanan\",\"principalAmount\":500000,\"channel\":\"EDC_FISIK|BRILINK_MOBILE|LAINNYA\",\"paymentMethod\":\"CASH|TRANSFER|QRIS|DEBIT_EDC\",\"referenceNo\":\"REF1234_ATAU_NULL\",\"note\":\"ringkasan singkat tanpa PII\",\"confidence\":\"HIGH|MEDIUM|LOW\"}}"
    );

    let req_body = serde_json::json!({
        "contents": [{
            "parts": [
                { "text": prompt },
                {
                    "inlineData": {
                        "mimeType": mime_type,
                        "data": image_base64
                    }
                }
            ]
        }],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json"
        }
    });

    let result = state
        .gemini_breaker
        .execute(|| async {
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(GEMINI_VISION_TIMEOUT_SECS))
                .build()
                .map_err(|e| e.to_string())?;

            let resp = client
                .post(&url)
                .json(&req_body)
                .send()
                .await
                .map_err(|e| e.to_string())?;

            if !resp.status().is_success() {
                return Err(format!("Gemini Vision HTTP {}", resp.status()));
            }

            let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
            let text = json["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .ok_or_else(|| "Empty Gemini Vision response".to_string())?;

            serde_json::from_str::<GeminiReceiptJson>(text).map_err(|e| e.to_string())
        })
        .await;

    let parsed = match result {
        Ok(p) => p,
        Err(err) => {
            tracing::warn!(
                domain = "transaction",
                reason = %err,
                "Gemini Vision receipt scan unavailable, falling back cleanly"
            );
            return None;
        }
    };

    let matched = parsed
        .product_code
        .as_deref()
        .and_then(|code| {
            let up = code.trim().to_ascii_uppercase();
            products.iter().find(|p| p.code.eq_ignore_ascii_case(&up))
        })
        .or_else(|| {
            parsed
                .product_hint
                .as_deref()
                .and_then(|h| match_product_by_keywords(&h.to_ascii_uppercase(), products))
        });

    let principal_amount = parsed
        .principal_amount
        .filter(|v| (MIN_PRINCIPAL_RP..=MAX_PRINCIPAL_RP).contains(v));

    let confidence = match parsed
        .confidence
        .as_deref()
        .map(str::to_ascii_uppercase)
        .as_deref()
    {
        Some("HIGH") => "HIGH",
        Some("MEDIUM") => "MEDIUM",
        _ => "LOW",
    };

    let safe_note = parsed
        .note
        .as_deref()
        .map(sanitize_receipt_text)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Hasil scan foto struk".to_string())
        .chars()
        .take(180)
        .collect();

    Some(ParseReceiptResponse {
        source: "GEMINI_VISION",
        confidence,
        matched_product_id: matched.map(|p| p.id),
        matched_product_name: matched.map(|p| p.name.clone()),
        principal_amount,
        channel: normalize_channel(parsed.channel.as_deref()),
        payment_method: normalize_payment_method(parsed.payment_method.as_deref()),
        reference_no: sanitize_reference_no(parsed.reference_no.as_deref()),
        note: safe_note,
        warning: None,
    })
}

/// POST /api/v1/receipts/parse — Baca foto struk EDC / BRILink Mobile (Gemini Vision)
/// atau teks struk (parser deterministik) untuk mengisi form transaksi cepat (`SCR-03`).
/// Tanpa menyimpan foto/PII nasabah ke database (UU PDP).
pub async fn parse_receipt_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<ParseReceiptRequest>,
) -> Result<Json<ApiSuccess<ParseReceiptResponse>>, AppError> {
    let rl = state.rate_limiter.check(WRITE_POLICY, &user.id.to_string());
    if !rl.allowed {
        return Err(AppError::RateLimited {
            retry_after_secs: rl.retry_after_secs,
        });
    }

    let has_image = payload
        .image_base64
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty());
    let has_text = payload
        .raw_text
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty());

    if !has_image && !has_text {
        return Err(AppError::validation(
            "Unggah foto struk atau tempel teks struk terlebih dahulu.",
            None,
        ));
    }

    if let Some(ref b64) = payload.image_base64 {
        if b64.len() > MAX_IMAGE_BASE64_LEN {
            return Err(AppError::validation(
                "Ukuran foto struk maksimal 4 MB. Gunakan foto lebih ringan, ya.",
                None,
            ));
        }
        let mime = payload.mime_type.as_deref().unwrap_or("");
        if !is_allowed_mime(mime) {
            return Err(AppError::validation(
                "Format foto harus JPG, PNG, atau WebP.",
                None,
            ));
        }
    }

    if let Some(ref txt) = payload.raw_text
        && txt.chars().count() > MAX_RAW_TEXT_LEN
    {
        return Err(AppError::validation(
            "Teks struk terlalu panjang (maksimal 4.000 karakter).",
            None,
        ));
    }

    let pool = state.require_db()?;
    let products = sqlx::query_as::<_, ActiveProductRow>(
        "SELECT id, code, name, category, cash_flow_direction
         FROM products
         WHERE is_active = TRUE
         ORDER BY is_favorite DESC, sort_order ASC, name ASC",
    )
    .fetch_all(pool)
    .await?;

    // 1. Jika ada foto & GEMINI_API_KEY aktif -> baca via Gemini 2.5 Flash Vision
    if has_image
        && let (Some(b64), Some(mime)) = (
            payload.image_base64.as_deref(),
            payload.mime_type.as_deref(),
        )
        && let Some(vision_res) =
            try_gemini_vision_receipt(&state, b64.trim(), mime, &products).await
    {
        return Ok(Json(ApiSuccess { data: vision_res }));
    }

    // 2. Jika ada teks struk (dari salin teks / contoh demo / OCR) -> parser deterministik
    if has_text && let Some(txt) = payload.raw_text.as_deref() {
        let parsed = parse_receipt_text_deterministic(txt, &products);
        return Ok(Json(ApiSuccess { data: parsed }));
    }

    // 3. Fallback ramah saat foto diunggah tetapi GEMINI_API_KEY belum dipasang di server
    Ok(Json(ApiSuccess {
        data: ParseReceiptResponse {
            source: "MANUAL_FALLBACK",
            confidence: "LOW",
            matched_product_id: None,
            matched_product_name: None,
            principal_amount: None,
            channel: "EDC_FISIK".to_string(),
            payment_method: "CASH".to_string(),
            reference_no: None,
            note: "Foto struk terlampir secara lokal".to_string(),
            warning: Some(
                "Pembacaan foto otomatis membutuhkan GEMINI_API_KEY aktif di server. Anda tetap dapat menempel teks struk atau mengisi nominal langsung di bawah."
                    .to_string(),
            ),
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_products() -> Vec<ActiveProductRow> {
        vec![
            ActiveProductRow {
                id: Uuid::new_v4(),
                code: "TARIK_TUNAI".to_string(),
                name: "Tarik Tunai".to_string(),
                category: "PERBANKAN".to_string(),
                cash_flow_direction: "OUTFLOW".to_string(),
            },
            ActiveProductRow {
                id: Uuid::new_v4(),
                code: "TRANSFER_ANTAR_BANK".to_string(),
                name: "Transfer Antar Bank".to_string(),
                category: "PERBANKAN".to_string(),
                cash_flow_direction: "INFLOW".to_string(),
            },
            ActiveProductRow {
                id: Uuid::new_v4(),
                code: "TOKEN_PLN".to_string(),
                name: "Token PLN".to_string(),
                category: "TAGIHAN_PPOB".to_string(),
                cash_flow_direction: "INFLOW".to_string(),
            },
        ]
    }

    #[test]
    fn parses_edc_tarik_tunai_slip_and_masks_card_number() {
        let products = sample_products();
        let slip = "BRI LINK MINI ATM EDC\nTID: 10293844\nTARIK TUNAI DEBIT\nCARD: 5221 8400 1234 9876\nNO. REF: REF8821\nNOMINAL: Rp 500.000\nADMIN: Rp 10.000\nBERHASIL";

        let res = parse_receipt_text_deterministic(slip, &products);
        assert_eq!(res.source, "DETERMINISTIC_TEXT");
        assert_eq!(res.confidence, "HIGH");
        assert_eq!(res.matched_product_name.as_deref(), Some("Tarik Tunai"));
        assert_eq!(res.principal_amount, Some(500_000));
        assert_eq!(res.channel, "EDC_FISIK");
        assert_eq!(res.payment_method, "DEBIT_EDC");
        assert_eq!(res.reference_no.as_deref(), Some("REF8821"));
    }

    #[test]
    fn parses_brilink_mobile_transfer_antar_bank_slip() {
        let products = sample_products();
        let slip = "BRILink Mobile\nTransaksi Berhasil\nTransfer Antar Bank BCA\nNo. Ref: 991248\nJumlah: Rp1.500.000,00\nBiaya Admin: Rp10.000";

        let res = parse_receipt_text_deterministic(slip, &products);
        assert_eq!(
            res.matched_product_name.as_deref(),
            Some("Transfer Antar Bank")
        );
        assert_eq!(res.principal_amount, Some(1_500_000));
        assert_eq!(res.channel, "BRILINK_MOBILE");
        assert_eq!(res.payment_method, "CASH");
        assert_eq!(res.reference_no.as_deref(), Some("991248"));
    }

    #[test]
    fn masks_long_account_numbers_for_uu_pdp_compliance() {
        assert_eq!(
            sanitize_reference_no(Some("0012345678901234")),
            Some("**1234".to_string())
        );
        let safe = sanitize_receipt_text("Transfer ke rek 1234567890123456 selesai");
        assert!(!safe.contains("1234567890123456"));
        assert!(safe.contains("****3456"));
    }
}
