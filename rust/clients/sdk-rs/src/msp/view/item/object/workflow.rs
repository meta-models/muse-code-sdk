// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use crate::msp::view::item_content::OutputRef;
use crate::msp::view::item_content::WorkflowChild;
use crate::msp::view::item_content::WorkflowScriptFacts;
use crate::msp::view::item_content::WorkflowTokenBudget;
use serde::Deserialize;
use serde::Serialize;

/// `workflow` members, flattened into [`Item`](super::Item).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct WorkflowMembers {
    /// `workflow`: launched entry identity.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entry_id: Option<String>,
    /// `workflow`: launched script identity.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_id: Option<String>,
    /// `workflow`: camelCased `WorkflowLaunchTriggerSource`, verbatim
    /// (durable runtime vocabulary, e.g. `"modelProposal"`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trigger_source: Option<String>,
    /// `workflow`: set on resumed launches.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resume_from_run_id: Option<String>,
    /// `workflow`: `true` only while a durable pause fact is in force for the
    /// run's generation; absent otherwise, never `false`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paused: Option<bool>,
    /// `workflow`: folded per-child state, keyed by `(childId, attempt)`,
    /// re-emitted whole on every change — the item `revision` is the ordering
    /// guard.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<WorkflowChild>>,
    /// `workflow`: the reconciled terminal message, set on completion.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// `workflow`: the run's launch token budget, set from the launch fact;
    /// absent when the launch carried none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token_budget: Option<WorkflowTokenBudget>,
    /// `workflow`: the run-level declared-phase label — the last `Phase`
    /// detail-row label of the reconciled projection; terminal-only, absent
    /// while live.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub declared_phase: Option<String>,
    /// `workflow`: the human terminal summary projected from the reconciled
    /// Launch envelope, bounded at the 64 KiB surface budget; terminal-only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_summary: Option<String>,
    /// `workflow`: display-only stop affordance — `true` while the run is open,
    /// `false` once settled; stopping rides `workflow/cancel`. Authorizes
    /// nothing.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stop_available: Option<bool>,
    /// `workflow`: one `outputRef`-shaped link per recorded child spawn with an
    /// objective (`kind: "workflow_child_prompt"`), fetched via
    /// `item/readOutput`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub child_prompt_refs: Option<Vec<OutputRef>>,
    /// `workflow`: the text of the run's latest script phase fact in
    /// session-stream order, at most 128 characters; served only while the item
    /// is open, absent on `item/completed` and before any phase fact.
    /// `declaredPhase` stays terminal-only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_phase: Option<String>,
    /// `workflow`: a V1 run's script phases and logs, whole, re-sent on every
    /// emission. Absent means no script fact has folded yet, or the run is not
    /// a V1 script run.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_facts: Option<WorkflowScriptFacts>,
    /// `workflow`: the run's Workflow API version, a JSON integer copied from
    /// the launch record's `host_api_version`. Served on every emission once
    /// the host has the launch record, `item/completed` included; absent when
    /// the host does not know it (a continuation saved before the member
    /// existed restores the item without it).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host_api_version: Option<u32>,
    /// `workflow`: who asked for the explicit work stop that cancelled the
    /// run, `"model"` or `"user"`, from the run's committed work-stop marker.
    /// Only on a `cancelled` `item/completed`; absent for any other ending,
    /// and when the host folded no marker for the run (a continuation
    /// restored after the launch starts without one).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stopped_by: Option<String>,
    /// `workflow`: the ids of the children a recovery reused from the resume
    /// journal, sorted and unique. A child is listed when the newest replay
    /// decision for at least one of its recorded runtime tool calls reused a
    /// journal result, the test the direct monitor already runs. The host
    /// serves the list only when it isn't empty; absent means the host folded
    /// no reusing decision for this run, or its fold state predates the member.
    /// The stable `children` list doesn't move, so a client that didn't opt in
    /// sees nothing new and an older client ignores it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_resume_journal_child_ids: Option<Vec<String>>,
    /// `workflow`: the recorded script path, copied verbatim from the launch
    /// record's `script_path`. Served on every emission once the host has the
    /// launch record, `item/completed` included; absent when the launch
    /// recorded none, and when the host does not know it (a continuation saved
    /// before the member existed restores the item without it). The path names
    /// a file on the host's filesystem and authorizes nothing.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_path: Option<String>,
}
