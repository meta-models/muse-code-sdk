// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::PluginContributes;
use serde::Deserialize;
use serde::Serialize;

/// What the host's `/plugins` manager shows for one installed plugin,
/// computed as the TUI computes it (the compiled product, the managed roster
/// and the settings' runtime-capability review). **Experimental**
/// (`plugin/list.detail`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PluginDetail {
    /// The manifest's display name; absent when it names none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    /// The manifest's description.
    pub description: String,
    /// Where the install trusts the plugin from.
    pub trust: PluginTrust,
    /// The manifest family the package was read as.
    pub manifest_family: PluginManifestFamily,
    /// No diagnostic of the plugin is an error.
    pub valid: bool,
    /// An enterprise-managed row.
    pub managed: bool,
    /// The default-install pass installed it on this host.
    pub default_installed: bool,
    /// Its runtime capabilities that await review in the host's settings.
    pub review_needed: u64,
    /// The plugin's diagnostics.
    pub diagnostics: Vec<PluginDiagnosticEntry>,
    /// What the plugin contributes; absent when the package did not validate.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contributes: Option<PluginContributes>,
    /// The folder it was installed from.
    pub source_path: String,
    /// The folder that holds the installed copy.
    pub cache_path: String,
    /// When it was installed, as the store recorded it (RFC 3339).
    pub installed_at: String,
    /// When it was last updated, the same; absent before the first update.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    /// The installed manifest's digest.
    pub manifest_sha256: String,
    /// The installed package's digest.
    pub package_sha256: String,
}

/// One plugin diagnostic. **Experimental** (`plugin/list.detail`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PluginDiagnosticEntry {
    /// The diagnostic code (open, server-produced).
    pub code: String,
    /// How bad it is.
    pub severity: PluginDiagnosticSeverity,
    /// The diagnostic's text.
    pub message: String,
    /// The file it names, when it names one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

/// Where an install trusts a plugin from. Open (server-produced).
/// **Experimental** (`plugin/list.detail`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum PluginTrust {
    /// The person's own install.
    UserLocal,
    /// A project install the workspace trusts.
    ProjectTrusted,
    /// A value from a newer host, kept verbatim so an older client still
    /// decodes the rest of the row; never construct it with a known word.
    Unknown(String),
}

impl PluginTrust {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::UserLocal => "userLocal",
            Self::ProjectTrusted => "projectTrusted",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for PluginTrust {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for PluginTrust {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "userLocal" => Self::UserLocal,
            "projectTrusted" => Self::ProjectTrusted,
            _ => Self::Unknown(value),
        })
    }
}

/// The manifest family a package was read as. Open (server-produced).
/// **Experimental** (`plugin/list.detail`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum PluginManifestFamily {
    /// The native manifest.
    Muse,
    /// A Codex-compatible manifest.
    Codex,
    /// A Claude-compatible manifest.
    Claude,
    /// The Agent Plugins portable envelope.
    Agent,
    /// A value from a newer host, kept verbatim so an older client still
    /// decodes the rest of the row; never construct it with a known word.
    Unknown(String),
}

impl PluginManifestFamily {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Muse => "muse",
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Agent => "agent",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for PluginManifestFamily {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for PluginManifestFamily {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "muse" => Self::Muse,
            "codex" => Self::Codex,
            "claude" => Self::Claude,
            "agent" => Self::Agent,
            _ => Self::Unknown(value),
        })
    }
}

/// A diagnostic's severity. Open (server-produced).
/// **Experimental** (`plugin/list.detail`).
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum PluginDiagnosticSeverity {
    /// The plugin cannot run.
    Error,
    /// The plugin runs with a caveat.
    Warning,
    /// A value from a newer host, kept verbatim so an older client still
    /// decodes the rest of the row; never construct it with a known word.
    Unknown(String),
}

impl PluginDiagnosticSeverity {
    /// The exact wire spelling, including a value from a newer host.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Error => "error",
            Self::Warning => "warning",
            Self::Unknown(value) => value,
        }
    }
}

impl Serialize for PluginDiagnosticSeverity {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for PluginDiagnosticSeverity {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = String::deserialize(deserializer)?;
        Ok(match value.as_str() {
            "error" => Self::Error,
            "warning" => Self::Warning,
            _ => Self::Unknown(value),
        })
    }
}
