//! Penjaga keluaran AI untuk "Progres & Strategi" (Owner & Kasir).
//!
//! Aturan (A1–A6):
//! - Angka hanya berasal dari fakta SQL; setiap poin wajib merujuk `factIds`.
//! - Tolak keluaran AI bila ada angka di luar fakta yang dirujuk, poin tanpa
//!   fakta, kategori strategi di luar daftar izin, frasa terlarang, atau nama
//!   kasir. Pemanggil boleh regenerate maks. 1x lalu jatuh ke fakta mentah.
//!
//! Modul ini murni (tanpa I/O) agar mudah diuji. Konfigurasi Owner dan Kasir
//! dibuat terpisah oleh masing-masing route (fakta, prompt, cache tidak dibagi).

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

/// Satu fakta terverifikasi hasil SQL.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Fact {
    pub id: String,
    pub label: String,
    /// Nilai yang sudah diformat untuk ditampilkan (mis. `Rp1.250.000`, `16.00–18.00`).
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compare_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compare_value: Option<String>,
    /// Persen perubahan (sudah dibulatkan 1 desimal) bila relevan.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub change_pct: Option<f64>,
    /// `up` | `down` | `flat`
    #[serde(skip_serializing_if = "Option::is_none")]
    pub direction: Option<String>,
}

/// Satu poin Progres/Strategi yang ditampilkan.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InsightPoint {
    pub text: String,
    pub fact_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct InsightBody {
    #[serde(default)]
    pub progres: Vec<InsightPoint>,
    #[serde(default)]
    pub strategi: Vec<InsightPoint>,
}

/// Konfigurasi validasi per role.
pub struct GuardConfig<'a> {
    pub max_progres: usize,
    pub max_strategi: usize,
    /// Kategori strategi yang diizinkan untuk role ini.
    pub allowed_categories: &'a [&'a str],
    /// Kategori yang benar-benar didukung pola pada periode ini (A6).
    pub candidate_categories: &'a [String],
    /// Frasa terlarang (huruf kecil).
    pub banned_phrases: &'a [&'a str],
    /// Nama orang yang tidak boleh muncul (mis. nama kasir).
    pub forbidden_names: &'a [String],
    /// Angka umum yang boleh muncul tanpa fakta (mis. `7` hari, `30` hari).
    pub extra_numbers: &'a [&'a str],
}

/// Ambil token angka dari teks: deret yang diawali digit dan hanya berisi `0-9 . , :`.
pub fn extract_number_tokens(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for ch in text.chars() {
        let is_num_char =
            ch.is_ascii_digit() || ((ch == '.' || ch == ',' || ch == ':') && !cur.is_empty());
        if is_num_char {
            cur.push(ch);
        } else if !cur.is_empty() {
            out.push(trim_num_token(&cur));
            cur.clear();
        }
    }
    if !cur.is_empty() {
        out.push(trim_num_token(&cur));
    }
    out.into_iter().filter(|t| !t.is_empty()).collect()
}

fn trim_num_token(t: &str) -> String {
    t.trim_end_matches(['.', ',', ':']).to_string()
}

fn digits_only(t: &str) -> String {
    t.chars()
        .filter(|c| c.is_ascii_digit())
        .collect::<String>()
        .trim_start_matches('0')
        .to_string()
}

/// Kumpulan angka yang sah berdasarkan fakta yang dirujuk.
fn allowed_numbers(facts: &[&Fact], extra: &[&str]) -> (HashSet<String>, HashSet<String>) {
    let mut raw = HashSet::new();
    let mut dig = HashSet::new();
    let mut add = |t: &str| {
        raw.insert(t.to_string());
        let d = digits_only(t);
        dig.insert(if d.is_empty() { "0".to_string() } else { d });
        // Jam `16.00` / `16:00` → izinkan juga `16`.
        if let Some((h, m)) = t.split_once(['.', ':'])
            && m.len() == 2
            && h.len() <= 2
        {
            raw.insert(h.to_string());
            let hd = digits_only(h);
            dig.insert(if hd.is_empty() { "0".to_string() } else { hd });
        }
    };
    for f in facts {
        for t in extract_number_tokens(&f.value) {
            add(&t);
        }
        if let Some(c) = &f.compare_value {
            for t in extract_number_tokens(c) {
                add(&t);
            }
        }
        for t in extract_number_tokens(&f.label) {
            add(&t);
        }
        if let Some(p) = f.change_pct {
            let a = p.abs();
            add(&format!("{}", a.round() as i64));
            add(&format!("{a:.1}"));
            add(&format!("{a:.1}").replace('.', ","));
        }
    }
    for e in extra {
        add(e);
    }
    (raw, dig)
}

