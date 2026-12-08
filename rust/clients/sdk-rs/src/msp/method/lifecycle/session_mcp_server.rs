// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::session_mcp_call_policy::SessionMcpCallPolicy;
use super::session_mcp_call_policy::SessionMcpSeconds;
use super::session_mcp_call_policy::precheck_call_policy_members;
use serde::Deserialize;
use serde::Deserializer;
use serde::Serialize;
use serde::de::Error as _;
use std::collections::BTreeMap;
use std::fmt;

/// The experimental call policy members of both arms, as spelled on the wire.
pub(super) const CALL_POLICY_MEMBERS: [&str; 4] = [
    "toolTimeoutSec",
    "automaticYield",
    "automaticYieldAfterSec",
    "tools",
];

/// One native MCP server supplied at session construction.
///
/// **Closed union**: a validator MUST reject an undeclared `transport` arm —
/// the server fails `session/start` decode on an unknown transport, and a
/// future transport arrives as an explicit schema addition.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "transport",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SessionMcpServerConfig {
    /// A child process speaking MCP over stdin/stdout.
    Stdio {
        /// Executable name or path. Configuration diagnostics never echo it.
        command: String,
        /// Ordered child arguments.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        args: Vec<String>,
        /// Explicit child environment additions.
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        env: BTreeMap<String, String>,
        /// Stdio framing mode; defaults to automatic detection.
        #[serde(default, skip_serializing_if = "SessionMcpStdioFraming::is_auto")]
        framing: SessionMcpStdioFraming,
        /// Required/optional startup posture; defaults to required.
        #[serde(default, skip_serializing_if = "SessionMcpServerMode::is_required")]
        mode: SessionMcpServerMode,
        /// Experimental: as on `streamableHttp`. A released stdio call still
        /// holds its pipe and keeps this budget.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tool_timeout_sec: Option<SessionMcpSeconds>,
        /// Experimental: as on `streamableHttp`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        automatic_yield: Option<bool>,
        /// Experimental: as on `streamableHttp`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        automatic_yield_after_sec: Option<SessionMcpSeconds>,
        /// Experimental: as on `streamableHttp`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tools: Option<BTreeMap<String, SessionMcpCallPolicy>>,
    },
    /// A streamable-HTTP MCP endpoint.
    StreamableHttp {
        /// HTTP(S) endpoint. Configuration diagnostics never echo it.
        url: String,
        /// Explicit request headers.
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        headers: BTreeMap<String, String>,
        /// Required/optional startup posture; defaults to required.
        #[serde(default, skip_serializing_if = "SessionMcpServerMode::is_required")]
        mode: SessionMcpServerMode,
        /// Experimental, on both arms: this server's per-op budget for a call,
        /// in seconds (> 0, at most 86400; fractions allowed). A `tools.<name>`
        /// entry overrides it. Unset resolves to 300.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tool_timeout_sec: Option<SessionMcpSeconds>,
        /// Experimental: `false` never yields this server's calls
        /// automatically, `true` yields them at `automaticYieldAfterSec`. Unset
        /// keeps the governing rules default. Effective only inside the hosted
        /// serve scope.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        automatic_yield: Option<bool>,
        /// Experimental: seconds after which a call with automatic yield on
        /// yields; below the effective `toolTimeoutSec`. Unset resolves to 240;
        /// ignored, with a warning, while automatic yield is off.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        automatic_yield_after_sec: Option<SessionMcpSeconds>,
        /// Experimental: per-tool overrides keyed by the server's tool name;
        /// each member a tool spells wins over the server's.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tools: Option<BTreeMap<String, SessionMcpCallPolicy>>,
    },
}

impl fmt::Debug for SessionMcpServerConfig {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Stdio {
                args,
                env,
                framing,
                mode,
                tools,
                ..
            } => formatter
                .debug_struct("SessionMcpServerConfig::Stdio")
                .field("argument_count", &args.len())
                .field("environment_name_count", &env.len())
                .field("framing", framing)
                .field("mode", mode)
                .field("server_call_policy", &self.server_call_policy())
                .field("tool_call_policy_count", &tools.as_ref().map(BTreeMap::len))
                .finish(),
            Self::StreamableHttp {
                headers,
                mode,
                tools,
                ..
            } => formatter
                .debug_struct("SessionMcpServerConfig::StreamableHttp")
                .field("header_name_count", &headers.len())
                .field("mode", mode)
                .field("server_call_policy", &self.server_call_policy())
                .field("tool_call_policy_count", &tools.as_ref().map(BTreeMap::len))
                .finish(),
        }
    }
}

