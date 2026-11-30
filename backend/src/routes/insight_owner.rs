//! OWNER — "Progres & Strategi" per gerai (halaman Detail Gerai).
//!
//! Endpoint, fakta, prompt, dan cache Owner terpisah dari Kasir (A10).
//! - GET  /api/v1/owner/outlets/{id}/insight?period=hari|minggu|bulan  (OWNER ONLY)
//! - POST /api/v1/owner/outlets/{id}/insight/feedback                  (OWNER ONLY)
//!
//! Periode insight dihitung sampai hari bisnis lengkap terakhir (kemarin), karena
//! insight dibuat 1x per hari pada pagi hari sebelum jam buka (A8).

use axum::Json;
use axum::extract::{Path, Query, State};
use chrono::{DateTime, Datelike, Duration as ChronoDuration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::OwnerUser;
use crate::domain::insight_guard::{
    self, Fact, GuardConfig, InsightPoint, change, hour_window, pct_label,
};
use crate::domain::money::format_rupiah;
use crate::domain::time::business_date_wib;
use crate::error::{ApiSuccess, AppError};
use crate::routes::insight_ai::{self, CallContext};
use crate::state::AppState;

pub const OWNER_PERIODS: [&str; 3] = ["hari", "minggu", "bulan"];
const OWNER_CATEGORIES: [&str; 4] = [
    "KAS_SALDO",
    "DANA_TERTAHAN",
    "PEMBATALAN",
    "JAM_OPERASIONAL",
];
const OWNER_BANNED: [&str; 19] = [
    "promosi",
    "diskon",
    "naikkan",
    "turunkan",
    "ubah tarif",
    "ubah harga",
    "ubah fee",
    "tambah layanan",
    "layanan baru",
    "perluas",
    "tingkatkan pelayanan",
    "kompetitor",
    "pesaing",
    "cuaca",
    "hujan",
    "ekonomi",
    "inflasi",
    "musim",
    "malas",
];
const MIN_ACTIVE_DAYS: i64 = 7;
const MIN_TX: i64 = 20;
const WEEKDAYS: [&str; 7] = [
    "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerInsightQuery {
    pub period: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerInsightResponse {
    pub outlet_id: Uuid,
    pub period: String,
    /// `READY` | `INSUFFICIENT`
    pub status: String,
    /// `AI` | `FACTS_ONLY` | `INSUFFICIENT`
    pub source: String,
    pub generated_at: DateTime<Utc>,
    pub window_start: NaiveDate,
    pub window_end: NaiveDate,
    pub progres: Vec<InsightPoint>,
    pub strategi: Vec<InsightPoint>,
    pub facts: Vec<Fact>,
    pub message: Option<String>,
}

#[derive(sqlx::FromRow, Default, Clone, Copy)]
struct Totals {
    tx_count: i64,
    turnover: i64,
    gross: i64,
    voids: i64,
}

#[derive(sqlx::FromRow)]
struct ProductRow {
    id: Uuid,
    name: String,
    cash_flow_direction: String,
    cnt: i64,
    profit: i64,
}

#[derive(sqlx::FromRow)]
struct OutletRankRow {
    outlet_id: Uuid,
    tx: i64,
    net: i64,
    voids: i64,
}

fn period_days(period: &str) -> Option<i64> {
    match period {
        "hari" => Some(1),
        "minggu" => Some(7),
        "bulan" => Some(30),
        _ => None,
    }
}

fn period_compare_label(days: i64) -> String {
    if days == 1 {
        "Hari sebelumnya".to_string()
    } else {
        format!("{days} hari sebelumnya")
    }
}

async fn totals(
    pool: &sqlx::PgPool,
    outlet: Uuid,
    a: NaiveDate,
    b: NaiveDate,
) -> Result<(Totals, i64), AppError> {
    // Semantik sama dengan `reports::owner_dashboard_handler` (by_outlet): hanya POSTED,
    // keuntungan bersih = SUM(net_profit) − pengeluaran ACTIVE gerai.
    let t = sqlx::query_as::<_, Totals>(
        "SELECT COUNT(*) FILTER (WHERE status = 'POSTED')::bigint AS tx_count,
                COALESCE(SUM(total_amount) FILTER (WHERE status = 'POSTED'), 0)::bigint AS turnover,
                COALESCE(SUM(net_profit) FILTER (WHERE status = 'POSTED'), 0)::bigint AS gross,
                COUNT(*) FILTER (WHERE status IN ('VOIDED', 'PENDING_VOID'))::bigint AS voids
         FROM transactions
         WHERE outlet_id = $1 AND business_date >= $2 AND business_date <= $3",
    )
    .bind(outlet)
    .bind(a)
    .bind(b)
    .fetch_one(pool)
    .await?;
    let exp = sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE(SUM(amount), 0)::bigint FROM expenses
         WHERE status = 'ACTIVE' AND outlet_id = $1 AND business_date >= $2 AND business_date <= $3",
    )
    .bind(outlet)
    .bind(a)
    .bind(b)
    .fetch_one(pool)
    .await?;
    Ok((t, t.gross - exp))
}

async fn products(
    pool: &sqlx::PgPool,
    outlet: Uuid,
    a: NaiveDate,
    b: NaiveDate,
) -> Result<Vec<ProductRow>, AppError> {
    Ok(sqlx::query_as::<_, ProductRow>(
        "SELECT p.id, p.name, p.cash_flow_direction, COUNT(*)::bigint AS cnt, COALESCE(SUM(t.net_profit), 0)::bigint AS profit
         FROM transactions t JOIN products p ON p.id = t.product_id
         WHERE t.outlet_id = $1 AND t.status = 'POSTED' AND t.business_date >= $2 AND t.business_date <= $3
         GROUP BY p.id, p.name, p.cash_flow_direction",
    )
    .bind(outlet)
    .bind(a)
    .bind(b)
    .fetch_all(pool)
    .await?)
}

async fn hourly(
    pool: &sqlx::PgPool,
    outlet: Uuid,
    a: NaiveDate,
    b: NaiveDate,
    product: Option<Uuid>,
) -> Result<[i64; 24], AppError> {
    let rows = sqlx::query_as::<_, (i32, i64)>(
        "SELECT EXTRACT(HOUR FROM (created_at AT TIME ZONE 'Asia/Jakarta'))::int, COUNT(*)::bigint
         FROM transactions
         WHERE outlet_id = $1 AND status = 'POSTED' AND business_date >= $2 AND business_date <= $3
           AND ($4::uuid IS NULL OR product_id = $4)
         GROUP BY 1",
    )
    .bind(outlet)
    .bind(a)
    .bind(b)
    .bind(product)
    .fetch_all(pool)
    .await?;
    let mut out = [0i64; 24];
    for (h, c) in rows {
        if (0..24).contains(&h) {
            out[h as usize] = c;
        }
    }
    Ok(out)
}

async fn daily(
    pool: &sqlx::PgPool,
    outlet: Uuid,
    a: NaiveDate,
    b: NaiveDate,
    outflow_only: bool,
) -> Result<Vec<(NaiveDate, i64)>, AppError> {
    Ok(sqlx::query_as::<_, (NaiveDate, i64)>(
        "SELECT t.business_date, COUNT(*)::bigint
         FROM transactions t JOIN products p ON p.id = t.product_id
         WHERE t.outlet_id = $1 AND t.status = 'POSTED' AND t.business_date >= $2 AND t.business_date <= $3
           AND (NOT $4 OR p.cash_flow_direction = 'OUTFLOW')
         GROUP BY 1",
    )
    .bind(outlet)
    .bind(a)
    .bind(b)
    .bind(outflow_only)
    .fetch_all(pool)
    .await?)
}

/// Jendela 2 jam paling ramai: (jam mulai, jumlah).
fn peak_window(h: &[i64; 24]) -> Option<(u32, i64)> {
    (0..23)
        .map(|i| (i as u32, h[i] + h[i + 1]))
        .filter(|(_, c)| *c > 0)
        .max_by_key(|(i, c)| (*c, -(*i as i64)))
}

/// Jam paling sepi di antara jam aktif (jam pertama–terakhir yang ada transaksinya).
fn quiet_hour(h: &[i64; 24]) -> Option<(u32, i64)> {
    let first = h.iter().position(|c| *c > 0)?;
    let last = h.iter().rposition(|c| *c > 0)?;
    if last <= first + 2 {
        return None;
    }
    (first + 1..last)
        .map(|i| (i as u32, h[i]))
        .min_by_key(|(i, c)| (*c, *i as i64))
}

fn per_day(v: f64) -> String {
    let r = (v * 10.0).round() / 10.0;
    if (r - r.round()).abs() < 0.05 {
        format!("{}", r.round() as i64)
    } else {
        format!("{r:.1}").replace('.', ",")
    }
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

/// Bangun insight Owner untuk satu gerai × periode (dipakai handler & job pagi).
pub async fn build(
    state: &AppState,
    outlet_id: Uuid,
    period: &str,
    today: NaiveDate,
) -> Result<OwnerInsightResponse, AppError> {
    let pool = state.require_db()?;
    let n = period_days(period).ok_or_else(|| AppError::Validation {
        message: "Periode harus hari, minggu, atau bulan.".to_string(),
        copy_id: None,
    })?;
    let exists = sqlx::query_scalar::<_, i64>("SELECT COUNT(*)::bigint FROM outlets WHERE id = $1")
        .bind(outlet_id)
        .fetch_one(pool)
        .await?;
    if exists == 0 {
        return Err(AppError::NotFound("Gerai tidak ditemukan.".to_string()));
    }

    let end = today - ChronoDuration::days(1);
    let start = end - ChronoDuration::days(n - 1);
    let prev_end = start - ChronoDuration::days(1);
    let prev_start = prev_end - ChronoDuration::days(n - 1);
    let ctx = CallContext {
        role: "OWNER",
        outlet_id,
        period,
        business_date: today,
    };

    let first_tx = sqlx::query_scalar::<_, Option<NaiveDate>>(
        "SELECT MIN(business_date) FROM transactions WHERE outlet_id = $1 AND status = 'POSTED'",
    )
    .bind(outlet_id)
    .fetch_one(pool)
    .await?;
    let (cur, cur_net) = totals(pool, outlet_id, start, end).await?;
    let active_days = first_tx.map(|d| (end - d).num_days() + 1).unwrap_or(0);

    let base = OwnerInsightResponse {
        outlet_id,
        period: period.to_string(),
        status: "READY".to_string(),
        source: "FACTS_ONLY".to_string(),
        generated_at: Utc::now(),
        window_start: start,
        window_end: end,
        progres: vec![],
        strategi: vec![],
        facts: vec![],
        message: None,
    };

    if active_days < MIN_ACTIVE_DAYS || cur.tx_count < MIN_TX {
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
        return Ok(OwnerInsightResponse {
            status: "INSUFFICIENT".to_string(),
            source: "INSUFFICIENT".to_string(),
            message: Some("Data belum cukup untuk insight. Dibutuhkan gerai aktif minimal 7 hari dan 20 transaksi pada periode ini.".to_string()),
            ..base
        });
    }

    let (prev, prev_net) = totals(pool, outlet_id, prev_start, prev_end).await?;
    let cur_products = products(pool, outlet_id, start, end).await?;
    let prev_products = products(pool, outlet_id, prev_start, prev_end).await?;
    let hours = hourly(pool, outlet_id, start, end, None).await?;
    let cmp_label = period_compare_label(n);

    let mut facts: Vec<Fact> = Vec::new();

    let (pct, dir) = change(cur_net, prev_net);
    facts.push(Fact {
        compare_label: Some(cmp_label.clone()),
        compare_value: Some(format_rupiah(prev_net)),
        change_pct: pct,
        direction: Some(dir),
        ..fact(
            "O_PROFIT",
            "Keuntungan bersih".to_string(),
            format_rupiah(cur_net),
        )
    });
    let (pct, dir) = change(cur.tx_count, prev.tx_count);
    facts.push(Fact {
        compare_label: Some(cmp_label.clone()),
        compare_value: Some(prev.tx_count.to_string()),
        change_pct: pct,
        direction: Some(dir),
        ..fact(
            "O_TX",
            "Jumlah transaksi".to_string(),
            cur.tx_count.to_string(),
        )
    });
    let (pct, dir) = change(cur.turnover, prev.turnover);
    facts.push(Fact {
        compare_label: Some(cmp_label.clone()),
        compare_value: Some(format_rupiah(prev.turnover)),
        change_pct: pct,
        direction: Some(dir),
        ..fact("O_OMZET", "Omzet".to_string(), format_rupiah(cur.turnover))
    });

    // Jenis transaksi: naik/turun terbesar (berdasarkan keuntungan) & keuntungan terbesar.
    let mut deltas: Vec<(&ProductRow, i64)> = cur_products
        .iter()
        .map(|p| {
            let before = prev_products
                .iter()
                .find(|q| q.id == p.id)
                .map(|q| q.profit)
                .unwrap_or(0);
            (p, before)
        })
        .collect();
    deltas.sort_by_key(|(p, before)| -(p.profit - before));
    if let Some((p, before)) = deltas.first().filter(|(p, b)| p.profit > *b) {
        let (pct, dir) = change(p.profit, *before);
        facts.push(Fact {
            compare_label: Some(cmp_label.clone()),
            compare_value: Some(format_rupiah(*before)),
            change_pct: pct,
            direction: Some(dir),
            ..fact(
                "O_TYPE_UP",
                format!("Kenaikan keuntungan terbesar: {}", p.name),
                format_rupiah(p.profit),
            )
        });
    }
    if let Some((p, before)) = deltas.last().filter(|(p, b)| p.profit < *b) {
        let (pct, dir) = change(p.profit, *before);
        facts.push(Fact {
            compare_label: Some(cmp_label.clone()),
            compare_value: Some(format_rupiah(*before)),
            change_pct: pct,
            direction: Some(dir),
            ..fact(
                "O_TYPE_DOWN",
                format!("Penurunan keuntungan terbesar: {}", p.name),
                format_rupiah(p.profit),
            )
        });
    }
    let total_profit: i64 = cur_products.iter().map(|p| p.profit.max(0)).sum();
    let top = cur_products.iter().max_by_key(|p| p.profit);
    let mut top_peak: Option<(u32, f64)> = None;
    if let Some(top) = top.filter(|t| t.profit > 0 && total_profit > 0) {
        let share = top.profit as f64 * 100.0 / total_profit as f64;
        facts.push(Fact {
            compare_label: Some("Porsi dari total keuntungan".to_string()),
            compare_value: Some(pct_label(share)),
            ..fact(
                "O_TOP_TYPE",
                format!("Keuntungan terbesar dari {}", top.name),
                format_rupiah(top.profit),
            )
        });
        let th = hourly(pool, outlet_id, start, end, Some(top.id)).await?;
        if let Some((h, c)) = peak_window(&th)
            && top.cnt > 0
        {
            let s = c as f64 * 100.0 / top.cnt as f64;
            top_peak = Some((h, s));
            facts.push(Fact {
                compare_label: Some(format!("Porsi transaksi {}", top.name)),
                compare_value: Some(pct_label(s)),
                ..fact(
                    "O_TOP_PEAK",
                    format!("Jam paling ramai untuk {}", top.name),
                    hour_window(h, 2),
                )
            });
        }
    }

    // Jam ramai & sepi.
    let total_tx_h: i64 = hours.iter().sum();
    if let Some((h, c)) = peak_window(&hours)
        && total_tx_h > 0
    {
        facts.push(Fact {
            compare_label: Some("Porsi transaksi".to_string()),
            compare_value: Some(pct_label(c as f64 * 100.0 / total_tx_h as f64)),
            ..fact("O_PEAK", "Jam paling ramai".to_string(), hour_window(h, 2))
        });
    }
    if let Some((h, c)) = quiet_hour(&hours) {
        facts.push(Fact {
            compare_label: Some("Rata-rata transaksi per hari di jam itu".to_string()),
            compare_value: Some(per_day(c as f64 / n as f64)),
            ..fact("O_QUIET", "Jam paling sepi".to_string(), hour_window(h, 1))
        });
    }

    // Hari ramai/sepi & hari tanpa transaksi (periode ≥ 7 hari).
    let days = daily(pool, outlet_id, start, end, false).await?;
    if n >= 7 {
        let mut sum = [0i64; 7];
        let mut cnt = [0i64; 7];
        let mut d = start;
        while d <= end {
            let wd = d.weekday().num_days_from_monday() as usize;
            cnt[wd] += 1;
            sum[wd] += days
                .iter()
                .find(|(x, _)| *x == d)
                .map(|(_, c)| *c)
                .unwrap_or(0);
            d += ChronoDuration::days(1);
        }
        let avg: Vec<(usize, f64)> = (0..7)
            .filter(|i| cnt[*i] > 0)
            .map(|i| (i, sum[i] as f64 / cnt[i] as f64))
            .collect();
        if let (Some(busy), Some(quiet)) = (
            avg.iter().cloned().max_by(|a, b| a.1.total_cmp(&b.1)),
            avg.iter().cloned().min_by(|a, b| a.1.total_cmp(&b.1)),
        ) && busy.0 != quiet.0
        {
            facts.push(Fact {
                compare_label: Some("Rata-rata transaksi".to_string()),
                compare_value: Some(per_day(busy.1)),
                ..fact(
                    "O_BUSY_DAY",
                    "Hari paling ramai".to_string(),
                    WEEKDAYS[busy.0].to_string(),
                )
            });
            facts.push(Fact {
                compare_label: Some("Rata-rata transaksi".to_string()),
                compare_value: Some(per_day(quiet.1)),
                ..fact(
                    "O_QUIET_DAY",
                    "Hari paling sepi".to_string(),
                    WEEKDAYS[quiet.0].to_string(),
                )
            });
        }
        let active_set = days.iter().filter(|(_, c)| *c > 0).count() as i64;
        let zero = n - active_set;
        if zero > 0 {
            facts.push(Fact {
                compare_label: Some("Dari".to_string()),
                compare_value: Some(format!("{n} hari")),
                ..fact(
                    "O_ZERO",
                    "Hari tanpa transaksi".to_string(),
                    format!("{zero} hari"),
                )
            });
        }
    }

    // Posisi vs gerai lain (rata-rata & peringkat).
    let ranks = sqlx::query_as::<_, OutletRankRow>(
        "WITH t AS (
            SELECT outlet_id,
                   COUNT(*) FILTER (WHERE status = 'POSTED')::bigint AS tx,
                   COALESCE(SUM(net_profit) FILTER (WHERE status = 'POSTED'), 0)::bigint AS gross,
                   COUNT(*) FILTER (WHERE status IN ('VOIDED', 'PENDING_VOID'))::bigint AS voids
            FROM transactions WHERE business_date >= $1 AND business_date <= $2 GROUP BY outlet_id
         ),
         e AS (
            SELECT outlet_id, COALESCE(SUM(amount), 0)::bigint AS exp FROM expenses
            WHERE status = 'ACTIVE' AND outlet_id IS NOT NULL AND business_date >= $1 AND business_date <= $2
            GROUP BY outlet_id
         )
         SELECT o.id AS outlet_id, COALESCE(t.tx, 0)::bigint AS tx,
                (COALESCE(t.gross, 0) - COALESCE(e.exp, 0))::bigint AS net, COALESCE(t.voids, 0)::bigint AS voids
         FROM outlets o LEFT JOIN t ON t.outlet_id = o.id LEFT JOIN e ON e.outlet_id = o.id
         WHERE o.is_active = TRUE",
    )
    .bind(start)
    .bind(end)
    .fetch_all(pool)
    .await?;
    let others: Vec<&OutletRankRow> = ranks.iter().filter(|r| r.outlet_id != outlet_id).collect();
    let mut avg_void_others = 0.0;
    if !others.is_empty() {
        let total = ranks.len();
        let rank_profit = 1 + ranks.iter().filter(|r| r.net > cur_net).count();
        let rank_tx = 1 + ranks.iter().filter(|r| r.tx > cur.tx_count).count();
        facts.push(Fact {
            compare_label: Some("Peringkat jumlah transaksi".to_string()),
            compare_value: Some(rank_tx.to_string()),
            ..fact(
                "O_RANK",
                format!("Peringkat keuntungan dari {total} gerai"),
                rank_profit.to_string(),
            )
        });
        let avg_other = others.iter().map(|r| r.net).sum::<i64>() / others.len() as i64;
        let (pct, dir) = change(cur_net, avg_other);
        facts.push(Fact {
            compare_label: Some("Rata-rata gerai lain".to_string()),
            compare_value: Some(format_rupiah(avg_other)),
            change_pct: pct,
            direction: Some(dir),
            ..fact(
                "O_VS_AVG",
                "Keuntungan bersih dibanding gerai lain".to_string(),
                format_rupiah(cur_net),
            )
        });
        avg_void_others = others.iter().map(|r| r.voids as f64).sum::<f64>() / others.len() as f64;
        if cur.voids > 0 {
            facts.push(Fact {
                compare_label: Some("Rata-rata gerai lain".to_string()),
                compare_value: Some(per_day(avg_void_others)),
                ..fact(
                    "O_VOID",
                    "Transaksi batal & menunggu batal".to_string(),
                    cur.voids.to_string(),
                )
            });
        }
    }

    // Dana tertahan saat ini (semua tanggal).
    let (held_count, held_amount) = sqlx::query_as::<_, (i64, i64)>(
        "SELECT COUNT(*)::bigint, COALESCE(SUM(total_amount), 0)::bigint FROM transactions
         WHERE outlet_id = $1 AND status = 'PENDING_VOID'",
    )
    .bind(outlet_id)
    .fetch_one(pool)
    .await?;
    if held_count > 0 {
        facts.push(Fact {
            compare_label: Some("Jumlah pengajuan".to_string()),
            compare_value: Some(held_count.to_string()),
            ..fact(
                "O_HELD",
                "Dana tertahan (menunggu persetujuan batal)".to_string(),
                format_rupiah(held_amount),
            )
        });
    }

    // Pola tanggal 25–1 untuk tarik tunai (30 hari terakhir).
    let pay_days = daily(pool, outlet_id, end - ChronoDuration::days(29), end, true).await?;
    let mut payday_ratio = 0.0;
    {
        let (mut ps, mut pc, mut os, mut oc) = (0i64, 0i64, 0i64, 0i64);
        let mut d = end - ChronoDuration::days(29);
        while d <= end {
            let c = pay_days
                .iter()
                .find(|(x, _)| *x == d)
                .map(|(_, c)| *c)
                .unwrap_or(0);
            if d.day() >= 25 || d.day() == 1 {
                ps += c;
                pc += 1;
            } else {
                os += c;
                oc += 1;
            }
            d += ChronoDuration::days(1);
        }
        if pc > 0 && oc > 0 && os > 0 {
            let (a, b) = (ps as f64 / pc as f64, os as f64 / oc as f64);
            payday_ratio = a / b;
            if payday_ratio >= 1.2 {
                facts.push(Fact {
                    compare_label: Some("Tanggal lain, rata-rata per hari".to_string()),
                    compare_value: Some(per_day(b)),
                    ..fact(
                        "O_PAYDAY",
                        "Tarik tunai tanggal 25–1, rata-rata per hari".to_string(),
                        per_day(a),
                    )
                });
            }
        }
    }

    // ---- Kandidat strategi (pola kuat saja, A6) ----
    let has = |id: &str| facts.iter().any(|f| f.id == id);
    let get = |id: &str| facts.iter().find(|f| f.id == id).cloned();
    let mut strategi: Vec<InsightPoint> = Vec::new();
    if let Some(f) = get("O_HELD") {
        strategi.push(InsightPoint {
            text: format!(
                "Ada {} pengajuan batal yang menunggu dengan dana {} tertahan. Putuskan di halaman Pembatalan agar kas gerai jelas.",
                f.compare_value.clone().unwrap_or_default(),
                f.value
            ),
            fact_ids: vec!["O_HELD".into()],
            category: Some("DANA_TERTAHAN".into()),
        });
    }
    if let (Some(top), Some((h, share))) = (top, top_peak)
        && share >= 25.0
        && has("O_TOP_TYPE")
    {
        let action = if top.cash_flow_direction == "OUTFLOW" {
            "Pastikan modal tunai gerai cukup di jam itu."
        } else {
            "Pastikan saldo rekening agen cukup di jam itu."
        };
        strategi.push(InsightPoint {
            text: format!(
                "Keuntungan terbesar dari {} dan paling ramai jam {}. {action}",
                top.name,
                hour_window(h, 2)
            ),
            fact_ids: vec!["O_TOP_TYPE".into(), "O_TOP_PEAK".into()],
            category: Some("KAS_SALDO".into()),
        });
    }
    if payday_ratio >= 1.3
        && let Some(f) = get("O_PAYDAY")
    {
        strategi.push(InsightPoint {
            text: format!(
                "Tarik tunai tanggal 25–1 rata-rata {} transaksi per hari, lebih ramai dari tanggal lain ({}). Siapkan modal tunai lebih sebelum tanggal 25.",
                f.value,
                f.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["O_PAYDAY".into()],
            category: Some("KAS_SALDO".into()),
        });
    }
    if cur.voids >= 3
        && avg_void_others > 0.0
        && cur.voids as f64 >= avg_void_others * 1.5
        && let Some(f) = get("O_VOID")
    {
        strategi.push(InsightPoint {
            text: format!(
                "Ada {} transaksi batal atau menunggu batal, di atas rata-rata gerai lain ({}). Cek daftar pembatalan untuk melihat polanya.",
                f.value,
                f.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["O_VOID".into()],
            category: Some("PEMBATALAN".into()),
        });
    }
    if let Some(f) = get("O_ZERO")
        && f.value
            .trim_end_matches(" hari")
            .parse::<i64>()
            .unwrap_or(0)
            >= 2
    {
        strategi.push(InsightPoint {
            text: format!(
                "Ada {} tanpa transaksi dari {}. Cek apakah gerai buka pada hari tersebut.",
                f.value,
                f.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["O_ZERO".into()],
            category: Some("JAM_OPERASIONAL".into()),
        });
    }
    strategi.truncate(2);

    // ---- Progres deterministik (dipakai bila AI tidak tersedia/ditolak) ----
    let mut progres: Vec<InsightPoint> = Vec::new();
    if let Some(f) = get("O_PROFIT") {
        let prev_v = f.compare_value.clone().unwrap_or_default();
        let text = match (f.direction.as_deref(), f.change_pct) {
            (Some("up"), Some(p)) => format!(
                "Keuntungan bersih {}, naik {} dari periode sebelumnya ({prev_v}).",
                f.value,
                pct_label(p)
            ),
            (Some("down"), Some(p)) => format!(
                "Keuntungan bersih {}, lebih rendah {} dari periode sebelumnya ({prev_v}).",
                f.value,
                pct_label(p)
            ),
            _ => format!("Keuntungan bersih {} pada periode ini.", f.value),
        };
        progres.push(InsightPoint {
            text,
            fact_ids: vec!["O_PROFIT".into()],
            category: None,
        });
    }
    if let (Some(tx), Some(om)) = (get("O_TX"), get("O_OMZET")) {
        progres.push(InsightPoint {
            text: format!(
                "{} transaksi dengan omzet {}; periode sebelumnya {} transaksi.",
                tx.value,
                om.value,
                tx.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["O_TX".into(), "O_OMZET".into()],
            category: None,
        });
    }
    if let Some(f) = get("O_TYPE_UP") {
        let name = f
            .label
            .trim_start_matches("Kenaikan keuntungan terbesar: ")
            .to_string();
        progres.push(InsightPoint {
            text: format!(
                "Kenaikan keuntungan terbesar dari {name}: {} (sebelumnya {}).",
                f.value,
                f.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["O_TYPE_UP".into()],
            category: None,
        });
    } else if let (Some(v), Some(r)) = (get("O_VS_AVG"), get("O_RANK")) {
        let total = r
            .label
            .trim_start_matches("Peringkat keuntungan dari ")
            .trim_end_matches(" gerai")
            .to_string();
        progres.push(InsightPoint {
            text: format!(
                "Peringkat keuntungan {} dari {total} gerai; rata-rata gerai lain {}.",
                r.value,
                v.compare_value.clone().unwrap_or_default()
            ),
            fact_ids: vec!["O_VS_AVG".into(), "O_RANK".into()],
            category: None,
        });
    }

    // ---- Narasi AI (opsional), divalidasi ketat ----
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
    let candidate_cats: Vec<String> = strategi.iter().filter_map(|s| s.category.clone()).collect();
    let cfg = GuardConfig {
        max_progres: 3,
        max_strategi: 2,
        allowed_categories: &OWNER_CATEGORIES,
        candidate_categories: &candidate_cats,
        banned_phrases: &OWNER_BANNED,
        forbidden_names: &staff_names,
        extra_numbers: &["1", "7", "30"],
    };
    // Pastikan teks deterministik sendiri juga lolos penjaga (jaring pengaman).
    progres.retain(|p| {
        insight_guard::validate(
            &insight_guard::InsightBody {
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
            &insight_guard::InsightBody {
                progres: vec![],
                strategi: vec![p.clone()],
            },
            &facts,
            &cfg,
        )
        .is_ok()
    });

    let prompt = format!(
        "Anda menulis ringkasan untuk PEMILIK jaringan gerai BRILink (aplikasi LinKas) tentang SATU gerai.\n\
         Periode: {start} s.d. {end} ({n} hari), dibandingkan {prev_start} s.d. {prev_end}.\n\
         ATURAN WAJIB:\n\
         1) Hanya pakai angka yang PERSIS ada di fakta yang Anda rujuk. Jangan menghitung, membulatkan ulang, atau menambah angka.\n\
         2) Setiap poin wajib punya factIds berisi id fakta yang dipakai.\n\
         3) progres maksimal 3 poin tentang perkembangan bisnis gerai pada periode ini.\n\
         4) strategi maksimal 2 poin, HANYA dari daftar kandidat di bawah (pakai category & factIds yang sama, boleh perhalus kalimat). \
            Jika daftar kandidat kosong, strategi wajib [].\n\
         5) Dilarang: menilai kasir atau menyebut nama orang, menebak penyebab luar (kompetitor, cuaca, ekonomi), \
            saran umum (promosi, tambah layanan, tingkatkan pelayanan), mengubah tarif/fee/harga.\n\
         6) Bahasa Indonesia sehari-hari, kalimat pendek, sapaan 'Anda', format uang 'Rp' tanpa spasi, tanpa emoji, tanpa tanda seru.\n\
         7) Balas HANYA JSON: {{\"progres\":[{{\"text\":\"...\",\"factIds\":[\"O_PROFIT\"]}}],\"strategi\":[{{\"text\":\"...\",\"factIds\":[\"...\"],\"category\":\"...\"}}]}}\n\
         FAKTA:\n{}\nKANDIDAT STRATEGI:\n{}",
        serde_json::to_string(&facts).unwrap_or_default(),
        serde_json::to_string(&strategi).unwrap_or_default(),
    );
    let ai = insight_ai::narrate(state, &ctx, &prompt, &facts, &cfg).await;

    let (source, progres, strategi) = match ai {
        Some(body) => ("AI", body.progres, body.strategi),
        None => ("FACTS_ONLY", progres, strategi),
    };
    let _ = prev; // dipakai untuk fakta perbandingan di atas
    Ok(OwnerInsightResponse {
        source: source.to_string(),
        progres,
        strategi,
        facts,
        ..base
    })
}

async fn save(
    state: &AppState,
    r: &OwnerInsightResponse,
    today: NaiveDate,
) -> Result<(), AppError> {
    let pool = state.require_db()?;
    sqlx::query(
        "INSERT INTO owner_outlet_insights (outlet_id, period, business_date, facts_json, insight_json, source, generated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (outlet_id, period, business_date)
         DO UPDATE SET facts_json = EXCLUDED.facts_json, insight_json = EXCLUDED.insight_json,
                       source = EXCLUDED.source, generated_at = EXCLUDED.generated_at",
    )
    .bind(r.outlet_id)
    .bind(&r.period)
    .bind(today)
    .bind(serde_json::to_value(&r.facts).unwrap_or_default())
    .bind(serde_json::to_value(r).unwrap_or_default())
    .bind(&r.source)
    .bind(r.generated_at)
    .execute(pool)
    .await?;
    Ok(())
}

/// Ambil dari cache hari ini; bila belum ada, buat sekali lalu simpan.
pub async fn get_or_build(
    state: &AppState,
    outlet_id: Uuid,
    period: &str,
    today: NaiveDate,
) -> Result<OwnerInsightResponse, AppError> {
    let pool = state.require_db()?;
    if let Some(v) = sqlx::query_scalar::<_, serde_json::Value>(
        "SELECT insight_json FROM owner_outlet_insights WHERE outlet_id = $1 AND period = $2 AND business_date = $3",
    )
    .bind(outlet_id)
    .bind(period)
    .bind(today)
    .fetch_optional(pool)
    .await?
        && let Ok(parsed) = serde_json::from_value::<OwnerInsightResponse>(v)
    {
        return Ok(parsed);
    }
    let r = build(state, outlet_id, period, today).await?;
    save(state, &r, today).await?;
    Ok(r)
}

/// Job pagi: buat ulang insight semua gerai aktif untuk semua periode.
pub async fn refresh_all(state: &AppState, today: NaiveDate) {
    let Ok(pool) = state.require_db() else { return };
    let ids = sqlx::query_scalar::<_, Uuid>("SELECT id FROM outlets WHERE is_active = TRUE")
        .fetch_all(pool)
        .await
        .unwrap_or_default();
    for id in ids {
        for p in OWNER_PERIODS {
            match build(state, id, p, today).await {
                Ok(r) => {
                    let _ = save(state, &r, today).await;
                }
                Err(e) => {
                    tracing::warn!(domain = "insight", outlet_id = %id, period = p, error = ?e, "owner insight job gagal")
                }
            }
        }
    }
}

/// GET /api/v1/owner/outlets/{id}/insight — OWNER ONLY.
pub async fn owner_outlet_insight_handler(
    State(state): State<AppState>,
    OwnerUser(_owner): OwnerUser,
    Path(outlet_id): Path<Uuid>,
    Query(q): Query<OwnerInsightQuery>,
) -> Result<Json<ApiSuccess<OwnerInsightResponse>>, AppError> {
    let period = q.period.unwrap_or_else(|| "minggu".to_string());
    if period_days(&period).is_none() {
        return Err(AppError::Validation {
            message: "Periode harus hari, minggu, atau bulan.".to_string(),
            copy_id: None,
        });
    }
    let today = insight_ai::insight_today();
    let data = get_or_build(&state, outlet_id, &period, today).await?;
    Ok(Json(ApiSuccess { data }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightFeedbackRequest {
    pub period: String,
    pub block: String,
    pub vote: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InsightFeedbackResponse {
    pub saved: bool,
}

/// POST /api/v1/owner/outlets/{id}/insight/feedback — OWNER ONLY (👍/👎 per kartu, disimpan saja).
pub async fn owner_insight_feedback_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(outlet_id): Path<Uuid>,
    Json(body): Json<InsightFeedbackRequest>,
) -> Result<Json<ApiSuccess<InsightFeedbackResponse>>, AppError> {
    if period_days(&body.period).is_none()
        || !matches!(body.block.as_str(), "PROGRES" | "STRATEGI")
        || !matches!(body.vote.as_str(), "UP" | "DOWN")
    {
        return Err(AppError::Validation {
            message: "Umpan balik tidak valid.".to_string(),
            copy_id: None,
        });
    }
    let pool = state.require_db()?;
    sqlx::query(
        "INSERT INTO insight_feedback (outlet_id, period, business_date, block, vote, user_id) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(outlet_id)
    .bind(&body.period)
    .bind(business_date_wib(Utc::now()))
    .bind(&body.block)
    .bind(&body.vote)
    .bind(owner.id)
    .execute(pool)
    .await?;
    Ok(Json(ApiSuccess {
        data: InsightFeedbackResponse { saved: true },
    }))
}
