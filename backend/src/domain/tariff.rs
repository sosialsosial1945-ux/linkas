use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CalcMode {
    FlatTier,
    Percentage,
    SellMinusCost,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProfitRule {
    pub id: Uuid,
    pub outlet_id: Option<Uuid>,
    pub product_id: Uuid,
    pub calc_mode: CalcMode,
    pub min_amount: i64,
    pub max_amount: i64,
    pub profit_amount: i64,
    /// Basis points (200 = 2.00%, 100 = 1.00%, 50 = 0.50%) — zero float!
    pub rate_bps: i32,
    pub min_profit: i64,
    pub max_profit: Option<i64>,
    /// 1, 500, or 1000
    pub rounding_unit: i32,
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

/// Hitung keuntungan integer murni (zero float) untuk 1 aturan tarif (BR-01).
pub fn calculate_profit_for_rule(rule: &ProfitRule, principal_amount: i64) -> i64 {
    match rule.calc_mode {
        CalcMode::FlatTier | CalcMode::SellMinusCost => rule.profit_amount.max(0),
        CalcMode::Percentage => {
            // Integer ceil((principal * rate_bps) / 10_000) pakai i128 agar anti-overflow
            let numerator = (principal_amount.max(0) as i128) * (rule.rate_bps.max(0) as i128);
            let raw = (numerator + 9_999) / 10_000;
            let unit = (rule.rounding_unit.max(1)) as i128;
            let rounded = ((raw + unit - 1) / unit) * unit;
            let mut result = rounded as i64;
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
    }
}

/// Cari aturan tarif paling spesifik: outlet override dulu, fallback global (outlet_id = None).
pub fn resolve_profit(
    rules: &[ProfitRule],
    outlet_id: Uuid,
    product_id: Uuid,
    principal_amount: i64,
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
        calculate_profit_for_rule(matched, principal_amount),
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
            resolve_profit(&rules, outlet, prod, 100_000).unwrap().0,
            5_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 250_000).unwrap().0,
            5_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 500_000).unwrap().0,
            10_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 1_000_000).unwrap().0,
            20_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 2_500_000).unwrap().0,
            25_000
        );
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 5_000_000).unwrap().0,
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
            is_active: true,
        };
        let mut custom = global.clone();
        custom.id = Uuid::new_v4();
        custom.outlet_id = Some(outlet);
        custom.profit_amount = 4_000;

        let rules = vec![global, custom];
        assert_eq!(
            resolve_profit(&rules, outlet, prod, 50_000).unwrap().0,
            4_000
        );
        assert_eq!(
            resolve_profit(&rules, Uuid::new_v4(), prod, 50_000)
                .unwrap()
                .0,
            3_000
        );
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
