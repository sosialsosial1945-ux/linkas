use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

/// Mode kalkulasi tarif (`BR-01`).
///
/// `TierStep` ditambahkan 29 Nov 2026 atas keputusan Owner (mengikuti prototype
/// RapiUI): `admin = profit_amount + kelipatan(tier_step) × tier_fee +
/// interbank_profit_add` bila provider bukan BRI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CalcMode {
    FlatTier,
    Percentage,
    SellMinusCost,
    TierStep,
}

impl CalcMode {
    pub fn as_db_str(self) -> &'static str {
        match self {
            CalcMode::FlatTier => "FLAT_TIER",
            CalcMode::Percentage => "PERCENTAGE",
            CalcMode::SellMinusCost => "SELL_MINUS_COST",
            CalcMode::TierStep => "TIER_STEP",
        }
    }

    pub fn from_db_str(raw: &str) -> CalcMode {
        match raw {
            "PERCENTAGE" => CalcMode::Percentage,
            "SELL_MINUS_COST" => CalcMode::SellMinusCost,
            "TIER_STEP" => CalcMode::TierStep,
            _ => CalcMode::FlatTier,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProfitRule {
    pub id: Uuid,
    pub outlet_id: Option<Uuid>,
    pub product_id: Uuid,
    pub calc_mode: CalcMode,
    pub min_amount: i64,
    pub max_amount: i64,
    /// `FLAT_TIER` / `SELL_MINUS_COST`: keuntungan tetap. `TIER_STEP`: admin dasar.
    pub profit_amount: i64,
    /// Basis points (200 = 2.00%, 100 = 1.00%, 50 = 0.50%) — zero float!
    pub rate_bps: i32,
    pub min_profit: i64,
    pub max_profit: Option<i64>,
    /// 1, 500, or 1000
    pub rounding_unit: i32,
    /// `TIER_STEP`: kelipatan nominal yang menambah admin (misal Rp1.000.000).
    pub tier_step: i64,
    /// `TIER_STEP`: tambahan admin per kelipatan `tier_step`.
    pub tier_fee: i64,
    /// `TIER_STEP`: tambahan admin bila transaksi antar bank (provider bukan BRI).
    pub interbank_profit_add: i64,
    pub is_active: bool,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum TariffError {
    #[error("Rentang nominal tarif tidak valid (max_amount < min_amount).")]
    InvalidRange,
    #[error("Rentang nominal tarif saling tumpang tindih.")]
    OverlappingRange,
    #[error("Persentase tarif harus antara 0,01% (1 bps) sampai 25% (2500 bps).")]
    InvalidRateBps,
    #[error("Unit pembulatan wajib 1, 500, atau 1000.")]
    InvalidRoundingUnit,
    #[error("Batas maksimal keuntungan tidak boleh lebih kecil dari batas minimal.")]
    InvalidProfitCap,
    #[error("Mode TIER_STEP wajib punya kelipatan nominal minimal Rp1.")]
    InvalidTierStep,
    #[error("Biaya per kelipatan dan tambahan antar bank tidak boleh negatif.")]
    NegativeTierFee,
}

/// Nama provider yang dianggap "sesama BRI" (tidak kena tarif antar bank).
const HOME_BANK_PROVIDER: &str = "BRI";

/// Antar bank hanya berlaku untuk produk berkelompok `BANK` dengan provider
/// terisi dan bukan BRI (`docs/02` catatan `BR-01`, keputusan 29 Nov 2026).
pub fn is_interbank_provider(provider_group: &str, provider: Option<&str>) -> bool {
    if !provider_group.eq_ignore_ascii_case("BANK") {
        return false;
    }
    match provider.map(str::trim) {
        Some(p) if !p.is_empty() => !p.eq_ignore_ascii_case(HOME_BANK_PROVIDER),
        _ => false,
    }
}

/// Biaya bank efektif: biaya bawaan produk + tambahan antar bank bila relevan.
pub fn effective_cost_amount(
    default_cost: i64,
    interbank_extra_cost: i64,
    is_interbank: bool,
) -> i64 {
    let base = default_cost.max(0);
    if is_interbank {
        base + interbank_extra_cost.max(0)
    } else {
        base
    }
}

/// Validasi satu aturan tarif sebelum disimpan Owner di SCR-10 (BR-01 & 2.3).
pub fn validate_rule(rule: &ProfitRule) -> Result<(), TariffError> {
    if rule.min_amount < 0 || rule.max_amount < rule.min_amount {
        return Err(TariffError::InvalidRange);
    }
    if !matches!(rule.rounding_unit, 1 | 500 | 1000) {
        return Err(TariffError::InvalidRoundingUnit);
    }
    if let Some(max_p) = rule.max_profit
        && max_p < rule.min_profit
    {
        return Err(TariffError::InvalidProfitCap);
    }
    if rule.calc_mode == CalcMode::Percentage && !(1..=2500).contains(&rule.rate_bps) {
        return Err(TariffError::InvalidRateBps);
    }
    if rule.tier_step < 0 {
        return Err(TariffError::InvalidTierStep);
    }
    if rule.tier_fee < 0 || rule.interbank_profit_add < 0 {
        return Err(TariffError::NegativeTierFee);
    }
    if rule.calc_mode == CalcMode::TierStep && rule.tier_step < 1 {
        return Err(TariffError::InvalidTierStep);
    }
    Ok(())
}

/// Anti-overlap untuk pasangan (outlet_id, product_id) aktif (2.3).
pub fn check_no_overlap(
    candidate: &ProfitRule,
    existing: &[ProfitRule],
) -> Result<(), TariffError> {
    for other in existing {
        if !other.is_active || other.id == candidate.id {
            continue;
        }
        if other.outlet_id == candidate.outlet_id && other.product_id == candidate.product_id {
            let overlaps = candidate.min_amount <= other.max_amount
                && candidate.max_amount >= other.min_amount;
            if overlaps {
                return Err(TariffError::OverlappingRange);
            }
        }
    }
    Ok(())
}

/// Jepit hasil ke `min_profit` dan `max_profit` (opsional).
fn clamp_profit(rule: &ProfitRule, mut result: i64) -> i64 {
    if result < rule.min_profit {
        result = rule.min_profit;
    }
    if let Some(cap) = rule.max_profit
        && result > cap
    {
        result = cap;
    }
    result
}

/// Hitung keuntungan integer murni (zero float) untuk 1 aturan tarif (BR-01).
pub fn calculate_profit_for_rule(
    rule: &ProfitRule,
    principal_amount: i64,
    is_interbank: bool,
) -> i64 {
    match rule.calc_mode {
        CalcMode::FlatTier | CalcMode::SellMinusCost => rule.profit_amount.max(0),
        CalcMode::Percentage => {
            // Integer ceil((principal * rate_bps) / 10_000) pakai i128 agar anti-overflow
            let numerator = (principal_amount.max(0) as i128) * (rule.rate_bps.max(0) as i128);
            let raw = (numerator + 9_999) / 10_000;
            let unit = (rule.rounding_unit.max(1)) as i128;
            let rounded = ((raw + unit - 1) / unit) * unit;
            clamp_profit(rule, rounded as i64)
        }
        CalcMode::TierStep => {
            // Kelipatan ekstra: nominal 1..=step -> 0, step+1..=2*step -> 1, dst.
            let step = rule.tier_step.max(1);
            let extra_tiers = (principal_amount.max(1) - 1) / step;
            let base = rule.profit_amount.max(0);
            let tier_total = extra_tiers.max(0).saturating_mul(rule.tier_fee.max(0));
            let interbank_add = if is_interbank {
                rule.interbank_profit_add.max(0)
            } else {
                0
            };
            clamp_profit(
                rule,
                base.saturating_add(tier_total)
                    .saturating_add(interbank_add),
            )
        }
    }
}

/// Cari aturan tarif paling spesifik: outlet override dulu, fallback global (outlet_id = None).
pub fn resolve_profit(
    rules: &[ProfitRule],
    outlet_id: Uuid,
    product_id: Uuid,
    principal_amount: i64,
    is_interbank: bool,
) -> Option<(i64, Uuid)> {
    let outlet_match = rules.iter().find(|r| {
        r.is_active
            && r.outlet_id == Some(outlet_id)
            && r.product_id == product_id
            && principal_amount >= r.min_amount
            && principal_amount <= r.max_amount
    });

    let matched = outlet_match.or_else(|| {
        rules.iter().find(|r| {
            r.is_active
                && r.outlet_id.is_none()
                && r.product_id == product_id
                && principal_amount >= r.min_amount
                && principal_amount <= r.max_amount
        })
    })?;

    Some((
        calculate_profit_for_rule(matched, principal_amount, is_interbank),
        matched.id,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pct_rule(
        product_id: Uuid,
        min: i64,
        max: i64,
        rate_bps: i32,
        min_profit: i64,
        max_profit: Option<i64>,
    ) -> ProfitRule {
        ProfitRule {
            id: Uuid::new_v4(),
            outlet_id: None,
            product_id,
            calc_mode: CalcMode::Percentage,
            min_amount: min,
            max_amount: max,
            profit_amount: 0,
            rate_bps,
            min_profit,
            max_profit,
            rounding_unit: 1000,
            tier_step: 0,
            tier_fee: 0,
            interbank_profit_add: 0,
            is_active: true,
        }
    }

    fn tier_rule(
        product_id: Uuid,
        base: i64,
        step: i64,
        fee: i64,
        interbank_add: i64,
    ) -> ProfitRule {
        ProfitRule {
            id: Uuid::new_v4(),
            outlet_id: None,
            product_id,
            calc_mode: CalcMode::TierStep,
            min_amount: 1_000,
            max_amount: 500_000_000,
            profit_amount: base,
            rate_bps: 0,
            min_profit: 0,
            max_profit: None,
            rounding_unit: 1,
            tier_step: step,
            tier_fee: fee,
            interbank_profit_add: interbank_add,
            is_active: true,
        }
    }

    #[test]
    fn br01_percentage_2pct_default_tarik_setor_exact_integer_math() {
        let prod = Uuid::new_v4();
        let outlet = Uuid::new_v4();
        let rules = vec![
            pct_rule(prod, 1_000, 1_000_000, 200, 5_000, None),
            pct_rule(prod, 1_000_001, 500_000_000, 100, 20_000, None),
        ];

        assert_eq!(
            resolve_profit(&rules, outlet, prod, 100_000, false)
                .unwrap()
                .0,
            5_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 250_000, false)
                .unwrap()
                .0,
            5_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 500_000, false)
                .unwrap()
                .0,
            10_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 1_000_000, false)
                .unwrap()
                .0,
            20_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 2_500_000, false)
                .unwrap()
                .0,
            25_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 5_000_000, false)
                .unwrap()
                .0,
            50_000
        );
    }

    #[test]
    fn br01_outlet_specific_rule_overrides_global_rule() {
        let prod = Uuid::new_v4();
        let outlet = Uuid::new_v4();
        let global = ProfitRule {
            id: Uuid::new_v4(),
            outlet_id: None,
            product_id: prod,
            calc_mode: CalcMode::FlatTier,
            min_amount: 1_000,
            max_amount: 1_000_000,
            profit_amount: 3_000,
            rate_bps: 0,
            min_profit: 0,
            max_profit: None,
            rounding_unit: 1,
            tier_step: 0,
            tier_fee: 0,
            interbank_profit_add: 0,
            is_active: true,
        };
        let mut custom = global.clone();
        custom.id = Uuid::new_v4();
        custom.outlet_id = Some(outlet);
        custom.profit_amount = 4_000;

        let rules = vec![global, custom];
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 50_000, false)
                .unwrap()
                .0,
            4_000
        );
        assert_eq!(
            resolve_profit(&rules, Uuid::new_v4(), prod, 50_000, false)
                .unwrap()
                .0,
            3_000
        );
    }

    /// Angka contoh dari prototype RapiUI (Transfer Bank: admin Rp5.000,
    /// +Rp2.000 per kelipatan Rp1.000.000, +Rp5.000 antar bank).
    #[test]
    fn tier_step_matches_prototype_transfer_bank_examples() {
        let prod = Uuid::new_v4();
        let outlet = Uuid::new_v4();
        let rules = vec![tier_rule(prod, 5_000, 1_000_000, 2_000, 5_000)];

        // Rp500.000 ke BRI: kelipatan 0 -> admin dasar saja.
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 500_000, false)
                .unwrap()
                .0,
            5_000
        );
        // Tepat Rp1.000.000 masih kelipatan 0.
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 1_000_000, false)
                .unwrap()
                .0,
            5_000
        );
        // Rp1.000.001 masuk kelipatan 1.
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 1_000_001, false)
                .unwrap()
                .0,
            7_000
        );
        // Rp2.500.000 ke BCA: 2 kelipatan + antar bank.
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 2_500_000, true)
                .unwrap()
                .0,
            5_000 + 2 * 2_000 + 5_000
        );
    }

    #[test]
    fn tier_step_tarik_tunai_step_500k() {
        let prod = Uuid::new_v4();
        let rules = vec![tier_rule(prod, 5_000, 500_000, 2_500, 5_000)];
        assert_eq!(
            resolve_profit(&rules, Uuid::nil(), prod, 500_000, false)
                .unwrap()
                .0,
            5_000
        );
        assert_eq!(
            resolve_profit(&rules, Uuid::nil(), prod, 1_000_000, false)
                .unwrap()
                .0,
            7_500
        );
        assert_eq!(
            resolve_profit(&rules, Uuid::nil(), prod, 1_000_000, true)
                .unwrap()
                .0,
            12_500
        );
    }

    #[test]
    fn tier_step_respects_min_and_max_profit_clamp() {
        let prod = Uuid::new_v4();
        let mut rule = tier_rule(prod, 2_500, 200_000, 1_000, 0);
        rule.min_profit = 3_000;
        rule.max_profit = Some(6_000);
        assert_eq!(calculate_profit_for_rule(&rule, 50_000, false), 3_000);
        assert_eq!(calculate_profit_for_rule(&rule, 10_000_000, false), 6_000);
    }

    #[test]
    fn interbank_only_for_bank_group_and_non_bri_provider() {
        assert!(is_interbank_provider("BANK", Some("BCA")));
        assert!(is_interbank_provider("bank", Some(" mandiri ")));
        assert!(!is_interbank_provider("BANK", Some("BRI")));
        assert!(!is_interbank_provider("BANK", Some("bri")));
        assert!(!is_interbank_provider("BANK", Some("")));
        assert!(!is_interbank_provider("BANK", None));
        assert!(!is_interbank_provider("EWALLET", Some("DANA")));
        assert!(!is_interbank_provider("NONE", Some("BCA")));
    }

    #[test]
    fn effective_cost_adds_interbank_extra_only_when_interbank() {
        assert_eq!(effective_cost_amount(1_500, 2_500, false), 1_500);
        assert_eq!(effective_cost_amount(1_500, 2_500, true), 4_000);
        assert_eq!(effective_cost_amount(-5, -5, true), 0);
    }

    #[test]
    fn validate_rule_rejects_tier_step_without_step() {
        let prod = Uuid::new_v4();
        let rule = tier_rule(prod, 5_000, 0, 2_000, 0);
        assert_eq!(validate_rule(&rule), Err(TariffError::InvalidTierStep));
        let ok = tier_rule(prod, 5_000, 1_000_000, 2_000, 0);
        assert_eq!(validate_rule(&ok), Ok(()));
    }

    #[test]
    fn rejects_overlapping_tariff_ranges() {
        let prod = Uuid::new_v4();
        let r1 = pct_rule(prod, 1_000, 500_000, 200, 5_000, None);
        let r2 = pct_rule(prod, 500_000, 1_000_000, 200, 5_000, None);
        assert_eq!(
            check_no_overlap(&r2, &[r1]),
            Err(TariffError::OverlappingRange)
        );
    }
}
