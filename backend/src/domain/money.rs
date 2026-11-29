use thiserror::Error;

/// Batas nominal transaksi sesuai docs/02-business-rules.md (BR-04 & 2.3).
pub const MIN_PRINCIPAL_RP: i64 = 1_000;
pub const MAX_PRINCIPAL_RP: i64 = 500_000_000;
pub const MAX_PROFIT_RP: i64 = 50_000_000;
pub const MAX_COST_RP: i64 = 50_000_000;
pub const MIN_EXPENSE_RP: i64 = 500;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MoneyError {
    #[error("Nominal minimal Rp1.000 dan tidak boleh kosong.")]
    PrincipalTooSmall,
    #[error("Nominal melebihi batas maksimal Rp500.000.000.")]
    PrincipalTooLarge,
    #[error("Keuntungan tidak boleh negatif atau melebihi Rp50.000.000.")]
    InvalidProfit,
    #[error("Biaya bank tidak boleh negatif atau melebihi Rp50.000.000.")]
    InvalidCost,
    #[error("Perhitungan uang melebihi kapasitas integer.")]
    Overflow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TransactionAmounts {
    pub principal_amount: i64,
    pub profit_amount: i64,
    pub cost_amount: i64,
    /// BR-02: total_amount = principal_amount + profit_amount
    pub total_amount: i64,
    /// BR-03: net_profit = profit_amount - cost_amount
    pub net_profit: i64,
}

/// Validasi & hitung nominal transaksi dalam integer Rupiah murni (BR-02, BR-03, BR-04).
pub fn compute_transaction_amounts(
    principal_amount: i64,
    profit_amount: i64,
    cost_amount: i64,
) -> Result<TransactionAmounts, MoneyError> {
    if principal_amount < MIN_PRINCIPAL_RP {
        return Err(MoneyError::PrincipalTooSmall);
    }
    if principal_amount > MAX_PRINCIPAL_RP {
        return Err(MoneyError::PrincipalTooLarge);
    }
    if !(0..=MAX_PROFIT_RP).contains(&profit_amount) {
        return Err(MoneyError::InvalidProfit);
    }
    if !(0..=MAX_COST_RP).contains(&cost_amount) {
        return Err(MoneyError::InvalidCost);
    }

    let total_amount = principal_amount
        .checked_add(profit_amount)
        .ok_or(MoneyError::Overflow)?;
    let net_profit = profit_amount
        .checked_sub(cost_amount)
        .ok_or(MoneyError::Overflow)?;

    Ok(TransactionAmounts {
        principal_amount,
        profit_amount,
        cost_amount,
        total_amount,
        net_profit,
    })
}

/// Format Rupiah sesuai Panduan UX Copy Amartha (Rp tanpa spasi + titik ribuan).
pub fn format_rupiah(amount: i64) -> String {
    let negative = amount < 0;
    let digits = amount.unsigned_abs().to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3 + 4);
    if negative {
        out.push('-');
    }
    out.push_str("Rp");
    let len = digits.len();
    for (idx, ch) in digits.chars().enumerate() {
        if idx > 0 && (len - idx).is_multiple_of(3) {
            out.push('.');
        }
        out.push(ch);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn br02_br03_computes_total_and_net_profit() {
        let a = compute_transaction_amounts(1_000_000, 10_000, 2_500).unwrap();
        assert_eq!(a.total_amount, 1_010_000);
        assert_eq!(a.net_profit, 7_500);
    }

    #[test]
    fn br04_rejects_out_of_range_amounts() {
        assert_eq!(
            compute_transaction_amounts(999, 5_000, 0),
            Err(MoneyError::PrincipalTooSmall)
        );
        assert_eq!(
            compute_transaction_amounts(500_000_001, 5_000, 0),
            Err(MoneyError::PrincipalTooLarge)
        );
        assert_eq!(
            compute_transaction_amounts(100_000, -1, 0),
            Err(MoneyError::InvalidProfit)
        );
    }

    #[test]
    fn formats_rupiah_without_space() {
        assert_eq!(format_rupiah(0), "Rp0");
        assert_eq!(format_rupiah(10_000), "Rp10.000");
        assert_eq!(format_rupiah(1_010_000), "Rp1.010.000");
        assert_eq!(format_rupiah(-45_000), "-Rp45.000");
    }
}
