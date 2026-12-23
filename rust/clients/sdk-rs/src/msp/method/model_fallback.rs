// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

/// The fallback policy: the current model's exact `modelId` maps to the model
/// a recognised failure (see `triggers`) switches to on the same provider and profile. `{"models":{}}` is
/// set but empty and switches nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFallbackPolicy {
    /// Keyed by the exact current `modelId`; no alias, wildcard or shorthand.
    pub models: BTreeMap<String, ModelFallbackTarget>,
    /// Which failures switch models. Absent means every trigger is `auto`, so
    /// a policy without it has the earlier bytes. On `state.modelFallback` a
    /// host that applies triggers echoes exactly the four known names with
    /// their effective values (an unknown value verbatim) and never an unknown
    /// name; a host that does not apply triggers leaves it out. A non-object
    /// `triggers` is ignored as if absent, so `models` is never dropped.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "super::model_fallback_wire_words::lenient_triggers"
    )]
    pub triggers: Option<ModelFallbackTriggers>,
}

/// One mode per failure trigger. An absent member is `auto`. A trigger name
/// this build does not know is ignored, never refused, and kept verbatim.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFallbackTriggers {
    /// The provider explicitly refused or blocked the call (today's trigger).
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "super::model_fallback_wire_words::present_mode"
    )]
    pub refusal: Option<ModelFallbackTriggerMode>,
    /// The model's rate limit was hit after the provider's own retries.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "super::model_fallback_wire_words::present_mode"
    )]
    pub rate_limit: Option<ModelFallbackTriggerMode>,
    /// The model was explicitly overloaded (HTTP 529, `overloaded_error`).
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "super::model_fallback_wire_words::present_mode"
    )]
    pub overloaded: Option<ModelFallbackTriggerMode>,
    /// The model is unavailable to this session.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "super::model_fallback_wire_words::present_mode"
    )]
    pub model_unavailable: Option<ModelFallbackTriggerMode>,
    /// Trigger names from a newer client: ignored, and kept verbatim so a
    /// round trip does not drop them. Always empty on the
    /// `state.modelFallback` echo.
    #[serde(flatten)]
    pub unknown: BTreeMap<String, serde_json::Value>,
}

/// Whether a trigger switches models. Open: any other value, a string or not
/// (`true`, `null`), decodes to `Unknown`, re-encodes verbatim, and acts as
/// `off`; a trigger member therefore also admits any non-string value.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum ModelFallbackTriggerMode {
    /// Switch on this failure (the default).
    Auto,
    /// Never switch on this failure.
    Off,
    /// A value from a newer client, kept verbatim and acted on as `off`.
    /// Excluded from the generated schema; never construct it with a known word.
    Unknown(serde_json::Value),
}

/// The model one policy entry falls back to. Provider and profile are always
/// the current ones, resolved as `session/setModel` resolves a selection that
/// omits them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFallbackTarget {
    /// The fallback model's exact ID.
    pub model_id: String,
}

/// Why the model changed by policy: the model a refusal switched away from.
/// The provider never changes, so it is the event's `providerId`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ModelFallbackCause {
    /// The model the session switched away from.
    pub from_model_id: String,
    /// What triggered the switch.
    pub trigger: ModelFallbackTrigger,
}

/// What triggered a fallback switch. Open: a newer host's word decodes to
/// `Unknown` and re-encodes verbatim.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum ModelFallbackTrigger {
    /// The provider explicitly refused or blocked the call.
    Refused,
    /// The model's rate limit, after the provider's own retries.
    RateLimited,
    /// The model was explicitly overloaded.
    Overloaded,
    /// The model was unavailable.
    ModelUnavailable,
    /// A value from a newer host, kept verbatim. Excluded from the generated
    /// schema; never construct it with a known word.
    Unknown(String),
}
