// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use crate::msp::view::item_content::WorkspacePlacement;
use serde::Deserialize;
use serde::Serialize;

/// `subagent` members, flattened beside the other optional members.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SubagentMembers {
    /// `subagent`: the spawn's workspace placement — `shared` when the spawn
    /// requested no worktree isolation, `isolated` when it did, the same read
    /// gate-off uses. Served from the item's first emission; absent when the
    /// host cannot read the spawn record. Clients treat an absent member and an
    /// unknown value as unknown.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_placement: Option<WorkspacePlacement>,
    /// `subagent`: whether the child's latest recorded owner state is
    /// `stopped`. `true` after an owner stop and `false` once a later owner
    /// state replaces that stop; absent for a child the fold never saw stopped,
    /// so absence asserts nothing. Experimental.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner_stopped: Option<bool>,
    /// `subagent`: the spawn's committed display description, exactly as the
    /// durable spawn record holds it, so two children with one role keep the
    /// human identity gate-off reads from that record. Absent when the spawn
    /// recorded none and on a resumed task's item; absence asserts nothing.
    /// Experimental.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spawn_description: Option<String>,
}