/// Validasi keluaran AI. `Ok` berisi body yang lolos (sudah dirapikan).
pub fn validate(
    body: &InsightBody,
    facts: &[Fact],
    cfg: &GuardConfig,
) -> Result<InsightBody, String> {
    if body.progres.len() > cfg.max_progres {
        return Err(format!("progres lebih dari {}", cfg.max_progres));
    }
    if body.strategi.len() > cfg.max_strategi {
        return Err(format!("strategi lebih dari {}", cfg.max_strategi));
    }
    if cfg.candidate_categories.is_empty() && !body.strategi.is_empty() {
        return Err("strategi diisi padahal tidak ada pola yang cukup kuat".to_string());
    }

    let check_point = |p: &InsightPoint, is_strategy: bool| -> Result<(), String> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err("poin kosong".to_string());
        }
        if text.chars().count() > 240 {
            return Err("poin terlalu panjang".to_string());
        }
        if p.fact_ids.is_empty() {
            return Err(format!("poin tanpa fact id: {text}"));
        }
        let mut referenced = Vec::new();
        for id in &p.fact_ids {
            match facts.iter().find(|f| &f.id == id) {
                Some(f) => referenced.push(f),
                None => return Err(format!("fact id tidak dikenal: {id}")),
            }
        }
        let lower = text.to_lowercase();
        for banned in cfg.banned_phrases {
            if lower.contains(banned) {
                return Err(format!("frasa terlarang: {banned}"));
            }
        }
        for name in cfg.forbidden_names {
            let n = name.trim().to_lowercase();
            if n.len() >= 3 && lower.contains(&n) {
                return Err("menyebut nama orang".to_string());
            }
        }
        if text.contains('!') {
            return Err("tanda seru".to_string());
        }
        if is_strategy {
            let cat = p.category.as_deref().unwrap_or("");
            if !cfg.allowed_categories.contains(&cat) {
                return Err(format!("kategori strategi tidak diizinkan: {cat}"));
            }
            if !cfg.candidate_categories.iter().any(|c| c == cat) {
                return Err(format!("kategori tidak didukung pola periode ini: {cat}"));
            }
        }
        let (raw, dig) = allowed_numbers(&referenced, cfg.extra_numbers);
        for tok in extract_number_tokens(text) {
            let d = digits_only(&tok);
            let d = if d.is_empty() { "0".to_string() } else { d };
            if !raw.contains(&tok) && !dig.contains(&d) {
                return Err(format!("angka di luar fakta: {tok}"));
            }
        }
        Ok(())
    };

    for p in &body.progres {
        check_point(p, false)?;
    }
    for p in &body.strategi {
        check_point(p, true)?;
    }

    let clean = |p: &InsightPoint| InsightPoint {
        text: p.text.trim().to_string(),
        fact_ids: p.fact_ids.clone(),
        category: p.category.clone(),
    };
    Ok(InsightBody {
        progres: body.progres.iter().map(clean).collect(),
        strategi: body.strategi.iter().map(clean).collect(),
    })
}

/// Arah perubahan & persen (1 desimal) dari dua angka.
pub fn change(current: i64, previous: i64) -> (Option<f64>, String) {
    if previous == 0 {
        let dir = if current > 0 { "up" } else { "flat" };
        return (None, dir.to_string());
    }
    let pct = ((current - previous) as f64 / previous.abs() as f64) * 100.0;
    let pct = (pct * 10.0).round() / 10.0;
    let dir = if pct > 0.0 {
        "up"
    } else if pct < 0.0 {
        "down"
    } else {
        "flat"
    };
    (Some(pct), dir.to_string())
}

/// Format jam `06.00–08.00` (WIB, gaya LinKas).
pub fn hour_window(start: u32, len: u32) -> String {
    format!("{:02}.00–{:02}.00", start, (start + len).min(24))
}