#[derive(Deserialize)]
#[serde(
    tag = "transport",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum SessionMcpServerConfigWire {
    Stdio {
        command: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        env: BTreeMap<String, String>,
        #[serde(default)]
        framing: SessionMcpStdioFraming,
        #[serde(default)]
        mode: SessionMcpServerMode,
        #[serde(default)]
        tool_timeout_sec: Option<SessionMcpSeconds>,
        #[serde(default)]
        automatic_yield: Option<bool>,
        #[serde(default)]
        automatic_yield_after_sec: Option<SessionMcpSeconds>,
        #[serde(default)]
        tools: Option<BTreeMap<String, SessionMcpCallPolicy>>,
    },
    StreamableHttp {
        url: String,
        #[serde(default)]
        headers: BTreeMap<String, String>,
        #[serde(default)]
        mode: SessionMcpServerMode,
        #[serde(default)]
        tool_timeout_sec: Option<SessionMcpSeconds>,
        #[serde(default)]
        automatic_yield: Option<bool>,
        #[serde(default)]
        automatic_yield_after_sec: Option<SessionMcpSeconds>,
        #[serde(default)]
        tools: Option<BTreeMap<String, SessionMcpCallPolicy>>,
    },
}

impl<'de> Deserialize<'de> for SessionMcpServerConfig {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = serde_json::Value::deserialize(deserializer)?;
        let object = value
            .as_object()
            .ok_or_else(|| D::Error::custom("MCP server definition must be an object"))?;
        let transport = object
            .get("transport")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| D::Error::custom("MCP server transport must be a string"))?;
        let (forbidden, required, missing_message): (&[&str], &str, &str) = match transport {
            "stdio" => (
                &["url", "headers"],
                "command",
                "MCP transport `stdio` requires field `command`",
            ),
            "streamableHttp" => (
                &["command", "args", "env", "framing"],
                "url",
                "MCP transport `streamableHttp` requires field `url`",
            ),
            _ => {
                return Err(D::Error::custom(
                    "MCP server transport must be `stdio` or `streamableHttp`",
                ));
            }
        };
        if !object.contains_key(required) {
            return Err(D::Error::custom(missing_message));
        }
        if let Some(field) = forbidden.iter().find(|field| object.contains_key(**field)) {
            return Err(D::Error::custom(format!(
                "field `{field}` is not valid for MCP transport `{transport}`"
            )));
        }
        precheck_call_policy_members(object).map_err(D::Error::custom)?;
        let wire: SessionMcpServerConfigWire = serde_json::from_value(value).map_err(|_| {
            D::Error::custom(
                "MCP server definition has a field with the wrong type or an unknown option",
            )
        })?;
        let config = match wire {
            SessionMcpServerConfigWire::Stdio {
                command,
                args,
                env,
                framing,
                mode,
                tool_timeout_sec,
                automatic_yield,
                automatic_yield_after_sec,
                tools,
            } => Self::Stdio {
                command,
                args,
                env,
                framing,
                mode,
                tool_timeout_sec,
                automatic_yield,
                automatic_yield_after_sec,
                tools,
            },
            SessionMcpServerConfigWire::StreamableHttp {
                url,
                headers,
                mode,
                tool_timeout_sec,
                automatic_yield,
                automatic_yield_after_sec,
                tools,
            } => Self::StreamableHttp {
                url,
                headers,
                mode,
                tool_timeout_sec,
                automatic_yield,
                automatic_yield_after_sec,
                tools,
            },
        };
        config.validate().map_err(D::Error::custom)?;
        Ok(config)
    }
}

