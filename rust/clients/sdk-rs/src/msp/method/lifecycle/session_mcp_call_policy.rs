// @generated from the MSP stable schema and protocol sources; do not edit by hand.

use super::session_mcp_server::CALL_POLICY_MEMBERS;
use super::session_mcp_server::SessionMcpNameKind;
use super::session_mcp_server::SessionMcpServerConfig;
use super::session_mcp_server::validate_name;
use serde::Deserialize;
use serde::Serialize;
use std::collections::BTreeMap;

/// The largest accepted number of seconds (24 h): the cap on both
/// `toolTimeoutSec` and `automaticYieldAfterSec`.
pub const SESSION_MCP_CALL_SECONDS_MAX: f64 = 86_400.0;

/// The per-op budget a call resolves to when neither its tool nor its server
/// spells `toolTimeoutSec`: today's fixed MCP tool budget.
pub const SESSION_MCP_DEFAULT_TOOL_TIMEOUT_SEC: f64 = 300.0;

/// The yield point a call resolves to when automatic yield is on and neither
/// its tool nor its server spells `automaticYieldAfterSec`.
pub const SESSION_MCP_DEFAULT_AUTOMATIC_YIELD_AFTER_SEC: f64 = 240.0;

/// A number of seconds on the call policy: finite, greater than 0 and at
/// most [`SESSION_MCP_CALL_SECONDS_MAX`]; fractions are allowed. The decode
/// refuses any other number with a value-free message, so every value is
/// comparable and `Eq` holds.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(try_from = "f64")]
pub struct SessionMcpSeconds(f64);

impl Eq for SessionMcpSeconds {}

impl SessionMcpSeconds {
    /// `seconds` when it is in range, else `None`.
    #[must_use]
    pub fn new(seconds: f64) -> Option<Self> {
        (seconds.is_finite() && seconds > 0.0 && seconds <= SESSION_MCP_CALL_SECONDS_MAX)
            .then_some(Self(seconds))
    }

    /// The number of seconds.
    #[must_use]
    pub fn get(self) -> f64 {
        self.0
    }
}

impl TryFrom<f64> for SessionMcpSeconds {
    type Error = &'static str;

    fn try_from(seconds: f64) -> Result<Self, Self::Error> {
        Self::new(seconds).ok_or("MCP call policy seconds must be greater than 0 and at most 86400")
    }
}

impl Serialize for SessionMcpSeconds {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_f64(self.0)
    }
}

/// One layer of the call policy: the members a server spells for itself, and
/// the members of one `tools.<name>` entry. Experimental.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionMcpCallPolicy {
    /// The call's per-op budget in seconds (> 0, at most 86400; fractions
    /// allowed), in the unit and meaning of the settings `tool_timeout_sec`.
    /// Unset resolves to 300.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_timeout_sec: Option<SessionMcpSeconds>,
    /// `false` never yields the call automatically; `true` yields it at
    /// `automaticYieldAfterSec`. Unset keeps the governing rules default. It
    /// has effect only inside the hosted serve scope.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub automatic_yield: Option<bool>,
    /// Seconds after which a call with automatic yield on yields (> 0, at
    /// most 86400, below the effective `toolTimeoutSec`). Unset resolves to
    /// 240; with automatic yield off it is ignored with a warning.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub automatic_yield_after_sec: Option<SessionMcpSeconds>,
}

impl SessionMcpCallPolicy {
    /// This layer over `fallback`, field by field: each spelled member of
    /// `self` wins, each unspelled one falls back.
    #[must_use]
    pub fn over(self, fallback: Self) -> Self {
        Self {
            tool_timeout_sec: self.tool_timeout_sec.or(fallback.tool_timeout_sec),
            automatic_yield: self.automatic_yield.or(fallback.automatic_yield),
            automatic_yield_after_sec: self
                .automatic_yield_after_sec
                .or(fallback.automatic_yield_after_sec),
        }
    }

    /// The per-op budget this resolved policy gives a call, in seconds.
    fn effective_tool_timeout_sec(&self) -> f64 {
        self.tool_timeout_sec
            .map_or(SESSION_MCP_DEFAULT_TOOL_TIMEOUT_SEC, SessionMcpSeconds::get)
    }

