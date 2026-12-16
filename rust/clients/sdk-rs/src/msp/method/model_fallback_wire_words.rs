// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::model_fallback::ModelFallbackTrigger;
use serde::Deserialize;
use serde::Deserializer;
use serde::Serialize;
use serde::Serializer;

impl ModelFallbackTrigger {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Refused => "refused",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for ModelFallbackTrigger {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for ModelFallbackTrigger {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "refused" => Self::Refused,
            _ => Self::Unknown(value),
        })
    }
}
