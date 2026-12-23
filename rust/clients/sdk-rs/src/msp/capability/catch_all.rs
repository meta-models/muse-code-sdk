// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::CapabilityName;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

impl CapabilityName {
    /// The exact wire spelling, including an unknown word kept verbatim.
    pub fn as_str(&self) -> &str {
        match self {
            Self::UserShell => "userShell",
            Self::SessionMcp => "sessionMcp",
            Self::SessionListStream => "sessionListStream",
            Self::Feedback => "feedback",
            Self::ComputerUseSetup => "computerUseSetup",
            Self::ComputerUseHostSetup => "computerUseHostSetup",
            Self::SessionRename => "sessionRename",
            Self::PeerMessaging => "peerMessaging",
            Self::RawLog => "rawLog",
            Self::RawLogPhysical => "rawLogPhysical",
            Self::Journal => "journal",
            Self::DaemonVacate => "daemonVacate",
            Self::LaunchContext => "launchContext",
            Self::RunningHooks => "runningHooks",
            Self::PluginReplyCalls => "pluginReplyCalls",
            Self::ComputerUseLiveView => "computerUseLiveView",
            Self::SkillProvider => "skillProvider",
            Self::SessionMcpCallPolicy => "sessionMcpCallPolicy",
            Self::FeedbackSolicitation => "feedbackSolicitation",
            Self::BundledSkills => "bundledSkills",
            Self::HookDiagnostics => "hookDiagnostics",
            Self::Unknown(word) => word,
        }
    }
}

impl Serialize for CapabilityName {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for CapabilityName {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let word = String::deserialize(deserializer)?;
        Ok(match word.as_str() {
            "userShell" => Self::UserShell,
            "sessionMcp" => Self::SessionMcp,
            "sessionListStream" => Self::SessionListStream,
            "feedback" => Self::Feedback,
            "computerUseSetup" => Self::ComputerUseSetup,
            "computerUseHostSetup" => Self::ComputerUseHostSetup,
            "sessionRename" => Self::SessionRename,
            "peerMessaging" => Self::PeerMessaging,
            "rawLog" => Self::RawLog,
            "rawLogPhysical" => Self::RawLogPhysical,
            "journal" => Self::Journal,
            "daemonVacate" => Self::DaemonVacate,
            "launchContext" => Self::LaunchContext,
            "runningHooks" => Self::RunningHooks,
            "pluginReplyCalls" => Self::PluginReplyCalls,
            "computerUseLiveView" => Self::ComputerUseLiveView,
            "skillProvider" => Self::SkillProvider,
            "sessionMcpCallPolicy" => Self::SessionMcpCallPolicy,
            "feedbackSolicitation" => Self::FeedbackSolicitation,
            "bundledSkills" => Self::BundledSkills,
            "hookDiagnostics" => Self::HookDiagnostics,
            _ => Self::Unknown(word),
        })
    }
}