/// Format persen tanpa tanda untuk kalimat (`12,5%`).
pub fn pct_label(p: f64) -> String {
    let a = p.abs();
    if (a - a.round()).abs() < 0.05 {
        format!("{}%", a.round() as i64)
    } else {
        format!("{a:.1}%").replace('.', ",")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts() -> Vec<Fact> {
        vec![
            Fact {
                id: "F1".into(),
                label: "Keuntungan bersih".into(),
                value: "Rp1.250.000".into(),
                compare_label: Some("7 hari sebelumnya".into()),
                compare_value: Some("Rp1.000.000".into()),
                change_pct: Some(25.0),
                direction: Some("up".into()),
            },
            Fact {
                id: "F2".into(),
                label: "Jam paling ramai tarik tunai".into(),
                value: "16.00–18.00".into(),
                compare_label: Some("Porsi transaksi".into()),
                compare_value: Some("34%".into()),
                change_pct: None,
                direction: None,
            },
        ]
    }

    fn cfg<'a>(cands: &'a [String], names: &'a [String]) -> GuardConfig<'a> {
        GuardConfig {
            max_progres: 3,
            max_strategi: 2,
            allowed_categories: &["KAS_SALDO", "DANA_TERTAHAN"],
            candidate_categories: cands,
            banned_phrases: &[
                "naikkan fee",
                "naikkan tarif",
                "promosi",
                "kompetitor",
                "cuaca",
            ],
            forbidden_names: names,
            extra_numbers: &["7", "30"],
        }
    }

    fn point(text: &str, ids: &[&str], cat: Option<&str>) -> InsightPoint {
        InsightPoint {
            text: text.into(),
            fact_ids: ids.iter().map(|s| s.to_string()).collect(),
            category: cat.map(String::from),
        }
    }

    #[test]
    fn lolos_bila_angka_dari_fakta() {
        let cands = vec!["KAS_SALDO".to_string()];
        let body = InsightBody {
            progres: vec![point(
                "Keuntungan bersih 7 hari naik 25% menjadi Rp1.250.000.",
                &["F1"],
                None,
            )],
            strategi: vec![point(
                "Tarik tunai paling ramai jam 16–18. Pastikan modal tunai cukup.",
                &["F2"],
                Some("KAS_SALDO"),
            )],
        };
        assert!(validate(&body, &facts(), &cfg(&cands, &[])).is_ok());
    }

    #[test]
    fn tolak_angka_palsu() {
        let cands = vec!["KAS_SALDO".to_string()];
        let body = InsightBody {
            progres: vec![point(
                "Keuntungan naik 40% menjadi Rp9.999.000.",
                &["F1"],
                None,
            )],
            strategi: vec![],
        };
        let err = validate(&body, &facts(), &cfg(&cands, &[])).unwrap_err();
        assert!(err.contains("angka di luar fakta"), "{err}");
    }

    #[test]
    fn tolak_angka_dari_fakta_yang_tidak_dirujuk() {
        let cands = vec!["KAS_SALDO".to_string()];
        let body = InsightBody {
            progres: vec![point(
                "Keuntungan bersih Rp1.250.000 dan paling ramai jam 16.",
                &["F1"],
                None,
            )],
            strategi: vec![],
        };
        assert!(validate(&body, &facts(), &cfg(&cands, &[])).is_err());
    }

    #[test]
    fn tolak_saran_naikkan_fee() {
        let cands = vec!["KAS_SALDO".to_string()];
        let body = InsightBody {
            progres: vec![],
            strategi: vec![point(
                "Naikkan fee tarik tunai jam 16–18.",
                &["F2"],
                Some("KAS_SALDO"),
            )],
        };
        let err = validate(&body, &facts(), &cfg(&cands, &[])).unwrap_err();
        assert!(err.contains("frasa terlarang"), "{err}");
    }

    #[test]
    fn tolak_poin_tanpa_fact_id_dan_kategori_liar() {
        let cands = vec!["KAS_SALDO".to_string()];
        let no_id = InsightBody {
            progres: vec![point("Usaha berjalan baik.", &[], None)],
            strategi: vec![],
        };
        assert!(validate(&no_id, &facts(), &cfg(&cands, &[])).is_err());
        let liar = InsightBody {
            progres: vec![],
            strategi: vec![point("Tambah layanan baru.", &["F2"], Some("PROMOSI"))],
        };
        assert!(validate(&liar, &facts(), &cfg(&cands, &[])).is_err());
    }

    #[test]
    fn tolak_strategi_saat_tidak_ada_pola() {
        let body = InsightBody {
            progres: vec![],
            strategi: vec![point(
                "Pastikan modal tunai cukup jam 16–18.",
                &["F2"],
                Some("KAS_SALDO"),
            )],
        };
        assert!(validate(&body, &facts(), &cfg(&[], &[])).is_err());
    }

    #[test]
    fn tolak_nama_kasir() {
        let cands = vec!["KAS_SALDO".to_string()];
        let names = vec!["Rina Wulandari".to_string(), "Rina".to_string()];
        let body = InsightBody {
            progres: vec![point(
                "Rina kurang cepat melayani, keuntungan Rp1.250.000.",
                &["F1"],
                None,
            )],
            strategi: vec![],
        };
        assert!(validate(&body, &facts(), &cfg(&cands, &names)).is_err());
    }

    #[test]
    fn ekstraksi_angka() {
        assert_eq!(
            extract_number_tokens("Rp1.250.000, naik 25%."),
            vec!["1.250.000", "25"]
        );
        assert_eq!(
            extract_number_tokens("jam 16.00–18.00"),
            vec!["16.00", "18.00"]
        );
    }

    #[test]
    fn perubahan_persen() {
        assert_eq!(change(125, 100), (Some(25.0), "up".to_string()));
        assert_eq!(change(80, 100), (Some(-20.0), "down".to_string()));
        assert_eq!(change(5, 0), (None, "up".to_string()));
        assert_eq!(pct_label(-12.5), "12,5%");
    }
}
