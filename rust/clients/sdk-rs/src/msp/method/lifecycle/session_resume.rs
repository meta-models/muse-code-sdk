// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::session_mcp::SessionConfig;
use super::session_resume_members::AbnormalEnd;
use super::session_resume_members::AutoRecovery;
use super::session_resume_members::BlockedPrompt;
use super::session_resume_members::CrashCancelledCall;
use super::session_resume_members::CronQuarantine;
use super::session_resume_members::LastTurn;
use super::session_resume_members::MissingPredecessor;
use super::session_resume_members::ModelIdRefusal;
use super::session_resume_members::PendingRequestPointer;
use crate::msp::method::session::Session;
pub use attachments::RestartReceipt;
pub use history::HistoryMode;
pub use history::HistoryNoneReason;
pub use history::HistoryPreference;
pub use history::SessionHistory;
use serde::Deserialize;
use serde::Serialize;

pub(crate) mod attachments;
pub(crate) mod history;

/// `session/resume` params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionResumeParams {
    /// The idempotency handle (UUIDv7). A resume that loads a session writes a
    /// durable `SessionResumed` record.
    pub command_id: String,
    /// Cold-resume replacement choice; omission preserves the retained choice.
    /// A warm attach rejects a different or unestablished choice as invalidParams.
    /// Explicit null is invalid.
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub recovery_mode: Option<super::RecoveryMode>,
    /// The session to load.
    pub session_id: String,
    /// Relocate the resumed session to this folder. Same rules as
    /// `session/start.workspaceRoot`: absolute, existing, and when
    /// `workspaceRoots` is also present it names the same folder as
    /// `workspaceRoots[0]` (canonical forms). The session's durable identity
    /// does not change; Project Trust is evaluated for the relocated folder.
    /// Without `workspaceRoots`, on the per-run host a TUI run starts (the host
    /// that takes `session/resume.limits`), it moves no session that records a
    /// set, and moves one that records none for that load only, though a
    /// worktree the resume's `worktree` ask sets up there stays recorded.
    /// Omitted: the recorded root, as today. **Experimental**
    /// (`session/resume.workspaceRoot`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workspace_root: Option<String>,
    /// The resumed session's runtime workspace-root set, with
    /// `session/start.workspaceRoots`'s rules (the first root is the working
    /// directory; explicit `null` is invalid params). Present, it relocates the
    /// session and later resumes keep it; omitted, the latest recorded set.
    /// **Experimental** (`session/resume.workspaceRoots`).
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub workspace_roots: Option<Vec<String>>,
    /// The folder the client was launched in, as on `session/start`: when this
    /// load runs the session in a worktree, the host hides it from the
    /// session's sandbox unless the session's folder is that folder or lies
    /// inside it, in place of the recorded root. With `workspaceRoot` and no
    /// `worktree` ask it must name the same folder. Explicit `null` is invalid
    /// params. **Experimental, served only by a TUI run's own host, to that
    /// run's own TUI** (`session/resume.cwd`).
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub cwd: Option<String>,
    /// A view cursor previously observed by this client — or an observed
    /// `summarizedThrough` compaction anchor. When it names an event the server
    /// still holds, the server returns only the suffix and `history.mode` is
    /// `none`. A cursor the server minted that names no event yet, such as the
    /// empty start cursor of a session that had no events, is treated as no
    /// cursor: the server serves what a resume without a cursor would. A cursor
    /// older than the earliest event the server still holds gets a snapshot, or
    /// `-32040` `viewTruncated` when none fits. A cursor this session's view
    /// never minted is refused with `-32011` `notFound`, reason
    /// `missingAnchor`, and a compaction anchor naming a boundary the server
    /// has pruned is refused with `-32042` `boundaryPruned`. Omitted and
    /// explicit `null` both mean "no cursor".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    /// Return only session metadata and live resume state; page history
    /// separately with `view/page`. Default `false`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exclude_items: Option<bool>,
    /// History mode preference, default `auto`. A PREFERENCE, not a budget
    /// override: when the requested mode does not fit the history budget the
    /// server downgrades it and `history.mode` reports what was actually
    /// served. Ignored when `cursor` or `excludeItems` makes it moot.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history: Option<HistoryPreference>,
    /// The launch permission-profile pick: a profile id the host catalog
    /// already admits. Select, never create. Omitted restores retained
    /// authority only, with no override. The host restores first, then applies
    /// the pick in the same pre-marker step; over a declared lost record the
    /// restore is the never-wider reset, committed before the pick, and where
    /// the reset cannot commit the pick is committed alone as that reset. A
    /// pick that fails admission refuses the resume `commandRejected` (-32030;
    /// `permission_profile_unknown` / `permission_profile_unavailable`) before
    /// any durable byte. Explicit `null` is invalid params (the same closed
    /// null-tolerant set as at start).
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub permission_profile: Option<String>,
    /// The explicit MSP model override: a model string the caller supplies at
    /// resume time. When present it wins over the retained binding's recorded
    /// origin — over a stamped label and over a stamped pin — and it recovers
    /// an otherwise-unresolved label binding by sending the override as the
    /// wire model instead of the unresolved refusal. Omitted preserves arm (2):
    /// the retained binding resolves by recorded origin exactly as without this
    /// member. Explicit `null` is invalid params (the same closed null-tolerant
    /// set as at start). The override changes the model within the retained
    /// provider; it never names a provider. A resume that loads the session
    /// records it as a resume `--model` records: nothing when it already is the
    /// session's model, else one durable selection with the provider's profile
    /// for that model. A resume that attaches to a loaded session switches the
    /// model live. A model the host refuses, a blank one included, leaves the
    /// session on its recorded model, which `session.modelId` reports; a
    /// connection that opted into `experimentalApi` also gets the reason in
    /// `modelIdRefusal`.
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub model_id: Option<String>,
    /// The same open construction-time extension object as `session/start`.
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub config: Option<SessionConfig>,
    /// the governing rules optional actor-bound explicit continuation object:
    /// the explicit user Resume action supplies it for a loaded paused source;
    /// absent or null keeps current resume behavior and does not release this
    /// feature's loaded-source hold. Nullable. Standalone DTO (T-50280-074):
    /// the real effect is T-50280-084's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continue_paused_source: Option<ContinuePausedSource>,
    /// Client-supplied shell prefix allow-rules override: omitted reinstalls
    /// the session's rules from the audit fact, present replaces with that set
    /// (an explicit empty array clears). Explicit `null` is invalid params; a
    /// refused override refuses the resume. **Experimental**
    /// (`session/resume.approvalRules`).
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub approval_rules: Option<Vec<super::super::approval::ClientApprovalRule>>,
    /// What a cold load does with a retained input image whose file is missing
    /// or corrupt. Omitted means `fail`; explicit `null` is invalid params.
    /// Only the resume that loads the session reads it; an attach ignores it.
    /// **Experimental** (`session/resume.missingInputAssets`).
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub missing_input_assets: Option<super::MissingInputAssets>,
    /// The trust ask for the session this resume loads:
    /// `session/start.limits`'s shape, of which a resume names only
    /// `workspaceTrusted`. Naming another axis is invalid params: a resumed
    /// session keeps its stored sandbox, write and shell limits. The ask takes
    /// the place of the session's stored trust choice, made or not, for that
    /// load only: the host saves no trust choice, so a later load reads the
    /// stored one again; the host's ceiling bounds it as it bounds a stored one
    /// (`tightenedAxes` names a clamp). Only the resume that loads the session
    /// reads it; an attach ignores it. On the per-run host a TUI run starts, a
    /// load that keeps a session in its recorded set applies a `true` ask only
    /// when the folder the request names is the folder where the load prepares
    /// the session's workspace tools, project-local configuration and project
    /// MCP servers, or the worktree the resume's `worktree` ask sets up in
    /// place of the recorded set's first folder, compared with symlinks
    /// resolved; otherwise it composes the session untrusted and names
    /// `workspaceTrusted` in `tightenedAxes`, since the ask is the trust of the
    /// folder the request names. The shared daemon takes the ask too: an actual
    /// move saves it with the new set, a resume that names no folder holds it
    /// for that load only and stamps nothing, and a named folder that moves
    /// nothing decides nothing with it. Its ceiling and floor bound the ask as
    /// they bound a saved choice. **Experimental, served only by the per-run
    /// host a TUI run starts and the shared daemon** (`session/resume.limits`;
    /// unopted callers are refused `-32602`, as are opted callers on every
    /// other host, where a session resumes with its saved trust choice, a fork
    /// or side-chat child included). Explicit `null` is invalid params.
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub limits: Option<crate::msp::method::limits::SessionLimitsChoice>,
    /// This resume's auto-recover choice (amendment 26387/68619, owner decision
    /// G-37): omitted or `true` follows the host's `resume_auto_recover` gate,
    /// which stays the master switch; `false` holds a crash resume under the
    /// governing rules and reports `autoRecovery` `refused` with reason
    /// `optedOut`. Decided for this resume only: it is not saved. Only the
    /// resume that loads the session reads it; an attach ignores it. Explicit
    /// `null` is invalid params. **Experimental**
    /// (`session/resume.autoRecover`).
    #[serde(
        default,
        deserialize_with = "super::deserialize_non_null_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub auto_recover: Option<bool>,
    /// The `session/start.worktree` ask on a resume: a resume that loads a
    /// session whose log records no worktree creates or attaches it as a start
    /// does and runs the session there. A session whose log records a worktree
    /// keeps reattaching it, and an attach ignores the member. **Experimental**
    /// (`session/resume.worktree`; unopted callers are refused `-32602`).
    /// Absent means no worktree ask.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree: Option<crate::msp::method::worktree::WorktreeStartRequest>,
}

