//! Stable schema pin, compatibility epoch and mismatch classification.

use std::fmt;

use crate::msp::SchemaInfo;

/// The stable fingerprint this release expects; a compatibility test keeps it equal to
/// the committed stable manifest and the generated protocol fingerprint.
pub const EXPECTED: &str = crate::msp::GENERATED_FINGERPRINT;

/// The compatibility epoch this release expects: the stable bundle's root
/// `compatibilityEpoch`, derived at build from the same schema bytes as
/// [`EXPECTED`].
pub const EXPECTED_COMPATIBILITY_EPOCH: u32 = decimal_u32(EXPECTED_COMPATIBILITY_EPOCH_TEXT);

// Read as data, like the fingerprint, so the crate includes no generated code.
const EXPECTED_COMPATIBILITY_EPOCH_TEXT: &str = include_str!(concat!(
    env!("OUT_DIR"),
    "/msp-stable-compatibility-epoch.txt"
));

/// Bare decimal digits that fit a `u32`, read at compile time; anything else
/// fails the build.
const fn decimal_u32(text: &str) -> u32 {
    let digits = text.as_bytes();
    assert!(
        !digits.is_empty(),
        "the build-derived compatibility epoch is empty"
    );
    let mut value: u64 = 0;
    let mut index = 0;
    while index < digits.len() {
        let digit = digits[index];
        assert!(
            digit.is_ascii_digit(),
            "the build-derived compatibility epoch is not bare decimal digits"
        );
        value = value * 10 + (digit - b'0') as u64;
        assert!(
            value <= u32::MAX as u64,
            "the build-derived compatibility epoch does not fit a u32"
        );
        index += 1;
    }
    value as u32
}

/// A newer (or older) host reports a different fingerprint. Warning-only:
/// clients may still use compatible methods without losing the session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FingerprintWarning {
    /// The fingerprint this SDK release was generated from.
    pub expected: &'static str,
    /// The fingerprint the host reported.
    pub actual: String,
}

impl FingerprintWarning {
    /// Returns a warning on mismatch, without refusing any independent action.
    #[must_use]
    pub fn for_server(actual: impl Into<String>) -> Option<Self> {
        let actual = actual.into();
        (actual != EXPECTED).then_some(Self {
            expected: EXPECTED,
            actual,
        })
    }
}

/// How a served fingerprint mismatch reads against this SDK's pins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum SchemaTier {
    /// The served epoch equals this SDK's or is absent: every difference is
    /// additive, so the connection proceeds with a warning.
    Additive,
    /// The served epoch differs: a declared non-additive advance lies between
    /// the host's schema and this SDK's.
    DeclaredBreaking,
}

/// A served schema whose fingerprint differs from this SDK's, with the tier
/// its epoch declares.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub struct SchemaMismatch {
    /// The tier the served epoch declares.
    pub tier: SchemaTier,
    /// The fingerprint this SDK release was generated from.
    pub expected: &'static str,
    /// The compatibility epoch this SDK release was generated from.
    pub expected_epoch: u32,
    /// The fingerprint the host served.
    pub served: String,
    /// The compatibility epoch the host served; `None` when it served none
    /// (or, with the refusal setting off, one that was not usable).
    pub served_epoch: Option<u32>,
}

impl fmt::Display for SchemaMismatch {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        let served_epoch = self
            .served_epoch
            .map_or_else(|| "unknown".to_owned(), |epoch| epoch.to_string());
        match self.tier {
            SchemaTier::DeclaredBreaking => write!(
                formatter,
                "the host serves schema {} at compatibility epoch {served_epoch}, a declared \
                 breaking change from this SDK's schema {} at epoch {}; rebuild against the \
                 host's schema bundle",
                self.served, self.expected, self.expected_epoch
            ),
            SchemaTier::Additive => write!(
                formatter,
                "the host serves schema {} at compatibility epoch {served_epoch}, an additive \
                 change from this SDK's schema {} at epoch {}",
                self.served, self.expected, self.expected_epoch
            ),
        }
    }
}

impl std::error::Error for SchemaMismatch {}

/// Classifies a served schema against this SDK's pins: `None` when the fingerprints are equal; otherwise
/// the additive tier when the served epoch equals this SDK's or is absent,
/// and the declared-breaking tier when it differs.
#[must_use]
pub fn classify_served_schema(served: &SchemaInfo) -> Option<SchemaMismatch> {
    if served.fingerprint == EXPECTED {
        return None;
    }
    let tier = match served.compatibility_epoch {
        Some(epoch) if epoch != EXPECTED_COMPATIBILITY_EPOCH => SchemaTier::DeclaredBreaking,
        _ => SchemaTier::Additive,
    };
    Some(SchemaMismatch {
        tier,
        expected: EXPECTED,
        expected_epoch: EXPECTED_COMPATIBILITY_EPOCH,
        served: served.fingerprint.clone(),
        served_epoch: served.compatibility_epoch,
    })
}

#[cfg(test)]
mod decimal_u32_tests {
    use super::decimal_u32;

    // The committed epoch is a single digit, so the pin
    // alone never exercises the multi-digit math; these cases do.
    #[test]
    fn reads_bare_decimal_digits() {
        assert_eq!(decimal_u32("0"), 0);
        assert_eq!(decimal_u32("7"), 7);
        assert_eq!(decimal_u32("12"), 12);
        assert_eq!(decimal_u32("4294967295"), u32::MAX);
    }

    #[test]
    #[should_panic(expected = "does not fit a u32")]
    fn refuses_a_value_past_u32() {
        decimal_u32("4294967296");
    }

    #[test]
    #[should_panic(expected = "not bare decimal digits")]
    fn refuses_a_non_digit() {
        decimal_u32("1x");
    }

    #[test]
    #[should_panic(expected = "is empty")]
    fn refuses_empty_text() {
        decimal_u32("");
    }
}
