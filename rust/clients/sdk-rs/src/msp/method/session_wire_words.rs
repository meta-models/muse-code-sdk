// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::session::AttentionFlag;
use super::session::DiscoveryStatus;
use super::session::NeedsInputReason;
use super::session::ProbeDegradedReason;
use super::session::RunningElsewhereOrigin;
use super::session::SessionKind;
use super::session_events::SessionClosedReason;
use super::session_events::SessionStatus;
use serde::Deserialize;
use serde::Deserializer;
use serde::Serialize;
use serde::Serializer;

impl SessionKind {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Root => "root",
            Self::Subagent => "subagent",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for SessionKind {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for SessionKind {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "root" => Self::Root,
            "subagent" => Self::Subagent,
            _ => Self::Unknown(value),
        })
    }
}

impl SessionStatus {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::NotLoaded => "notLoaded",
            Self::Idle => "idle",
            Self::Running => "running",
            Self::NeedsInput => "needsInput",
            Self::Unknown(value) => value,
        }
    }
}

impl AttentionFlag {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::ApprovalPending => "approvalPending",
            Self::InputPending => "inputPending",
            Self::AdmissionPending => "admissionPending",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for AttentionFlag {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for AttentionFlag {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "approvalPending" => Self::ApprovalPending,
            "inputPending" => Self::InputPending,
            "admissionPending" => Self::AdmissionPending,
            _ => Self::Unknown(value),
        })
    }
}

impl NeedsInputReason {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::ApprovalPending => "approvalPending",
            Self::InputPending => "inputPending",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for NeedsInputReason {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for NeedsInputReason {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "approvalPending" => Self::ApprovalPending,
            "inputPending" => Self::InputPending,
            _ => Self::Unknown(value),
        })
    }
}

impl Serialize for SessionStatus {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for SessionStatus {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "notLoaded" => Self::NotLoaded,
            "idle" => Self::Idle,
            "running" => Self::Running,
            "needsInput" => Self::NeedsInput,
            _ => Self::Unknown(value),
        })
    }
}

impl SessionClosedReason {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Idle => "idle",
            Self::HostShutdown => "hostShutdown",
            Self::Leave => "leave",
            Self::Vacated => "vacated",
            Self::JournalError => "journalError",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for SessionClosedReason {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for SessionClosedReason {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "idle" => Self::Idle,
            "hostShutdown" => Self::HostShutdown,
            "leave" => Self::Leave,
            "vacated" => Self::Vacated,
            "journalError" => Self::JournalError,
            _ => Self::Unknown(value),
        })
    }
}

impl RunningElsewhereOrigin {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Tui => "tui",
            Self::Exec => "exec",
            Self::Serve => "serve",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for RunningElsewhereOrigin {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for RunningElsewhereOrigin {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "tui" => Self::Tui,
            "exec" => Self::Exec,
            "serve" => Self::Serve,
            _ => Self::Unknown(value),
        })
    }
}

impl ProbeDegradedReason {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::SkippedUntrusted => "skippedUntrusted",
            Self::SkippedSandboxUnavailable => "skippedSandboxUnavailable",
            Self::ProbeFailed => "probeFailed",
            Self::Unknown(value) => value,
        }
    }

    /// Parse one wire word without a serde round-trip: the picker renders every
    /// row through this instead of `serde_json::from_value`, so an unknown word
    /// costs a match, not a parse. Total — an unknown word becomes `Unknown`,
    /// like the `Deserialize` impl below, which delegates here.
    #[must_use]
    pub fn from_wire(word: &str) -> Self {
        match word {
            "skippedUntrusted" => Self::SkippedUntrusted,
            "skippedSandboxUnavailable" => Self::SkippedSandboxUnavailable,
            "probeFailed" => Self::ProbeFailed,
            _ => Self::Unknown(word.to_owned()),
        }
    }
}

impl Serialize for ProbeDegradedReason {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for ProbeDegradedReason {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(Self::from_wire(&value))
    }
}

impl DiscoveryStatus {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Corrupt => "corrupt",
            Self::RequiresNewerVersion => "requiresNewerVersion",
            Self::HoldsNodeRosterRecord => "holdsNodeRosterRecord",
            Self::Unreadable => "unreadable",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for DiscoveryStatus {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for DiscoveryStatus {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "corrupt" => Self::Corrupt,
            "requiresNewerVersion" => Self::RequiresNewerVersion,
            "holdsNodeRosterRecord" => Self::HoldsNodeRosterRecord,
            "unreadable" => Self::Unreadable,
            _ => Self::Unknown(value),
        })
    }
}
