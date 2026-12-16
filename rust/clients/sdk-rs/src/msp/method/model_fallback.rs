// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

/// The fallback policy: the current model's exact `modelId` maps to the model
/// a refusal switches to on the same provider and profile. `{"models":{}}` is
/// set but empty and switches nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFallbackPolicy {
    /// Keyed by the exact current `modelId`; no alias, wildcard or shorthand.
    pub models: BTreeMap<String, ModelFallbackTarget>,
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
    /// A value from a newer host, kept verbatim. Excluded from the generated
    /// schema; never construct it with a known word.
    Unknown(String),
}