    /// The yield point this resolved policy gives a call with automatic
    /// yield on, in seconds.
    fn effective_automatic_yield_after_sec(&self) -> f64 {
        self.automatic_yield_after_sec.map_or(
            SESSION_MCP_DEFAULT_AUTOMATIC_YIELD_AFTER_SEC,
            SessionMcpSeconds::get,
        )
    }

    /// Refuse a resolved policy whose automatic yield could never fire: yield
    /// spelled on, or a yield point spelled without yield off, at or past the
    /// effective budget. Yield off, or neither yield member spelled, passes.
    pub(super) fn validate_resolved(&self) -> Result<(), &'static str> {
        if self.automatic_yield == Some(false)
            || (self.automatic_yield.is_none() && self.automatic_yield_after_sec.is_none())
        {
            return Ok(());
        }
        if self.effective_automatic_yield_after_sec() >= self.effective_tool_timeout_sec() {
            return Err(
                "MCP automaticYieldAfterSec must be less than the effective toolTimeoutSec while automatic yield is on",
            );
        }
        Ok(())
    }
}

impl SessionMcpServerConfig {
    /// The server layer and the per-tool table, from either arm.
    fn call_policy_parts(
        &self,
    ) -> (
        SessionMcpCallPolicy,
        Option<&BTreeMap<String, SessionMcpCallPolicy>>,
    ) {
        let (Self::Stdio {
            tool_timeout_sec,
            automatic_yield,
            automatic_yield_after_sec,
            tools,
            ..
        }
        | Self::StreamableHttp {
            tool_timeout_sec,
            automatic_yield,
            automatic_yield_after_sec,
            tools,
            ..
        }) = self;
        (
            SessionMcpCallPolicy {
                tool_timeout_sec: *tool_timeout_sec,
                automatic_yield: *automatic_yield,
                automatic_yield_after_sec: *automatic_yield_after_sec,
            },
            tools.as_ref(),
        )
    }

    /// the governing rules: every tool name is a well-formed name, and the
    /// server layer alone and each tool layer over it resolve to a policy whose
    /// automatic yield can fire.
    pub(super) fn validate_call_policy(
        &self,
        tools: Option<&BTreeMap<String, SessionMcpCallPolicy>>,
    ) -> Result<(), &'static str> {
        let server = self.server_call_policy();
        server.validate_resolved()?;
        for (name, tool) in tools.into_iter().flatten() {
            validate_name(name, SessionMcpNameKind::Tool)?;
            tool.over(server).validate_resolved()?;
        }
        Ok(())
    }

    /// The call policy members this server spells for itself; unspelled members
    /// are `None`.
    #[must_use]
    pub fn server_call_policy(&self) -> SessionMcpCallPolicy {
        self.call_policy_parts().0
    }
}

/// The call policy members' value checks that need the spelled JSON, at the
/// server and in each tool entry, before the typed decode (whose type
/// errors are one generic message): an explicit `null` fails, so a member
/// is spelled with a value or omitted and the host refusal can never miss
/// one; a number of seconds out of range fails with the range message.
/// Both messages are value-free.
pub(super) fn precheck_call_policy_members(
    object: &serde_json::Map<String, serde_json::Value>,
) -> Result<(), &'static str> {
    precheck_layer(object, &CALL_POLICY_MEMBERS)?;
    let tool_entries = object
        .get("tools")
        .and_then(serde_json::Value::as_object)
        .into_iter()
        .flat_map(serde_json::Map::values)
        .filter_map(serde_json::Value::as_object);
    for entry in tool_entries {
        precheck_layer(entry, &CALL_POLICY_MEMBERS[..3])?;
    }
    Ok(())
}

fn precheck_layer(
    layer: &serde_json::Map<String, serde_json::Value>,
    members: &[&str],
) -> Result<(), &'static str> {
    for member in members {
        match layer.get(*member) {
            Some(serde_json::Value::Null) => {
                return Err("MCP call policy members must not be null");
            }
            Some(serde_json::Value::Number(number))
                if matches!(*member, "toolTimeoutSec" | "automaticYieldAfterSec") =>
            {
                number
                    .as_f64()
                    .ok_or("MCP call policy seconds must be greater than 0 and at most 86400")
                    .and_then(SessionMcpSeconds::try_from)?;
            }
            _ => {}
        }
    }
    Ok(())
}
