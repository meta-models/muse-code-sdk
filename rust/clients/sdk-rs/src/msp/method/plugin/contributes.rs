// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use crate::msp::method::hook::HookEventName;
use serde::Deserialize;
use serde::Serialize;

/// The ids an installed plugin's validated package declares, each list in
/// manifest order. **Experimental** (`plugin/list.detail`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PluginContributes {
    /// The skill ids.
    pub skills: Vec<String>,
    /// The command ids.
    pub commands: Vec<String>,
    /// The hooks, each with its event.
    pub hooks: Vec<PluginContributedHook>,
    /// The MCP server ids.
    pub mcp_servers: Vec<String>,
    /// The reminder ids.
    pub reminders: Vec<String>,
}

/// One hook a plugin declares. **Experimental** (`plugin/list.detail`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PluginContributedHook {
    /// The hook id.
    pub id: String,
    /// Its event, in the `hook/list` vocabulary.
    pub event: HookEventName,
}
