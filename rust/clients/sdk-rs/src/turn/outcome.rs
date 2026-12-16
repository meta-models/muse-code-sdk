//! How a turn wait settles: the server's outcome, or why the wait ended
//! without one.

use std::future::Future;
use std::pin::Pin;

use crate::errors::{MuseError, ProtocolError};
use crate::msp::{LastTurn, TurnCompletedParams, TurnErrorKind, TurnTerminal, TurnUnqueuedParams};

/// The result that settles a turn wait.
#[allow(clippy::large_enum_variant)] // Settled once per turn; a `Box` would sit in every caller's pattern.
#[derive(Debug, Clone, PartialEq)]
#[non_exhaustive]
pub enum TurnOutcome {
    /// The turn reached its terminal (`turn/completed`).
    Completed {
        /// The `turn/completed` params.
        params: TurnCompletedParams,
        /// Whether this client saw the turn's `turn/started` notification
        /// before it completed.
        observed_start: bool,
    },
    /// The queued turn was removed before it started (`turn/unqueued`).
    Unqueued(TurnUnqueuedParams),
    /// The turn had already ended when the session resumed: the resume
    /// restates it as `lastTurn`, and no terminal for it had been applied when
    /// a same-command [`Session::send_user_turn`] retry claimed it. A terminal
    /// received before the retry's answer is applied first, unless a pending
    /// view-gap fill holds it back, and settles the retry as
    /// [`TurnOutcome::Completed`] instead; both carry the same terminal.
    ///
    /// [`Session::send_user_turn`]: crate::session::Session::send_user_turn
    Ended(LastTurn),
}

/// Returns whether the host reported a pre-start launch failure, whether the
/// turn settled on its own terminal or on the resume's `lastTurn`.
pub fn is_launch_failure(outcome: &TurnOutcome) -> bool {
    let (terminal, error) = match outcome {
        TurnOutcome::Completed { params, .. } => (&params.terminal, &params.error),
        TurnOutcome::Ended(last_turn) => (&last_turn.terminal, &last_turn.error),
        TurnOutcome::Unqueued(_) => return false,
    };
    *terminal == TurnTerminal::Failed
        && error.as_ref().map(|error| &error.kind) == Some(&TurnErrorKind::LaunchError)
}

/// Why a turn wait ended without a server-authored outcome.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum TurnWaitError {
    /// The turn's event source closed before the turn ended.
    #[error("turn event source closed before a terminal outcome")]
    SourceClosed,
    /// The client was closed before the turn ended.
    #[error("client closed before a terminal outcome")]
    ClientClosed,
    /// The turn's event source failed before the turn ended.
    #[error("turn event source failed before a terminal outcome: {message}")]
    EventSourceFailed {
        /// What failed.
        message: String,
    },
    /// The turn's session closed while the turn was open, or before the turn
    /// was claimed: no terminal follows for it.
    #[error(
        "session {session_id} closed ({}) before the turn ended; resume the session to continue",
        reason.as_str()
    )]
    SessionClosed {
        /// The closed session's id.
        session_id: String,
        /// The `session/closed` reason.
        reason: crate::msp::SessionClosedReason,
    },
}

/// Why a turn stream could not deliver its next element.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum TurnStreamError {
    /// The turn wait ended without a server-authored outcome.
    #[error(transparent)]
    Turn(#[from] TurnWaitError),
}

/// The future returned by [`Turn::completed`].
pub type TurnOutcomeFuture =
    Pin<Box<dyn Future<Output = Result<TurnOutcome, MuseError>> + Send + 'static>>;

#[derive(Debug, Clone)]
pub(super) enum TurnCompletion {
    Outcome(Box<TurnOutcome>),
    WaitFailed(TurnWaitError),
}

impl TurnCompletion {
    pub(super) fn into_result(self) -> Result<TurnOutcome, MuseError> {
        match self {
            Self::Outcome(outcome) => Ok(*outcome),
            Self::WaitFailed(TurnWaitError::SourceClosed) => Err(MuseError::TransportEnded),
            Self::WaitFailed(TurnWaitError::ClientClosed) => Err(MuseError::ClientClosed),
            Self::WaitFailed(TurnWaitError::EventSourceFailed { message }) => {
                Err(ProtocolError::new(message, None).into())
            }
            Self::WaitFailed(TurnWaitError::SessionClosed { session_id, reason }) => {
                Err(MuseError::SessionClosed { session_id, reason })
            }
        }
    }
}