impl SessionMcpServerConfig {
    fn validate(&self) -> Result<(), &'static str> {
        match self {
            Self::Stdio {
                command,
                env,
                tools,
                ..
            } => {
                if command.trim().is_empty() {
                    return Err("stdio MCP command must not be blank");
                }
                validate_map_keys(env, SessionMcpNameKind::Environment)?;
                self.validate_call_policy(tools.as_ref())
            }
            Self::StreamableHttp {
                url,
                headers,
                tools,
                ..
            } => {
                validate_streamable_http_url(url)?;
                validate_map_keys(headers, SessionMcpNameKind::Header)?;
                self.validate_call_policy(tools.as_ref())
            }
        }
    }
}

fn validate_streamable_http_url(url: &str) -> Result<(), &'static str> {
    let (scheme, remainder) = url
        .split_once("://")
        .ok_or("streamable HTTP MCP URL is invalid")?;
    if !(scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https")) {
        return Err("streamable HTTP MCP URL must be an absolute HTTP(S) URL");
    }
    if url
        .bytes()
        .any(|byte| byte.is_ascii_whitespace() || byte.is_ascii_control())
    {
        return Err("streamable HTTP MCP URL is invalid");
    }

    let authority = remainder.split(['/', '?', '#']).next().unwrap_or_default();
    let host_and_port = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host_and_port)| host_and_port);
    let valid_authority = if let Some(bracketed) = host_and_port.strip_prefix('[') {
        bracketed
            .split_once(']')
            .is_some_and(|(host, suffix)| !host.is_empty() && valid_optional_port(suffix))
    } else {
        host_and_port.rsplit_once(':').map_or_else(
            || !host_and_port.is_empty(),
            |(host, port)| !host.is_empty() && !host.contains(':') && valid_port(port),
        )
    };
    if !valid_authority {
        return Err("streamable HTTP MCP URL must be an absolute HTTP(S) URL");
    }
    Ok(())
}

fn valid_optional_port(suffix: &str) -> bool {
    suffix.is_empty() || suffix.strip_prefix(':').is_some_and(valid_port)
}

fn valid_port(port: &str) -> bool {
    !port.is_empty()
        && port.bytes().all(|byte| byte.is_ascii_digit())
        && port.parse::<u16>().is_ok()
}

#[derive(Clone, Copy)]
pub(super) enum SessionMcpNameKind {
    Server,
    Environment,
    Header,
    Tool,
}

fn validate_map_keys(
    values: &BTreeMap<String, String>,
    kind: SessionMcpNameKind,
) -> Result<(), &'static str> {
    for name in values.keys() {
        validate_name(name, kind)?;
    }
    Ok(())
}

pub(super) fn validate_name(name: &str, kind: SessionMcpNameKind) -> Result<(), &'static str> {
    if name.trim().is_empty() {
        return Err(match kind {
            SessionMcpNameKind::Server => "MCP server name must not be blank",
            SessionMcpNameKind::Environment => "MCP environment name must not be blank",
            SessionMcpNameKind::Header => "MCP header name must not be blank",
            SessionMcpNameKind::Tool => "MCP tool name must not be blank",
        });
    }
    if name.trim() != name {
        return Err(match kind {
            SessionMcpNameKind::Server => "MCP server name must not contain surrounding whitespace",
            SessionMcpNameKind::Environment => {
                "MCP environment name must not contain surrounding whitespace"
            }
            SessionMcpNameKind::Header => "MCP header name must not contain surrounding whitespace",
            SessionMcpNameKind::Tool => "MCP tool name must not contain surrounding whitespace",
        });
    }
    Ok(())
}

/// Stdio framing choices exposed by session MCP configuration.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionMcpStdioFraming {
    /// Probe line-delimited JSON, then fall back to Content-Length framing.
    #[default]
    Auto,
    /// Require LSP-style Content-Length framing.
    ContentLength,
    /// Require one JSON object per line.
    LineDelimitedJson,
}

impl SessionMcpStdioFraming {
    fn is_auto(value: &Self) -> bool {
        *value == Self::Auto
    }
}

/// Startup failure posture for a session MCP server.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionMcpServerMode {
    /// Failure prevents provider contact.
    #[default]
    Required,
    /// Failure is reported through the existing diagnostic path and startup continues.
    Optional,
}

impl SessionMcpServerMode {
    fn is_required(value: &Self) -> bool {
        *value == Self::Required
    }
}
