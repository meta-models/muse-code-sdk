// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use serde::Deserialize;
use serde::Serialize;

/// `capabilities.skillProvider` in `initialize` params, and the host's echo
/// of the effective value in the result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillProviderCapability {
    /// The wire version; only `1` is defined.
    pub version: u32,
    /// The client's own tool that loads a provider skill by its `msp:<name>`
    /// id, named as the session's tool list names it. While set, the provider
    /// catalog names it in place of `read_skill`. 1 to 128 ASCII letters,
    /// digits, `_`, `.` or `-`; a string of any other shape counts as absent,
    /// and the echo leaves it out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub loader_tool: Option<String>,
}
