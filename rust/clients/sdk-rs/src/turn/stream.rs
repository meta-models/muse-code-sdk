//! A turn's item and delta streams.

use std::collections::VecDeque;
use std::sync::Arc;

use tokio::sync::mpsc;

use super::outcome::{TurnStreamError, TurnWaitError};

#[derive(Debug, Clone)]
pub(super) enum StreamEvent<T> {
    Value(T),
    End,
    Failed(TurnWaitError),
}

/// A lossless stream of turn items or deltas for one active reader.
pub struct TurnStream<T: Clone> {
    pub(super) replay: VecDeque<T>,
    pub(super) receiver: Option<mpsc::UnboundedReceiver<StreamEvent<T>>>,
    pub(super) terminal: Option<Result<(), TurnStreamError>>,
    pub(super) _keepalive: Option<Arc<dyn Send + Sync>>,
}

impl<T: Clone> TurnStream<T> {
    /// The next element, or `None` once the turn has ended and every element
    /// was delivered. Errors if the turn's event source closed or failed, the
    /// client was closed, or the session closed
    /// ([`TurnWaitError::SessionClosed`]; resume the session to continue),
    /// first.
    pub async fn recv(&mut self) -> Result<Option<T>, TurnStreamError> {
        if let Some(value) = self.replay.pop_front() {
            return Ok(Some(value));
        }
        if let Some(terminal) = &self.terminal {
            return terminal.clone().map(|()| None);
        }

        let Some(receiver) = &mut self.receiver else {
            return Ok(None);
        };
        match receiver.recv().await {
            Some(StreamEvent::Value(value)) => Ok(Some(value)),
            Some(StreamEvent::End) => self.record_terminal(Ok(())),
            Some(StreamEvent::Failed(error)) => self.record_terminal(Err(error.into())),
            None => self.record_terminal(Err(TurnWaitError::SourceClosed.into())),
        }
    }

    fn record_terminal(
        &mut self,
        terminal: Result<(), TurnStreamError>,
    ) -> Result<Option<T>, TurnStreamError> {
        self.receiver = None;
        self.terminal = Some(terminal.clone());
        terminal.map(|()| None)
    }
}
