// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::model_fallback::ModelFallbackTrigger;
use super::model_fallback::ModelFallbackTriggerMode;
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
            Self::RateLimited => "rateLimited",
            Self::Overloaded => "overloaded",
            Self::ModelUnavailable => "modelUnavailable",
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
            "rateLimited" => Self::RateLimited,
            "overloaded" => Self::Overloaded,
            "modelUnavailable" => Self::ModelUnavailable,
            _ => Self::Unknown(value),
        })
    }
}

impl Serialize for ModelFallbackTriggerMode {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        match self {
            Self::Auto => serializer.serialize_str("auto"),
            Self::Off => serializer.serialize_str("off"),
            Self::Unknown(value) => value.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for ModelFallbackTriggerMode {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = serde_json::Value::deserialize(deserializer)?;
        Ok(match value.as_str() {
            Some("auto") => Self::Auto,
            Some("off") => Self::Off,
            _ => Self::Unknown(value),
        })
    }
}

/// `ModelFallbackPolicy.triggers`: an object decodes as triggers; any other
/// value (`null`, an array, a string) is ignored as if absent, so the policy
/// and its `models` still decode.
pub(super) fn lenient_triggers<'de, D>(
    deserializer: D,
) -> Result<Option<super::model_fallback::ModelFallbackTriggers>, D::Error>
where
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    if !value.is_object() {
        return Ok(None);
    }
    serde_json::from_value(value)
        .map(Some)
        .map_err(serde::de::Error::custom)
}

/// A present trigger member, `null` included: `null` is a value from a newer
/// client, kept verbatim and acted on as `off`, not the absence that means
/// `auto`.
pub(super) fn present_mode<'de, D>(
    deserializer: D,
) -> Result<Option<ModelFallbackTriggerMode>, D::Error>
where
    D: Deserializer<'de>,
{
    ModelFallbackTriggerMode::deserialize(deserializer).map(Some)
}
