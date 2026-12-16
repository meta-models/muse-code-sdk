// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use serde::Deserialize;
use serde::Serialize;

mod catch_all;

/// Who durably backgrounded a task. Open — runtime vocabulary.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum BackgroundInitiator {
    /// The user backgrounded the task.
    User,
    /// The foreground-wait timeout backgrounded it.
    Timeout,
    /// A value from a newer host, kept verbatim so an older client decodes the
    /// rest of the message. Never construct it with a known word.
    Unknown(String),
}

/// Why a `toolCall` item's foreground wait ended while its call kept running.
/// Open — runtime vocabulary; new causes are additive. A user's release stays
/// `background`/`backgroundInitiator`, which this never replaces.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum ReleaseCause {
    /// The runtime released the call on its own once its automatic-yield
    /// time passed, with no user action and no durable background.
    AutomaticYield,
    /// A value from a newer host, kept verbatim so the call still reads as
    /// released. Excluded from the generated schema; never construct it with a
    /// known word.
    Unknown(String),
}

impl ReleaseCause {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::AutomaticYield => "automaticYield",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for ReleaseCause {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for ReleaseCause {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "automaticYield" => Self::AutomaticYield,
            _ => Self::Unknown(value),
        })
    }
}

/// Presentation state of a `toolCall` item that went to the background. Open —
/// new states are additive. Asserts presentation only, never durable
/// backgrounding (that claim stays `Item::background`, set only behind a
/// durable `TaskBackgrounded`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum BackgroundState {
    /// The call went to the background; draw its Backgrounded row from
    /// `detail`. Set on the flip emission of any backgrounded `toolCall` —
    /// auto-yield or an explicit user/timeout background, with or without
    /// `background`/`backgroundInitiator` — and, for a shell call, on every
    /// later emission of its item, its terminal and history snapshots included.
    Backgrounded,
    /// A value from a newer host, kept verbatim so an older client decodes the
    /// rest of the message. Never construct it with a known word.
    Unknown(String),
}

/// The backgrounded-row payload of a `toolCall` item that went to the
/// background: the presentation state plus the result text the row body
/// renders. Experimental — stable clients ignore the member.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct BackgroundStatus {
    /// The item's background presentation state.
    pub state: BackgroundState,
    /// The result text the backgrounded row body renders. While a shell call is
    /// open, its flip and every later emission carry the result JSON text
    /// committed at the yield. Its final `item/completed` and settled history
    /// carry the committed run-stream result instead, which a `PostToolUse`
    /// hook may have rewritten to plain text, unless that result was cut to the
    /// budget or arrived after the call ended. The flip gate requires non-empty
    /// detail (the fold always sets it); a state-only member leaves the row
    /// alone.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}
