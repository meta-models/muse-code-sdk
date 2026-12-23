// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::PluginContributes;
use super::PluginSource;
use crate::msp::method::turn::CommandStatus;
use serde::Deserialize;
use serde::Serialize;

/// `plugin/install` params. Per-session params plus a client-generated
/// `commandId` (UUIDv7) with the uniform idempotency contract.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInstallParams {
    /// The target session; its workspace resolves project scope.
    pub session_id: String,
    /// The client-generated idempotency key (UUIDv7).
    pub command_id: String,
    /// Exactly one install target arm.
    pub target: PluginInstallTarget,
}

/// The one structured install target: a flat object with optional arms, exactly
/// one present — the `TurnInputPart` convention, since the v1 schema model
/// names no object-variant union. Two or more arms, or none, is `-32602
/// invalidParams`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInstallTarget {
    /// The marketplace arm: install a named plugin from a store.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marketplace: Option<PluginInstallMarketplaceTarget>,
    /// The local-path arm: install from a host folder.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_path: Option<PluginInstallLocalPathTarget>,
    /// The package arm: download a plugin package and install it at user scope.
    /// **Experimental** (`PluginInstallTarget.package`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub package: Option<PluginInstallPackageTarget>,
}

/// The `plugin/install` package arm: a zip archive of one plugin folder, which
/// the host downloads with one HTTP GET and checks for `size` and `sha256`
/// before it unpacks anything. A member outside the forms below is `-32602
/// invalidParams` before any request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInstallPackageTarget {
    /// The package address: an absolute `https:` address, or an `http:`
    /// address whose host is the loopback. The client resolves it just
    /// before the call; host messages name only its host.
    pub url: String,
    /// The package's SHA-256 in 64 hexadecimal characters, compared without
    /// regard to case.
    pub sha256: String,
    /// The package's exact size in bytes, 1 to 67,108,864.
    pub size: u64,
}

/// The `plugin/install` marketplace arm.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInstallMarketplaceTarget {
    /// The configured marketplace name.
    pub marketplace: String,
    /// The plugin name within the store.
    pub name: String,
}

/// The `plugin/install` local-path arm.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInstallLocalPathTarget {
    /// The host folder to install from; absolute recommended, relative
    /// resolves against the host working directory.
    pub path: String,
    /// The install lane; omitted means `default`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scope: Option<PluginInstallScope>,
}

/// The `plugin/install` local-path scope. Closed: an unknown scope is `-32602
/// invalidParams`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PluginInstallScope {
    /// The default lane (omitted `scope`).
    Default,
    /// The explicit-user lane.
    User,
    /// The explicit-project lane, resolved against the session's
    /// workspace (degrades to the default lane with no workspace root).
    Project,
}

/// `plugin/install` result: the ack envelope plus the installed receipt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[non_exhaustive]
pub struct PluginInstallResult {
    /// The echoed idempotency key.
    pub command_id: String,
    /// The ack status.
    pub status: CommandStatus,
    /// The installed record's identifier.
    pub id: String,
    /// The installed record's version.
    pub version: String,
    /// The installed record's own switch.
    pub enabled: bool,
    /// The installed-list provenance vocabulary.
    pub source: PluginSource,
    /// The installer's advisory text when the install succeeded with a
    /// caveat; absent otherwise.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
    /// The notice of a cached copy the install kept because a running session
    /// uses it, on its own; `warning` holds it too. **Experimental**
    /// (`plugin/install.receipt`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kept_in_use_notice: Option<String>,
    /// The marketplace the call fetched before it installed; absent when it
    /// fetched none. **Experimental** (`plugin/install.receipt`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fetched_marketplace: Option<String>,
    /// What the installed package declares, the `plugin/list` detail's
    /// `contributes`, so a client can draw the installed page from the answer.
    /// **Experimental** (`plugin/install.receipt`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contributes: Option<PluginContributes>,
}
