// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use crate::msp::view::state::TokenUsage;
use serde::Deserialize;
use serde::Serialize;

mod catch_all;

/// Subagent control status. Open; the generic item `status` is the terminal
/// authority.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum SubagentControlStatus {
    /// Spawn accepted.
    Accepted,
    /// Child starting.
    Starting,
    /// Child running.
    Running,
    /// Result envelope ready.
    ResultReady,
    /// Child closing.
    Closing,
    /// Child closed.
    Closed,
    /// Recovery pending after a restart.
    RecoveryPending,
    /// Parked for manual reconciliation.
    ManualReconciliation,
    /// A value from a newer host, kept verbatim so an older client decodes the
    /// rest of the message. Never construct it with a known word.
    Unknown(String),
}

/// A subagent child's workspace placement: `shared` when the spawn requested no
/// worktree isolation, `isolated` when it did. Open; unknown values read as
/// unknown. Experimental.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum WorkspacePlacement {
    /// The child shares its parent's workspace.
    Shared,
    /// The child runs in its own worktree.
    Isolated,
    /// A value from a newer host, kept verbatim so an older client decodes the
    /// rest of the message. Excluded from the generated schema while the enum
    /// stays declared open; never construct it with a known word.
    Unknown(String),
}

/// A subagent's result envelope.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SubagentResult {
    /// Result summary, bounded on the wire at the 64 KiB retained-text budget;
    /// a cut sets the item's `truncated`. The durable record stays verbatim.
    pub summary: String,
    /// Result text, when present, bounded on the wire at the same 64 KiB
    /// budget; a cut sets the item's `truncated`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Error kind, verbatim durable vocabulary, when the child failed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_kind: Option<String>,
    /// Evidence references, verbatim.
    pub evidence_refs: Vec<String>,
    /// Artifact references, verbatim.
    pub artifact_refs: Vec<String>,
    /// Structured result data, verbatim, when present.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub structured_data: Option<serde_json::Map<String, serde_json::Value>>,
    /// `true` once the parent consumed the result. Absent otherwise; never
    /// cleared once set. Clients mint the `Finished` marker off this flag
    /// instead of re-deriving the join; a client that knows `subagentResult`
    /// draws one `Finished` member per consumed result instead, and keeps
    /// drawing from this flag for a child with no such item, as on a host
    /// before the kind.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drained: Option<bool>,
    /// `true` once a newer attempt of the child started after this result: the
    /// result stays, and a client takes the child's status from
    /// `controlStatus`. Absent, it asserts nothing (a host before this member,
    /// or a fold state saved before it, never sets it); a newer result replaces
    /// the whole result, so it carries no mark.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub superseded: Option<bool>,
}

/// One workflow child's folded state, keyed by `(childId, attempt)`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct WorkflowChild {
    /// The child's id within the run.
    pub child_id: String,
    /// The attempt number.
    pub attempt: u32,
    /// camelCased `WorkflowChildLifecycleStatus`, verbatim (durable runtime
    /// vocabulary).
    pub status: String,
    /// The child's phase, when recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<String>,
    /// The child's display label, when recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// The child's observed usage, when recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<TokenUsage>,
    /// The child's observed duration, when recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    /// The child's terminal, turn vocabulary.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal: Option<crate::msp::view::event::TurnTerminal>,
    /// The child's recorded result reference, verbatim, when present — an
    /// opaque string, matching the durable owner.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result_ref: Option<String>,
    /// The attempt's machine failure class, verbatim when recorded. The
    /// attempt's outcome (`terminal`, else `status`) stays authoritative,
    /// except that `"completed"` with `failureKind` present means it failed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_kind: Option<String>,
    /// The attempt's failure reason text, verbatim when recorded except cut
    /// to at most 2,048 UTF-8 bytes ending in U+2026 when longer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_reason: Option<String>,
    /// The model this attempt ran with, copied verbatim from the attempt's
    /// `Started` lifecycle fact and kept by its later facts; absent before
    /// `Started` or when none was recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_id: Option<String>,
    /// The attempt's counted-once token total: its recorded prompt total (the
    /// input tokens when none was recorded) plus its output tokens, from the
    /// same usage as `usage`; absent until that usage is recorded.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_tokens: Option<u64>,
    /// `true` when the host can prove this attempt was lost with a dead host:
    /// the run had already settled, this attempt is still the latest admitted
    /// one, nothing queued or running stands behind it, and it has no result or
    /// lifecycle terminal. Served only on `session/resume` and `session/read`
    /// history, because it is a fact about the log's head rather than one of
    /// the attempt's own facts. Absent asserts nothing. Experimental.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lost_with_host: Option<bool>,
}

/// A V1 workflow run's script phases and logs, newest 512 in record order,
/// re-sent whole on every emission. Experimental.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct WorkflowScriptFacts {
    /// The run's script facts in record order; never empty when served.
    pub entries: Vec<WorkflowScriptFactEntry>,
    /// The number of older entries the 512-entry window dropped; absent at 0,
    /// so a served 0 fails to decode.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub omitted: Option<std::num::NonZeroU32>,
}

/// One `phase(title)` or `log(message)` call of a V1 workflow script.
/// Experimental.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct WorkflowScriptFactEntry {
    /// Which script call made the entry; a client ignores an unknown kind.
    pub kind: WorkflowScriptFactKind,
    /// The `phase()` title (at most 128 scalar values) or `log()` message
    /// (at most 512).
    pub text: String,
    /// The number of distinct `childId`s the run's `children` listed when
    /// the host folded the fact; places the fact when `anchorChildId` does not.
    pub children_seen: u32,
    /// The first live `childId` at or after position `childrenSeen` among the
    /// run's distinct child ids in first-seen order (a child that a restart
    /// superseded is skipped), so the fact keeps its child after the settle
    /// re-sorts `children`; absent while no child sits there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anchor_child_id: Option<String>,
}

/// The script call behind a `scriptFacts` entry. Open; a client ignores an
/// entry whose kind it does not know. Experimental.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum WorkflowScriptFactKind {
    /// A `phase(title)` call: the title of the agents started next.
    Phase,
    /// A `log(message)` call: a narration line.
    Log,
    /// A value from a newer host, kept verbatim so an older client decodes the
    /// rest of the message. Excluded from the generated schema while the enum
    /// stays declared open; never construct it with a known word.
    Unknown(String),
}

/// `workflow`: the run's launch token budget.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct WorkflowTokenBudget {
    /// The effective launch budget in tokens, verbatim from the launch fact.
    pub total: u64,
}
