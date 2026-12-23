//! Preserve the explicit handshake before delivering aggregate approval replies.

use serde_json::{Map, Value};

use crate::msp::Request;

#[derive(Clone, Copy)]
pub(super) enum ReplyContract {
    Initialize { requested: bool },
    ChildApprovals,
    Other,
}

impl ReplyContract {
    pub(super) fn for_request(request: &Request) -> Self {
        match request.method.as_str() {
            "initialize" => Self::Initialize {
                requested: request
                    .params
                    .as_ref()
                    .and_then(|params| params.get("capabilities"))
                    .and_then(|capabilities| capabilities.get("childApprovalCompleteness"))
                    .and_then(Value::as_bool)
                    == Some(true),
            },
            "approval/listPending" | "session/read" | "session/resume" => Self::ChildApprovals,
            _ => Self::Other,
        }
    }
}

#[derive(Default)]
pub(super) struct ChildApprovalCompleteness {
    negotiated: Option<bool>,
}

impl ChildApprovalCompleteness {
    pub(super) fn validate(
        &mut self,
        contract: ReplyContract,
        result: &Map<String, Value>,
    ) -> Option<&'static str> {
        if let ReplyContract::Initialize { requested } = contract {
            // An error reply does not reach this point, so a rejected
            // initialize leaves the connection free to negotiate on retry.
            self.negotiated.get_or_insert_with(|| {
                requested
                    && result
                        .get("childApprovalCompleteness")
                        .and_then(Value::as_bool)
                        == Some(true)
            });
        } else if self.negotiated == Some(true)
            && matches!(contract, ReplyContract::ChildApprovals)
            && !result
                .get("incompleteChildApprovals")
                .and_then(Value::as_array)
                .is_some_and(|children| {
                    children.iter().all(|child| {
                        child.get("sessionId").and_then(Value::as_str).is_some()
                            && child.get("subagentId").and_then(Value::as_str).is_some()
                    })
                })
        {
            return Some(
                "incompleteChildApprovals must be an array with string sessionId and subagentId on each child",
            );
        }
        None
    }
}