/// the governing rules explicit continuation object on `session/resume`:
/// requests explicit continuation of the named loaded actor, subject to
/// ordinary drive authorization and actual successful acceptance.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContinuePausedSource {
    /// The loaded source actor to continue.
    pub source_instance_id: String,
}

/// `session/resume` result.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct SessionResumeResult {
    /// The loaded session.
    pub session: Session,
    /// The session view head; the connection is subscribed after it. A
    /// still-loaded session a prior `view/unsubscribe` detached is RE-ATTACHED
    /// by this resume: live delivery resumes from this head. Explicit-cursor
    /// re-attach with `(after, head]` engine replay stays `view/subscribe`.
    pub view_cursor: String,
    /// The served history.
    pub history: SessionHistory,
    /// The late-joiner pointer set; empty when nothing is pending.
    pub pending_requests: Vec<PendingRequestPointer>,
    /// How the last folded turn ended. **Additive-optional**; absence is a
    /// non-assertion.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_turn: Option<LastTurn>,
    /// The axes this resume tightened: when the stored choice exceeds the
    /// restarted host's narrower ceiling, the resume clamps to fit, carries the
    /// tightened `currentLimits` on the session, and names each tightened axis
    /// here. On the per-run host a TUI run starts, the resume also names
    /// `workspaceTrusted` here when a load that keeps a session in its recorded
    /// set does not apply the request's `true` trust ask because the folder the
    /// request names is neither the folder where the load prepares the
    /// session's project-local configuration nor the worktree the resume's
    /// `worktree` ask sets up. **Experimental, same-user socket only**
    /// (`session/resume.tightenedAxes`; stripped per-connection for unopted
    /// callers). Absent when nothing tightened — never an empty array.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tightened_axes: Option<Vec<String>>,
    /// The recallable blocked prompt's refill text. **Additive-optional**;
    /// absence means no blocked prompt to recall (an unblocked session, or a
    /// pre-feature host). Data only, never a rendered row: clients seed cold
    /// recall from it (C-p refills `text`) and MUST NOT display it as history.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocked_prompt: Option<BlockedPrompt>,
    /// The previous run's abnormal end this resume's own load adopted.
    /// **Experimental** (`session/resume.abnormalEnd`; stripped for unopted
    /// connections); absence asserts nothing (an attach to a loaded session, a
    /// clean prior end, or an older host). Clients may show a one-time notice
    /// from it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub abnormal_end: Option<AbnormalEnd>,
    /// One short record per child session the checkpoint boundary pruned.
    /// **Additive-optional**, like `queuedInputs` on the read:
    /// absent-when-empty, never stripped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pruned_subagents: Option<Vec<ResumedPrunedSubagent>>,
    /// The cron quarantine this resume's own load adopted. **Experimental**
    /// (`session/resume.cronQuarantine`; stripped for unopted connections);
    /// absence asserts nothing (an attach to a loaded session, a healthy or
    /// missing store, or an older host). Clients show the gate-off warning row
    /// once from it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cron_quarantine: Option<CronQuarantine>,
    /// The manual-compaction restart receipts this resume's own load scanned.
    /// **Experimental** (`session/resume.restartReceipts`); absence asserts
    /// nothing (an attach to a loaded session, no unserved restart arm, or an
    /// older host). Absent when the scan found none — never an empty array.
    /// Each entry mirrors the runtime `ManualCompactionReceipt`; clients apply
    /// them through the shared receipt path.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub restart_receipts: Option<Vec<RestartReceipt>>,
    /// The retained input images this resume's own `report` load replaced with
    /// a marker, one entry per distinct digest (a provisional owner ruling) at
    /// its first occurrence: runs in the log position of their accepted User
    /// Intent record (a run with none at its first run record), then images by
    /// position in the run. **Experimental**
    /// (`session/resume.unavailableInputAssets`; stripped for unopted
    /// connections); absent when nothing was replaced, never an empty array.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unavailable_input_assets: Option<Vec<super::UnavailableInputAsset>>,
    /// The declared predecessor whose retained log this resume's own load found
    /// missing. **Experimental** (`session/resume.missingPredecessor`; stripped
    /// for unopted connections); absence asserts nothing (an attach to a loaded
    /// session, a root session, a present predecessor, or an older host).
    /// Clients show the gate-off missing-predecessor notice once from it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub missing_predecessor: Option<MissingPredecessor>,
    /// The `modelId` this resume carried and the host refused: the session
    /// opened on its recorded model, which `session` reports. **Experimental**
    /// (`session/resume.modelIdRefusal`; stripped for unopted connections);
    /// absent when the resume carried no `modelId` or the host recorded or kept
    /// it. Clients show the model kept and the reason once from it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model_id_refusal: Option<ModelIdRefusal>,
    /// The auto-recover outcome of this resume's own load (amendment
    /// 26387/68619, G-23). **Experimental** (`session/resume.autoRecovery`;
    /// stripped for unopted connections); absent unless the load ran with
    /// the `resume_auto_recover` gate on (whatever the session's
    /// `recoveryMode`, G-37), so a gate-off host's result is unchanged.
    /// A resume that attaches to a session this host has loaded already
    /// does no load, so its result carries no `autoRecovery` member at all.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_recovery: Option<AutoRecovery>,
    /// What the host did not apply. **Experimental**
    /// (`session/resume.warnings`). Absent when there is nothing to warn about,
    /// never an empty array.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warnings: Option<Vec<super::session_start::SessionLoadWarning>>,
    /// The built-in tool set this resume runs with, when the request
    /// spelled `config.allowedBuiltInTools` and the host serves the
    /// restriction (design kt-2n1z N3): the post-intersection set, `[]`
    /// when applied-to-empty. Absent = not requested or a pre-feature
    /// host; an absent echo on a spelled input means unapplied. Declared
    /// here (P5, kt-kqr8), never filled until the last enforcing piece
    /// (P8). **Experimental** (`session/resume.appliedBuiltInTools`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub applied_built_in_tools: Option<Vec<String>>,
    /// The session MCP servers this resume admitted, on the start echo's
    /// discipline. **Experimental**
    /// (`session/resume.admittedSessionMcpServers`). Present iff the
    /// request spelled `config.admitSessionMcpServers` and the admission
    /// gate is open; the value is the effective admitted set — names
    /// joined and not withheld, `[]` when applied-to-empty. Absent means
    /// not requested or a pre-feature host. Never filled before the last
    /// enforcing piece lands, so no host can read "applied" early.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub admitted_session_mcp_servers: Option<Vec<String>>,
    /// The calls a crash cut off that this resume's own load cancelled or
    /// settled, in the order the notice lists them. **Experimental**
    /// (`session/resume.crashCancelledCalls`; stripped for unopted
    /// connections). Present only when that load held the crash verdict, the
    /// host's `crash_resume_notice` gate is on, and something was cancelled —
    /// never an empty array. Absence asserts nothing (an attach to a loaded
    /// session, a clean prior end, nothing in flight, the gate off, or an older
    /// host). Clients show the cancelled-calls notice once from it, joined to
    /// `abnormalEnd`'s notice when both arrive and standing alone when they
    /// don't: a `crash` or `incomplete` end carries this member with no
    /// `abnormalEnd`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crash_cancelled_calls: Option<Vec<CrashCancelledCall>>,
}

/// One `session/resume` roster entry: the `session/read` entry plus the ended
/// Workflow run. The owner's format ack (card 0a755a9b) covers `session/resume`
/// only, so `session/read` entries never carry it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct ResumedPrunedSubagent {
    /// The members a `session/read` entry carries.
    #[serde(flatten)]
    pub entry: super::PrunedSubagent,
    /// The Workflow run the child belonged to, set only when that run ended
    /// before the checkpoint and the checkpoint's ended-children summary
    /// names the child: the child can no longer be followed up, by the user
    /// or its parent. Absent on every other row, ordinary children included.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ended_workflow_run_id: Option<String>,
}
