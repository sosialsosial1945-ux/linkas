use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum UserRole {
    Owner,
    Staff,
}

impl UserRole {
    pub fn as_db_str(self) -> &'static str {
        match self {
            UserRole::Owner => "OWNER",
            UserRole::Staff => "STAFF",
        }
    }

    pub fn from_db_str(raw: &str) -> Option<Self> {
        match raw {
            "OWNER" => Some(UserRole::Owner),
            "STAFF" => Some(UserRole::Staff),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TxStatus {
    Posted,
    PendingVoid,
    Voided,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum VoidDecision {
    Approve,
    Reject,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ExpenseStatus {
    Active,
    Voided,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReceivableType {
    Kasbon,
    SalahTf,
    DanaTalangan,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReceivableStatus {
    Open,
    Partial,
    Settled,
    WrittenOff,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum LifecycleError {
    #[error("Transaksi yang sudah dibatalkan bersifat permanen dan tidak bisa diubah lagi.")]
    ImmutableVoided,
    #[error("Transaksi ini sudah diajukan batal atau sudah dibatalkan.")]
    InvalidStateTransition,
    #[error("Hanya Owner yang berwenang melakukan tindakan ini.")]
    ForbiddenRole,
    #[error("Alasan pembatalan wajib diisi minimal 5 karakter.")]
    ReasonTooShort,
    #[error("Catatan uang belum kembali ini sudah selesai dan bersifat permanen.")]
    ReceivableImmutable,
    #[error("Nominal pembayaran melebihi sisa tagihan yang belum kembali.")]
    Overpayment,
}

/// Validasi pengajuan batal (BR-07, BR-08, BR-09).
pub fn transition_request_void(
    current: TxStatus,
    reason: &str,
) -> Result<TxStatus, LifecycleError> {
    if reason.trim().chars().count() < 5 {
        return Err(LifecycleError::ReasonTooShort);
    }
    match current {
        TxStatus::Posted => Ok(TxStatus::PendingVoid),
        TxStatus::PendingVoid => Err(LifecycleError::InvalidStateTransition),
        TxStatus::Voided => Err(LifecycleError::ImmutableVoided),
    }
}

/// Validasi keputusan Owner Approve/Reject (BR-09, BR-10).
pub fn transition_decide_void(
    actor_role: UserRole,
    current: TxStatus,
    decision: VoidDecision,
) -> Result<TxStatus, LifecycleError> {
    if actor_role != UserRole::Owner {
        return Err(LifecycleError::ForbiddenRole);
    }
    match current {
        TxStatus::Voided => Err(LifecycleError::ImmutableVoided),
        TxStatus::PendingVoid => match decision {
            VoidDecision::Approve => Ok(TxStatus::Voided),
            VoidDecision::Reject => Ok(TxStatus::Posted),
        },
        TxStatus::Posted => Err(LifecycleError::InvalidStateTransition),
    }
}

/// Pembatalan langsung oleh Owner pada transaksi POSTED (2.2).
pub fn transition_owner_direct_void(
    actor_role: UserRole,
    current: TxStatus,
    reason: &str,
) -> Result<TxStatus, LifecycleError> {
    if actor_role != UserRole::Owner {
        return Err(LifecycleError::ForbiddenRole);
    }
    if reason.trim().chars().count() < 5 {
        return Err(LifecycleError::ReasonTooShort);
    }
    match current {
        TxStatus::Posted => Ok(TxStatus::Voided),
        TxStatus::Voided => Err(LifecycleError::ImmutableVoided),
        TxStatus::PendingVoid => Err(LifecycleError::InvalidStateTransition),
    }
}

/// Void pengeluaran operasional — hanya Owner (BR-11, 2.2 C).
pub fn transition_void_expense(
    actor_role: UserRole,
    current: ExpenseStatus,
) -> Result<ExpenseStatus, LifecycleError> {
    if actor_role != UserRole::Owner {
        return Err(LifecycleError::ForbiddenRole);
    }
    match current {
        ExpenseStatus::Active => Ok(ExpenseStatus::Voided),
        ExpenseStatus::Voided => Err(LifecycleError::ImmutableVoided),
    }
}

/// Pembayaran cicilan / pelunasan Uang Belum Kembali (BR-17).
pub fn transition_receivable_payment(
    current: ReceivableStatus,
    total_amount: i64,
    already_paid: i64,
    payment_amount: i64,
) -> Result<(ReceivableStatus, i64), LifecycleError> {
    if matches!(
        current,
        ReceivableStatus::Settled | ReceivableStatus::WrittenOff
    ) {
        return Err(LifecycleError::ReceivableImmutable);
    }
    let remaining = total_amount.saturating_sub(already_paid);
    if payment_amount <= 0 || payment_amount > remaining {
        return Err(LifecycleError::Overpayment);
    }
    let new_paid = already_paid + payment_amount;
    let next_status = if new_paid >= total_amount {
        ReceivableStatus::Settled
    } else {
        ReceivableStatus::Partial
    };
    Ok((next_status, new_paid))
}

/// Penghapusan piutang menjadi kerugian (WRITTEN_OFF) — khusus Owner (BR-17).
pub fn transition_receivable_write_off(
    actor_role: UserRole,
    current: ReceivableStatus,
) -> Result<ReceivableStatus, LifecycleError> {
    if actor_role != UserRole::Owner {
        return Err(LifecycleError::ForbiddenRole);
    }
    match current {
        ReceivableStatus::Open | ReceivableStatus::Partial => Ok(ReceivableStatus::WrittenOff),
        ReceivableStatus::Settled | ReceivableStatus::WrittenOff => {
            Err(LifecycleError::ReceivableImmutable)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn br08_br09_br10_void_lifecycle_and_segregation_of_duties() {
        let s1 = transition_request_void(TxStatus::Posted, "Salah ketik nominal").unwrap();
        assert_eq!(s1, TxStatus::PendingVoid);

        assert_eq!(
            transition_request_void(TxStatus::PendingVoid, "Ajukan lagi"),
            Err(LifecycleError::InvalidStateTransition)
        );
        assert_eq!(
            transition_decide_void(
                UserRole::Staff,
                TxStatus::PendingVoid,
                VoidDecision::Approve
            ),
            Err(LifecycleError::ForbiddenRole)
        );
        assert_eq!(
            transition_decide_void(UserRole::Owner, TxStatus::PendingVoid, VoidDecision::Reject),
            Ok(TxStatus::Posted)
        );
        let voided = transition_decide_void(
            UserRole::Owner,
            TxStatus::PendingVoid,
            VoidDecision::Approve,
        )
        .unwrap();
        assert_eq!(voided, TxStatus::Voided);
        assert_eq!(
            transition_decide_void(UserRole::Owner, TxStatus::Voided, VoidDecision::Reject),
            Err(LifecycleError::ImmutableVoided)
        );
        assert_eq!(
            transition_request_void(TxStatus::Voided, "Coba ubah"),
            Err(LifecycleError::ImmutableVoided)
        );
    }

    #[test]
    fn br17_receivable_partial_settled_and_owner_write_off() {
        let (st1, paid1) =
            transition_receivable_payment(ReceivableStatus::Open, 1_000_000, 0, 400_000).unwrap();
        assert_eq!(st1, ReceivableStatus::Partial);
        assert_eq!(paid1, 400_000);

        // Overpayment rejected
        assert_eq!(
            transition_receivable_payment(st1, 1_000_000, paid1, 700_000),
            Err(LifecycleError::Overpayment)
        );

        // Staff cannot write off
        assert_eq!(
            transition_receivable_write_off(UserRole::Staff, st1),
            Err(LifecycleError::ForbiddenRole)
        );

        // Full settlement -> immutable
        let (st2, paid2) = transition_receivable_payment(st1, 1_000_000, paid1, 600_000).unwrap();
        assert_eq!(st2, ReceivableStatus::Settled);
        assert_eq!(paid2, 1_000_000);
        assert_eq!(
            transition_receivable_write_off(UserRole::Owner, st2),
            Err(LifecycleError::ReceivableImmutable)
        );
    }

    #[test]
    fn br11_only_owner_can_void_expense_once() {
        assert_eq!(
            transition_void_expense(UserRole::Staff, ExpenseStatus::Active),
            Err(LifecycleError::ForbiddenRole)
        );
        assert_eq!(
            transition_void_expense(UserRole::Owner, ExpenseStatus::Active),
            Ok(ExpenseStatus::Voided)
        );
        assert_eq!(
            transition_void_expense(UserRole::Owner, ExpenseStatus::Voided),
            Err(LifecycleError::ImmutableVoided)
        );
    }
}
