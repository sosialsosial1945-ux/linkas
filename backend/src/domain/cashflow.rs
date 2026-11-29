use crate::domain::lifecycle::TxStatus;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CashFlowDirection {
    /// Pelanggan bayar ke gerai (Setor, Transfer, PPOB, Pulsa)
    Inflow,
    /// Pelanggan ambil uang fisik dari laci (Tarik Tunai)
    Outflow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentMethod {
    Cash,
    Transfer,
    Qris,
    DebitEdc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TxLedgerRow {
    pub status: TxStatus,
    pub direction: CashFlowDirection,
    pub payment_method: PaymentMethod,
    pub principal_amount: i64,
    pub profit_amount: i64,
    pub cost_amount: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ExpenseLedgerRow {
    pub active: bool,
    pub payment_method: PaymentMethod,
    pub amount: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReceivablePaymentRow {
    pub payment_method: PaymentMethod,
    pub amount: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyCashAndProfitSummary {
    /// BR-05: hanya transaksi POSTED
    pub posted_count: i64,
    pub gross_profit: i64,
    pub total_expenses: i64,
    pub net_business_profit: i64,
    pub total_turnover: i64,

    /// BR-08: Hold Cash terpisah untuk PENDING_VOID
    pub pending_void_count: i64,
    pub pending_void_held_amount: i64,
    pub voided_count: i64,

    /// BR-18: Pemisahan otomatis Uang Fisik Laci vs Non-Tunai
    pub physical_cash_in: i64,
    pub physical_cash_out: i64,
    pub physical_cash_net_delta: i64,
    pub non_cash_transfer: i64,
    pub non_cash_qris: i64,
    pub non_cash_debit_edc: i64,

    /// Invarian 2.4 #4: rincian total_turnover per payment_method (khusus POSTED)
    pub turnover_cash: i64,
    pub turnover_transfer: i64,
    pub turnover_qris: i64,
    pub turnover_debit_edc: i64,
}

/// Menghitung seluruh ringkasan laba & arus fisik vs non-tunai secara deterministik
/// sesuai BR-05, BR-08, BR-18, dan Invarian Laporan 2.4.
pub fn summarize_ledger(
    transactions: &[TxLedgerRow],
    expenses: &[ExpenseLedgerRow],
    receivable_payments: &[ReceivablePaymentRow],
) -> DailyCashAndProfitSummary {
    let mut s = DailyCashAndProfitSummary::default();

    for tx in transactions {
        let total = tx.principal_amount + tx.profit_amount;
        let net_tx_profit = tx.profit_amount - tx.cost_amount;

        match tx.status {
            TxStatus::PendingVoid => {
                s.pending_void_count += 1;
                s.pending_void_held_amount += total;
            }
            TxStatus::Voided => {
                s.voided_count += 1;
            }
            TxStatus::Posted => {
                s.posted_count += 1;
                s.gross_profit += net_tx_profit;
                s.total_turnover += total;

                match tx.payment_method {
                    PaymentMethod::Cash => s.turnover_cash += total,
                    PaymentMethod::Transfer => s.turnover_transfer += total,
                    PaymentMethod::Qris => s.turnover_qris += total,
                    PaymentMethod::DebitEdc => s.turnover_debit_edc += total,
                }

                // BR-18: Pisahkan arus fisik laci vs non-tunai
                match tx.direction {
                    CashFlowDirection::Outflow => {
                        // Tarik Tunai: pelanggan mengambil nominal pokok fisik dari laci
                        s.physical_cash_out += tx.principal_amount;
                        if tx.payment_method == PaymentMethod::Cash {
                            // Admin dibayar tunai terpisah ke laci
                            s.physical_cash_in += tx.profit_amount;
                        } else {
                            // Dana gesek/transfer pelanggan masuk ke kanal non-tunai
                            match tx.payment_method {
                                PaymentMethod::Transfer => s.non_cash_transfer += total,
                                PaymentMethod::Qris => s.non_cash_qris += total,
                                PaymentMethod::DebitEdc => s.non_cash_debit_edc += total,
                                PaymentMethod::Cash => {}
                            }
                        }
                    }
                    CashFlowDirection::Inflow => match tx.payment_method {
                        PaymentMethod::Cash => s.physical_cash_in += total,
                        PaymentMethod::Transfer => s.non_cash_transfer += total,
                        PaymentMethod::Qris => s.non_cash_qris += total,
                        PaymentMethod::DebitEdc => s.non_cash_debit_edc += total,
                    },
                }
            }
        }
    }

    for ex in expenses {
        if !ex.active {
            continue;
        }
        s.total_expenses += ex.amount;
        if ex.payment_method == PaymentMethod::Cash {
            s.physical_cash_out += ex.amount;
        }
    }

    for rp in receivable_payments {
        match rp.payment_method {
            PaymentMethod::Cash => s.physical_cash_in += rp.amount,
            PaymentMethod::Transfer => s.non_cash_transfer += rp.amount,
            PaymentMethod::Qris => s.non_cash_qris += rp.amount,
            PaymentMethod::DebitEdc => s.non_cash_debit_edc += rp.amount,
        }
    }

    s.net_business_profit = s.gross_profit - s.total_expenses;
    s.physical_cash_net_delta = s.physical_cash_in - s.physical_cash_out;
    s
}

/// Verifikasi seluruh 5 Invarian Konsistensi Laporan (docs/02-business-rules.md §2.4).
pub fn verify_report_invariants(
    combined: &DailyCashAndProfitSummary,
    per_outlet: &[DailyCashAndProfitSummary],
    central_expenses: i64,
    total_raw_tx_rows: i64,
) -> bool {
    let sum_outlet_gross: i64 = per_outlet.iter().map(|o| o.gross_profit).sum();
    let sum_outlet_exp: i64 = per_outlet.iter().map(|o| o.total_expenses).sum();

    let inv1 = sum_outlet_gross == combined.gross_profit;
    let inv2 = sum_outlet_exp + central_expenses == combined.total_expenses;
    let inv3 = combined.gross_profit - combined.total_expenses == combined.net_business_profit;
    let inv4 = combined.total_turnover
        == combined.turnover_cash
            + combined.turnover_transfer
            + combined.turnover_qris
            + combined.turnover_debit_edc;
    let inv5 = total_raw_tx_rows
        == combined.posted_count + combined.pending_void_count + combined.voided_count;

    inv1 && inv2 && inv3 && inv4 && inv5
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn br05_br08_br18_excludes_pending_void_and_splits_physical_vs_non_cash() {
        let txs = vec![
            // Setor Tunai dibayar Cash -> laci masuk +1.010.000
            TxLedgerRow {
                status: TxStatus::Posted,
                direction: CashFlowDirection::Inflow,
                payment_method: PaymentMethod::Cash,
                principal_amount: 1_000_000,
                profit_amount: 10_000,
                cost_amount: 1_500,
            },
            // Tarik Tunai via Debit EDC -> laci keluar -500.000, Debit EDC +510.000
            TxLedgerRow {
                status: TxStatus::Posted,
                direction: CashFlowDirection::Outflow,
                payment_method: PaymentMethod::DebitEdc,
                principal_amount: 500_000,
                profit_amount: 10_000,
                cost_amount: 1_500,
            },
            // Transfer bayar QRIS -> laci 0, QRIS +205.000
            TxLedgerRow {
                status: TxStatus::Posted,
                direction: CashFlowDirection::Inflow,
                payment_method: PaymentMethod::Qris,
                principal_amount: 200_000,
                profit_amount: 5_000,
                cost_amount: 1_000,
            },
            // PENDING_VOID -> HARUS DI-HOLD (tidak masuk total aktif & laci!)
            TxLedgerRow {
                status: TxStatus::PendingVoid,
                direction: CashFlowDirection::Inflow,
                payment_method: PaymentMethod::Cash,
                principal_amount: 1_000_000,
                profit_amount: 20_000,
                cost_amount: 1_500,
            },
            // VOIDED -> HARUS 0 di seluruh total aktif
            TxLedgerRow {
                status: TxStatus::Voided,
                direction: CashFlowDirection::Inflow,
                payment_method: PaymentMethod::Cash,
                principal_amount: 500_000,
                profit_amount: 10_000,
                cost_amount: 1_500,
            },
        ];

        let expenses = vec![ExpenseLedgerRow {
            active: true,
            payment_method: PaymentMethod::Cash,
            amount: 45_000,
        }];

        let rec_payments = vec![
            ReceivablePaymentRow {
                payment_method: PaymentMethod::Cash,
                amount: 100_000,
            },
            ReceivablePaymentRow {
                payment_method: PaymentMethod::Transfer,
                amount: 250_000,
            },
        ];

        let summary = summarize_ledger(&txs, &expenses, &rec_payments);

        assert_eq!(summary.posted_count, 3);
        assert_eq!(summary.pending_void_count, 1);
        assert_eq!(summary.pending_void_held_amount, 1_020_000);
        assert_eq!(summary.voided_count, 1);
        assert_eq!(summary.gross_profit, 21_000);
        assert_eq!(summary.total_expenses, 45_000);
        assert_eq!(summary.net_business_profit, -24_000);
        assert_eq!(summary.physical_cash_in, 1_110_000);
        assert_eq!(summary.physical_cash_out, 545_000);
        assert_eq!(summary.physical_cash_net_delta, 565_000);
        assert_eq!(summary.non_cash_debit_edc, 510_000);
        assert_eq!(summary.non_cash_qris, 205_000);
        assert_eq!(summary.non_cash_transfer, 250_000);
        assert!(verify_report_invariants(
            &summary,
            &[summary],
            0,
            txs.len() as i64
        ));
    }

    #[test]
    fn tc020_report_invariants_across_multiple_outlets_plus_central_opex() {
        let g1_txs = [TxLedgerRow {
            status: TxStatus::Posted,
            direction: CashFlowDirection::Inflow,
            payment_method: PaymentMethod::Cash,
            principal_amount: 1_000_000,
            profit_amount: 15_000,
            cost_amount: 1_500,
        }];
        let g2_txs = [TxLedgerRow {
            status: TxStatus::Posted,
            direction: CashFlowDirection::Inflow,
            payment_method: PaymentMethod::Transfer,
            principal_amount: 500_000,
            profit_amount: 10_000,
            cost_amount: 2_500,
        }];
        let g1_exp = [ExpenseLedgerRow {
            active: true,
            payment_method: PaymentMethod::Cash,
            amount: 5_000,
        }];
        let central_exp = [ExpenseLedgerRow {
            active: true,
            payment_method: PaymentMethod::Transfer,
            amount: 10_000,
        }];

        let s1 = summarize_ledger(&g1_txs, &g1_exp, &[]);
        let s2 = summarize_ledger(&g2_txs, &[], &[]);
        let combined = summarize_ledger(&[g1_txs[0], g2_txs[0]], &[g1_exp[0], central_exp[0]], &[]);

        assert!(verify_report_invariants(&combined, &[s1, s2], 10_000, 2));
        assert_eq!(combined.gross_profit, 21_000);
        assert_eq!(combined.total_expenses, 15_000);
        assert_eq!(combined.net_business_profit, 6_000);
    }
}
