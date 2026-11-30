//! KASIR — "Progres & Strategi" untuk dashboard Kasir (gerai sendiri saja).
//!
//! Endpoint, fakta, prompt, dan cache Kasir terpisah dari Owner (A10).
//! - GET /api/v1/kasir/insight[?outletId=]
//!   STAFF: selalu gerai sesi; `outletId` lain ditolak 403 (BR-10).
//!   OWNER (membuka portal kasir): wajib `outletId`.
//!
//! Fakta kasir TIDAK memuat profit/fee/biaya/margin (kecuali `SHOW_PROFIT_TO_KASIR=true`),
//! data gerai lain, peringkat, atau rata-rata semua gerai.

use std::env;

use axum::Json;
use axum::extract::{Query, State};
use chrono::{DateTime, Datelike, Duration as ChronoDuration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::AuthUser;
use crate::domain::insight_guard::{
    self, Fact, GuardConfig, InsightBody, InsightPoint, change, hour_window, pct_label,
};
use crate::domain::lifecycle::UserRole;
use crate::domain::money::format_rupiah;
use crate::error::{ApiSuccess, AppError};
use crate::routes::insight_ai::{self, CallContext};
use crate::state::AppState;

const KASIR_CATEGORIES: [&str; 4] = ["KAS_SALDO", "STOK_RETAIL", "JADWAL_ISTIRAHAT", "PENCATATAN"];
const KASIR_BANNED_BASE: [&str; 27] = [
    "turun drastis",
    "buruk",
    "kurang",
    "malas",
    "lambat",
    "promosi",
    "diskon",
    "naikkan",
    "turunkan",
    "harga",
    "tarif",
    "tambah layanan",
    "layanan baru",
    "perluas",
    "tingkatkan pelayanan",
    "kompetitor",
    "pesaing",
    "cuaca",
    "hujan",
    "ekonomi",
    "gerai lain",
    "peringkat",
    "rata-rata gerai",
    "semua gerai",
    "izin owner",
    "inflasi",
    "musim",
];
const KASIR_BANNED_PROFIT: [&str; 7] = [
    "keuntungan",
    "laba",
    "profit",
    "fee",
    "margin",
    "biaya admin",
    "modal",
];
const MIN_ACTIVE_DAYS: i64 = 7;
const MIN_TX_7D: i64 = 20;
const WEEKDAYS: [&str; 7] = [
    "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu",
];

fn show_profit_to_kasir() -> bool {
    env::var("SHOW_PROFIT_TO_KASIR")
        .map(|v| v.eq_ignore_ascii_case("true") || v == "1")
        .unwrap_or(false)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KasirInsightQuery {
    pub outlet_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KasirInsightResponse {
    pub outlet_id: Uuid,
    /// `READY` | `INSUFFICIENT`
    pub status: String,
    /// `AI` | `FACTS_ONLY` | `INSUFFICIENT`
    pub source: String,
    pub generated_at: DateTime<Utc>,
    /// Data dihitung per jam ini (WIB) untuk "hari ini vs kemarin".
    pub as_of: String,
    pub progres: Vec<InsightPoint>,
    pub strategi: Vec<InsightPoint>,
    pub facts: Vec<Fact>,
    pub message: Option<String>,
}

fn fact(id: &str, label: String, value: String) -> Fact {
    Fact {
        id: id.to_string(),
        label,
        value,
        compare_label: None,
        compare_value: None,
        change_pct: None,
        direction: None,
    }
}

fn per_day(v: f64) -> String {
    let r = (v * 10.0).round() / 10.0;
    if (r - r.round()).abs() < 0.05 {
        format!("{}", r.round() as i64)
    } else {
        format!("{r:.1}").replace('.', ",")
    }
}

pub async fn build(
    state: &AppState,
    outlet_id: Uuid,
    today: NaiveDate,
) -> Result<KasirInsightResponse, AppError> {
    let pool = state.require_db()?;
    let ctx = CallContext {
        role: "KASIR",
        outlet_id,
        period: "harian",
        business_date: today,
    };
    let d = today - ChronoDuration::days(1); // hari bisnis lengkap terakhir ("per 06.00")

    let base = KasirInsightResponse {
        outlet_id,
        status: "READY".to_string(),
        source: "FACTS_ONLY".to_string(),
        generated_at: Utc::now(),
        as_of: "06.00".to_string(),
        progres: vec![],
        strategi: vec![],
        facts: vec![],
        message: None,
    };

    let first_tx = sqlx::query_scalar::<_, Option<NaiveDate>>(
        "SELECT MIN(business_date) FROM transactions WHERE outlet_id = $1 AND status = 'POSTED'",
    )
    .bind(outlet_id)
    .fetch_one(pool)
    .await?;
    // Jumlah transaksi harian gerai ini (35 hari terakhir s.d. kemarin).
    let daily = sqlx::query_as::<_, (NaiveDate, i64)>(
        "SELECT business_date, COUNT(*)::bigint FROM transactions
         WHERE outlet_id = $1 AND status = 'POSTED' AND business_date >= $2 AND business_date <= $3
         GROUP BY 1",
    )
    .bind(outlet_id)
    .bind(d - ChronoDuration::days(34))
    .bind(d)
    .fetch_all(pool)
    .await?;
    let count_on = |day: NaiveDate| {
        daily
            .iter()
            .find(|(x, _)| *x == day)
            .map(|(_, c)| *c)
            .unwrap_or(0)
    };
    let sum_range = |a: NaiveDate, b: NaiveDate| {
        daily
            .iter()
            .filter(|(x, _)| *x >= a && *x <= b)
            .map(|(_, c)| *c)
            .sum::<i64>()
    };

    let week = sum_range(d - ChronoDuration::days(6), d);
    let active_days = first_tx.map(|f| (d - f).num_days() + 1).unwrap_or(0);
    if active_days < MIN_ACTIVE_DAYS || week < MIN_TX_7D {
        insight_ai::log_call(
            state,
            &ctx,
            0,
            None,
            None,
            0,
            "SKIPPED",
            Some("data belum cukup"),
        )
        .await;
        return Ok(KasirInsightResponse {
            status: "INSUFFICIENT".to_string(),
            source: "INSUFFICIENT".to_string(),
            message: Some("Progres dan strategi akan muncul setelah 7 hari transaksi.".to_string()),
            ..base
        });
    }

    let mut facts: Vec<Fact> = Vec::new();
    let wd = WEEKDAYS[d.weekday().num_days_from_monday() as usize];

    // Hari ini (lengkap terakhir) vs hari sebelumnya.
    let (a, b) = (count_on(d), count_on(d - ChronoDuration::days(1)));
    let (pct, dir) = change(a, b);
    facts.push(Fact {
        compare_label: Some("Hari sebelumnya".to_string()),
        compare_value: Some(b.to_string()),
        change_pct: pct,
        direction: Some(dir),
        ..fact("K_DAY", format!("Transaksi kemarin ({wd})"), a.to_string())
    });
    // Minggu ini vs minggu lalu.
    let prev_week = sum_range(d - ChronoDuration::days(13), d - ChronoDuration::days(7));
    let (pct, dir) = change(week, prev_week);
    facts.push(Fact {
        compare_label: Some("7 hari sebelumnya".to_string()),
        compare_value: Some(prev_week.to_string()),
        change_pct: pct,
        direction: Some(dir),
        ..fact(
            "K_WEEK",
            "Transaksi 7 hari terakhir".to_string(),
            week.to_string(),
        )
    });
    // vs rata-rata hari yang sama 4 minggu.
    let same: Vec<i64> = (1..=4)
        .map(|w| count_on(d - ChronoDuration::days(7 * w)))
        .collect();
    let avg_same = same.iter().sum::<i64>() as f64 / 4.0;
    let dow_pct = if avg_same > 0.0 {
        Some(((a as f64 - avg_same) / avg_same * 1000.0).round() / 10.0)
    } else {
        None
    };
    facts.push(Fact {
        compare_label: Some(format!("Rata-rata {wd} 4 minggu sebelumnya")),
        compare_value: Some(per_day(avg_same)),
        change_pct: dow_pct,
        direction: dow_pct.map(|p| {
            if p > 0.0 {
                "up"
            } else if p < 0.0 {
                "down"
            } else {
                "flat"
            }
            .to_string()
        }),
        ..fact("K_DOW", format!("Transaksi kemarin ({wd})"), a.to_string())
    });

    // Jenis transaksi paling bertambah/berkurang (berdasarkan JUMLAH).
    let types = sqlx::query_as::<_, (String, i64, i64)>(
        "SELECT p.name,
                COUNT(*) FILTER (WHERE t.business_date >= $2)::bigint,
                COUNT(*) FILTER (WHERE t.business_date < $2)::bigint
         FROM transactions t JOIN products p ON p.id = t.product_id
         WHERE t.outlet_id = $1 AND t.status = 'POSTED' AND t.business_date >= $3 AND t.business_date <= $4
         GROUP BY p.name",
    )
    .bind(outlet_id)
    .bind(d - ChronoDuration::days(6))
    .bind(d - ChronoDuration::days(13))
    .bind(d)
    .fetch_all(pool)
    .await?;
    let mut sorted = types.clone();
    sorted.sort_by_key(|(_, cur, prev)| -(cur - prev));
    if let Some((name, cur, prev)) = sorted.first().filter(|(_, c, p)| c > p) {
        let (pct, dir) = change(*cur, *prev);
        facts.push(Fact {
            compare_label: Some("7 hari sebelumnya".to_string()),
            compare_value: Some(prev.to_string()),
            change_pct: pct,
            direction: Some(dir),
            ..fact(
                "K_TYPE_UP",
                format!("Paling bertambah 7 hari terakhir: {name}"),
                cur.to_string(),
            )
        });
    }
    if let Some((name, cur, prev)) = sorted.last().filter(|(_, c, p)| c < p) {
        let (pct, dir) = change(*cur, *prev);
        facts.push(Fact {
            compare_label: Some("7 hari sebelumnya".to_string()),
            compare_value: Some(prev.to_string()),
            change_pct: pct,
            direction: Some(dir),
            ..fact(
                "K_TYPE_DOWN",
                format!("Lebih sedikit dari 7 hari sebelumnya: {name}"),
                cur.to_string(),
            )
        });
    }

    // Pola jam (4 minggu).
    let hours_rows = sqlx::query_as::<_, (i32, i64)>(
        "SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::int, COUNT(*)::bigint
         FROM transactions
         WHERE outlet_id = $1 AND status = 'POSTED' AND business_date >= $2 AND business_date <= $3
         GROUP BY 1",
    )
    .bind(outlet_id)
    .bind(d - ChronoDuration::days(27))
    .bind(d)
    .fetch_all(pool)
    .await?;
    let mut h = [0i64; 24];
    for (hr, c) in hours_rows {
        if (0..24).contains(&hr) {
            h[hr as usize] = c;
        }
    }
    let total_h: i64 = h.iter().sum();
    let peak = (0..23usize)
        .map(|i| (i, h[i] + h[i + 1]))
        .filter(|(_, c)| *c > 0)
        .max_by_key(|(i, c)| (*c, -(*i as i64)));
    let mut peak_share = 0.0;
    let mut peak_avg_hour = 0.0;
    if let Some((i, c)) = peak
        && total_h > 0
    {
        peak_share = c as f64 * 100.0 / total_h as f64;
        peak_avg_hour = c as f64 / 2.0 / 28.0;
        facts.push(Fact {
            compare_label: Some("Porsi transaksi 4 minggu".to_string()),
            compare_value: Some(pct_label(peak_share)),
            ..fact(
                "K_PEAK",
                "Jam paling ramai (pola 4 minggu)".to_string(),
                hour_window(i as u32, 2),
            )
        });
    }
    let mut quiet_avg = f64::MAX;
    if let (Some(first), Some(last)) = (
        h.iter().position(|c| *c > 0),
        h.iter().rposition(|c| *c > 0),
    ) && last > first + 2
        && let Some((qi, qc)) = (first + 1..last)
            .map(|i| (i, h[i]))
            .min_by_key(|(i, c)| (*c, *i as i64))
    {
        quiet_avg = qc as f64 / 28.0;
        facts.push(Fact {
            compare_label: Some("Rata-rata transaksi per hari di jam itu".to_string()),
            compare_value: Some(per_day(quiet_avg)),
            ..fact(
                "K_QUIET",
                "Jam paling sepi (pola 4 minggu)".to_string(),
                hour_window(qi as u32, 1),
            )
        });
    }
    // Hari ramai (4 minggu).
    {
        let mut sum = [0i64; 7];
        let mut day = d - ChronoDuration::days(27);
        while day <= d {
            sum[day.weekday().num_days_from_monday() as usize] += count_on(day);
            day += ChronoDuration::days(1);
        }
        if let Some((i, s)) = sum.iter().enumerate().max_by_key(|(_, s)| **s)
            && *s > 0
        {
            facts.push(Fact {
                compare_label: Some("Rata-rata transaksi".to_string()),
                compare_value: Some(per_day(*s as f64 / 4.0)),
                ..fact(
                    "K_BUSY_DAY",
                    "Hari paling ramai (pola 4 minggu)".to_string(),
                    WEEKDAYS[i].to_string(),
                )
            });
        }
    }
    // Pola tanggal 25–1 untuk tarik tunai (30 hari).
    let pay = sqlx::query_as::<_, (NaiveDate, i64)>(
        "SELECT t.business_date, COUNT(*)::bigint FROM transactions t JOIN products p ON p.id = t.product_id
         WHERE t.outlet_id = $1 AND t.status = 'POSTED' AND p.cash_flow_direction = 'OUTFLOW'
           AND t.business_date >= $2 AND t.business_date <= $3
         GROUP BY 1",
    )
    .bind(outlet_id)
    .bind(d - ChronoDuration::days(29))
    .bind(d)
    .fetch_all(pool)
    .await?;
    let mut payday_ratio = 0.0;
    {
        let (mut ps, mut pc, mut os, mut oc) = (0i64, 0i64, 0i64, 0i64);
        let mut day = d - ChronoDuration::days(29);
        while day <= d {
            let c = pay
                .iter()
                .find(|(x, _)| *x == day)
                .map(|(_, c)| *c)
                .unwrap_or(0);
            if day.day() >= 25 || day.day() == 1 {
                ps += c;
                pc += 1;
            } else {
                os += c;
                oc += 1;
            }
            day += ChronoDuration::days(1);
        }
        if pc > 0 && oc > 0 && os > 0 {
            let (x, y) = (ps as f64 / pc as f64, os as f64 / oc as f64);
            payday_ratio = x / y;
            if payday_ratio >= 1.2 {
                facts.push(Fact {
                    compare_label: Some("Tanggal lain, rata-rata per hari".to_string()),
                    compare_value: Some(per_day(y)),
                    ..fact(
                        "K_PAYDAY",
                        "Tarik tunai tanggal 25–1, rata-rata per hari".to_string(),
                        per_day(x),
                    )
                });
            }
        }
    }
    // Pembatalan 7 hari (untuk strategi kerapian pencatatan, tanpa menilai orang).
    let voids7 = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)::bigint FROM transactions
         WHERE outlet_id = $1 AND status IN ('VOIDED', 'PENDING_VOID') AND business_date >= $2 AND business_date <= $3",
    )
    .bind(outlet_id)
    .bind(d - ChronoDuration::days(6))
    .bind(d)
    .fetch_one(pool)
    .await?;
    if voids7 >= 3 {
        facts.push(fact(
            "K_VOIDS7",
            "Transaksi yang dibatalkan 7 hari terakhir".to_string(),
            voids7.to_string(),
        ));
    }
    // Profit hanya bila diizinkan Owner lewat flag.
    let profit_allowed = show_profit_to_kasir();
    if profit_allowed {
        let (pc, pp) = sqlx::query_as::<_, (i64, i64)>(
            "SELECT COALESCE(SUM(net_profit) FILTER (WHERE business_date >= $2), 0)::bigint,
                    COALESCE(SUM(net_profit) FILTER (WHERE business_date < $2), 0)::bigint
             FROM transactions WHERE outlet_id = $1 AND status = 'POSTED' AND business_date >= $3 AND business_date <= $4",
        )
        .bind(outlet_id)
        .bind(d - ChronoDuration::days(6))
        .bind(d - ChronoDuration::days(13))
        .bind(d)
        .fetch_one(pool)
        .await?;
        let (pct, dir) = change(pc, pp);
        facts.push(Fact {
            compare_label: Some("7 hari sebelumnya".to_string()),
            compare_value: Some(format_rupiah(pp)),
            change_pct: pct,
            direction: Some(dir),
            ..fact(
                "K_PROFIT_WEEK",
                "Keuntungan 7 hari terakhir".to_string(),
                format_rupiah(pc),
            )
        });
    }

    let get = |id: &str| facts.iter().find(|f| f.id == id).cloned();

    // ---- Progres (maks. 3): apresiasi singkat bila naik, netral bila turun ----
    let mut progres: Vec<InsightPoint> = Vec::new();
    if let Some(f) = get("K_DAY") {
        let b = f.compare_value.clone().unwrap_or_default();
        let text = match f.direction.as_deref() {
            Some("up") => format!(
                "Transaksi kemarin {}, lebih banyak dari hari sebelumnya ({b}). Kerja bagus.",
                f.value
            ),
            Some("down") => format!("Transaksi kemarin {}, hari sebelumnya {b}.", f.value),
            _ => format!(
                "Transaksi kemarin {}, sama dengan hari sebelumnya.",
                f.value
            ),
        };
        progres.push(InsightPoint {
            text,
            fact_ids: vec!["K_DAY".into()],
            category: None,
        });
    }
    if let Some(f) = get("K_WEEK") {
        let b = f.compare_value.clone().unwrap_or_default();
        let text = match (f.direction.as_deref(), f.change_pct) {
            (Some("up"), Some(p)) => format!(
                "7 hari terakhir ada {} transaksi, naik {} dari 7 hari sebelumnya.",
                f.value,
                pct_label(p)
            ),
            _ => format!(
                "7 hari terakhir ada {} transaksi; 7 hari sebelumnya {b}.",
                f.value
            ),
        };
        progres.push(InsightPoint {
            text,
            fact_ids: vec!["K_WEEK".into()],
            category: None,
        });
    }
    let below_avg = get("K_DOW")
        .and_then(|f| f.change_pct)
        .map(|p| p <= -30.0)
        .unwrap_or(false);
    if below_avg && let Some(f) = get("K_DOW") {
        progres.push(InsightPoint {
            text: format!(
                "Kemarin ({wd}) ada {} transaksi; rata-rata {wd} 4 minggu sebelumnya {}.",
                f.value,
                f.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["K_DOW".into()],
            category: None,
        });
    } else if let Some(f) = get("K_TYPE_UP") {
        let name = f
            .label
            .trim_start_matches("Paling bertambah 7 hari terakhir: ")
            .to_string();
        progres.push(InsightPoint {
            text: format!(
                "{name} paling bertambah: {} transaksi dalam 7 hari (sebelumnya {}).",
                f.value,
                f.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["K_TYPE_UP".into()],
            category: None,
        });
    }

    // ---- Strategi (pola → tindakan), hanya kategori yang diizinkan ----
    let mut strategi: Vec<InsightPoint> = Vec::new();
    if peak_share >= 25.0
        && let Some(f) = get("K_PEAK")
    {
        strategi.push(InsightPoint {
            text: format!("Jam {} biasanya paling ramai. Siapkan uang tunai dan saldo bank atau e-wallet sebelum jam itu.", f.value),
            fact_ids: vec!["K_PEAK".into()],
            category: Some("KAS_SALDO".into()),
        });
    }
    if payday_ratio >= 1.3 && get("K_PAYDAY").is_some() {
        strategi.push(InsightPoint {
            text: "Tarik tunai biasanya lebih ramai tanggal 25–1. Siapkan uang tunai lebih sebelum tanggal 25.".to_string(),
            fact_ids: vec!["K_PAYDAY".into()],
            category: Some("KAS_SALDO".into()),
        });
    }
    if peak_avg_hour > 0.0
        && quiet_avg <= peak_avg_hour * 0.3
        && let Some(f) = get("K_QUIET")
    {
        strategi.push(InsightPoint {
            text: format!(
                "Jam {} biasanya sepi. Bisa dipakai untuk istirahat atau beres-beres.",
                f.value
            ),
            fact_ids: vec!["K_QUIET".into()],
            category: Some("JADWAL_ISTIRAHAT".into()),
        });
    }
    if get("K_VOIDS7").is_some() {
        strategi.push(InsightPoint {
            text: "Cek lagi nominal dan tujuan sebelum menyimpan transaksi agar tidak perlu dibatalkan.".to_string(),
            fact_ids: vec!["K_VOIDS7".into()],
            category: Some("PENCATATAN".into()),
        });
    }
    strategi.truncate(2);

    // ---- Validasi + narasi AI khusus kasir ----
    let staff_names: Vec<String> =
        sqlx::query_scalar::<_, String>("SELECT name FROM users WHERE role = 'STAFF'")
            .fetch_all(pool)
            .await?
            .into_iter()
            .flat_map(|full| {
                let first = full.split_whitespace().next().unwrap_or("").to_string();
                [full, first]
            })
            .collect();
    let mut banned: Vec<&str> = KASIR_BANNED_BASE.to_vec();
    if !profit_allowed {
        banned.extend_from_slice(&KASIR_BANNED_PROFIT);
    }
    let candidate_cats: Vec<String> = strategi.iter().filter_map(|s| s.category.clone()).collect();
    let cfg = GuardConfig {
        max_progres: 3,
        max_strategi: 2,
        allowed_categories: &KASIR_CATEGORIES,
        candidate_categories: &candidate_cats,
        banned_phrases: &banned,
        forbidden_names: &staff_names,
        extra_numbers: &["1", "4", "7", "06.00"],
    };
    progres.retain(|p| {
        insight_guard::validate(
            &InsightBody {
                progres: vec![p.clone()],
                strategi: vec![],
            },
            &facts,
            &cfg,
        )
        .is_ok()
    });
    strategi.retain(|p| {
        insight_guard::validate(
            &InsightBody {
                progres: vec![],
                strategi: vec![p.clone()],
            },
            &facts,
            &cfg,
        )
        .is_ok()
    });

    let prompt = format!(
        "Anda menulis catatan singkat untuk KASIR/penjaga satu gerai BRILink (aplikasi LinKas). Data per 06.00 sampai kemarin ({d}).\n\
         ATURAN WAJIB:\n\
         1) Hanya pakai angka yang PERSIS ada di fakta yang Anda rujuk. Jangan menghitung atau menambah angka.\n\
         2) Setiap poin wajib punya factIds.\n\
         3) progres maksimal 3 poin: perkembangan gerai dibanding dirinya sendiri. Bila naik, beri apresiasi singkat. \
            Bila turun, tulis netral tanpa kata 'turun drastis', 'buruk', atau 'kurang'.\n\
         4) strategi maksimal 2 poin dengan format pola lalu tindakan, HANYA dari kandidat di bawah (category & factIds sama). \
            Kategori yang boleh: persiapan uang tunai & saldo, stok barang, jadwal istirahat/beres-beres di jam sepi, kerapian pencatatan. \
            Jika kandidat kosong, strategi wajib [].\n\
         5) Dilarang: membahas keuntungan, fee, biaya, margin, gerai lain, peringkat; mengubah harga/tarif; promosi; tambah layanan; \
            hal yang butuh izin pemilik; menilai sikap/kinerja kasir; menyebut nama orang; menebak penyebab luar.\n\
         6) Bahasa Indonesia sehari-hari, ramah, kalimat pendek, sapaan 'Anda', tanpa emoji, tanpa tanda seru.\n\
         7) Balas HANYA JSON: {{\"progres\":[{{\"text\":\"...\",\"factIds\":[\"K_DAY\"]}}],\"strategi\":[{{\"text\":\"...\",\"factIds\":[\"...\"],\"category\":\"...\"}}]}}\n\
         FAKTA:\n{}\nKANDIDAT STRATEGI:\n{}",
        serde_json::to_string(&facts).unwrap_or_default(),
        serde_json::to_string(&strategi).unwrap_or_default(),
    );
    let ai = insight_ai::narrate(state, &ctx, &prompt, &facts, &cfg).await;
    let (source, progres, strategi) = match ai {
        Some(body) => ("AI", body.progres, body.strategi),
        None => ("FACTS_ONLY", progres, strategi),
    };
    Ok(KasirInsightResponse {
        source: source.to_string(),
        progres,
        strategi,
        facts,
        ..base
    })
}

async fn save(
    state: &AppState,
    r: &KasirInsightResponse,
    today: NaiveDate,
) -> Result<(), AppError> {
    let pool = state.require_db()?;
    sqlx::query(
        "INSERT INTO kasir_outlet_insights (outlet_id, business_date, facts_json, insight_json, source, generated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (outlet_id, business_date)
         DO UPDATE SET facts_json = EXCLUDED.facts_json, insight_json = EXCLUDED.insight_json,
                       source = EXCLUDED.source, generated_at = EXCLUDED.generated_at",
    )
    .bind(r.outlet_id)
    .bind(today)
    .bind(serde_json::to_value(&r.facts).unwrap_or_default())
    .bind(serde_json::to_value(r).unwrap_or_default())
    .bind(&r.source)
    .bind(r.generated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn get_or_build(
    state: &AppState,
    outlet_id: Uuid,
    today: NaiveDate,
) -> Result<KasirInsightResponse, AppError> {
    let pool = state.require_db()?;
    if let Some(v) = sqlx::query_scalar::<_, serde_json::Value>(
        "SELECT insight_json FROM kasir_outlet_insights WHERE outlet_id = $1 AND business_date = $2",
    )
    .bind(outlet_id)
    .bind(today)
    .fetch_optional(pool)
    .await?
        && let Ok(parsed) = serde_json::from_value::<KasirInsightResponse>(v)
    {
        return Ok(parsed);
    }
    let r = build(state, outlet_id, today).await?;
    save(state, &r, today).await?;
    Ok(r)
}

pub async fn refresh_all(state: &AppState, today: NaiveDate) {
    let Ok(pool) = state.require_db() else { return };
    let ids = sqlx::query_scalar::<_, Uuid>("SELECT id FROM outlets WHERE is_active = TRUE")
        .fetch_all(pool)
        .await
        .unwrap_or_default();
    for id in ids {
        match build(state, id, today).await {
            Ok(r) => {
                let _ = save(state, &r, today).await;
            }
            Err(e) => {
                tracing::warn!(domain = "insight", outlet_id = %id, error = ?e, "kasir insight job gagal")
            }
        }
    }
}

/// GET /api/v1/kasir/insight — STAFF (gerai sesi) atau OWNER (wajib outletId).
pub async fn kasir_insight_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<KasirInsightQuery>,
) -> Result<Json<ApiSuccess<KasirInsightResponse>>, AppError> {
    let outlet_id = match user.role {
        UserRole::Staff => {
            let own = user.outlet_id.ok_or(AppError::Forbidden)?;
            if let Some(requested) = q.outlet_id
                && requested != own
            {
                tracing::warn!(user_id = %user.id, requested = %requested, own = %own, "Kasir meminta insight gerai lain (BR-10)");
                return Err(AppError::Forbidden);
            }
            own
        }
        UserRole::Owner => q.outlet_id.ok_or_else(|| AppError::Validation {
            message: "outletId wajib diisi.".to_string(),
            copy_id: None,
        })?,
    };
    let today = insight_ai::insight_today();
    let data = get_or_build(&state, outlet_id, today).await?;
    Ok(Json(ApiSuccess { data }))
}
