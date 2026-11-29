use chrono::{DateTime, NaiveDate, Utc};
use chrono_tz::Asia::Jakarta;
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum DateRangeError {
    #[error("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.")]
    EndBeforeStart,
    #[error("Rentang tanggal ekspor maksimal {0} hari.")]
    RangeExceeded(i64),
}

/// BR-06: Konversi timestamp UTC ke tanggal bisnis WIB (`Asia/Jakarta`, UTC+7).
pub fn business_date_wib(utc: DateTime<Utc>) -> NaiveDate {
    utc.with_timezone(&Jakarta).date_naive()
}

/// Validasi rentang tanggal filter & ekspor (docs/02 §2.3 & API-16 max 90 hari).
pub fn validate_date_range(
    start: NaiveDate,
    end: NaiveDate,
    max_days: Option<i64>,
) -> Result<(), DateRangeError> {
    if end < start {
        return Err(DateRangeError::EndBeforeStart);
    }
    if let Some(limit) = max_days {
        let span_days = (end - start).num_days() + 1;
        if span_days > limit {
            return Err(DateRangeError::RangeExceeded(limit));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn br06_cutoff_wib_rolls_over_at_17_00_utc() {
        let before_midnight = Utc.with_ymd_and_hms(2026, 11, 28, 16, 59, 50).unwrap();
        assert_eq!(
            business_date_wib(before_midnight),
            NaiveDate::from_ymd_opt(2026, 11, 28).unwrap()
        );

        let after_midnight = Utc.with_ymd_and_hms(2026, 11, 28, 17, 0, 5).unwrap();
        assert_eq!(
            business_date_wib(after_midnight),
            NaiveDate::from_ymd_opt(2026, 11, 29).unwrap()
        );
    }

    #[test]
    fn validates_date_range_and_export_limit() {
        let d1 = NaiveDate::from_ymd_opt(2026, 11, 1).unwrap();
        let d2 = NaiveDate::from_ymd_opt(2026, 11, 28).unwrap();
        let d3 = NaiveDate::from_ymd_opt(2027, 3, 1).unwrap();

        assert!(validate_date_range(d1, d2, Some(90)).is_ok());
        assert_eq!(
            validate_date_range(d2, d1, None),
            Err(DateRangeError::EndBeforeStart)
        );
        assert_eq!(
            validate_date_range(d1, d3, Some(90)),
            Err(DateRangeError::RangeExceeded(90))
        );
    }
}
