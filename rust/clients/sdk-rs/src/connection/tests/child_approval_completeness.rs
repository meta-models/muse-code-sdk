//! Raw connection replies must preserve negotiated child-approval incompleteness.

use std::time::Duration;

use super::*;

async fn exchange(
    connection: &Connection,
    peer: &mut TestPeer,
    method: &str,
    params: Value,
    response: Result<Value, Value>,
) -> Result<RequestResult, String> {
    let params = serde_json::from_value(params).map_err(|error| format!("params: {error}"))?;
    let reply = async {
        let frame = peer.outgoing.recv().await.ok_or("no request frame")?;
        let id = request_id(&frame).ok_or("request has no id")?;
        let response = match response {
            Ok(result) => json!({"jsonrpc": "2.0", "id": id, "result": result}),
            Err(error) => json!({"jsonrpc": "2.0", "id": id, "error": error}),
        };
        peer.incoming
            .send(format!("{response}\n"))
            .map_err(|error| format!("reply: {error}"))
    };
    let (result, sent) = tokio::join!(connection.request(method, Some(params)), reply);
    sent?;
    Ok(result)
}

async fn exercise(
    capabilities: Value,
    initialize_result: Value,
    method: &str,
    result: Value,
) -> Result<RequestResult, String> {
    exercise_initializations(&[(capabilities, Ok(initialize_result))], method, result).await
}

type InitializeReply = (Value, Result<Value, Value>);

async fn exercise_initializations(
    initialize_replies: &[InitializeReply],
    method: &str,
    result: Value,
) -> Result<RequestResult, String> {
    let (transport, mut peer) = test_transport();
    let (connection, driver) = Connection::new(transport);
    let task = tokio::spawn(driver.run());
    // antipattern-ok(timeout-wrapper): failure-only cap; success ends on the settled request receipts
    let outcome = tokio::time::timeout(Duration::from_secs(5), async {
        for (capabilities, response) in initialize_replies {
            let actual = exchange(
                &connection,
                &mut peer,
                "initialize",
                json!({"capabilities": capabilities}),
                response.clone(),
            )
            .await?;
            match (response, actual) {
                (Ok(expected), Ok(actual)) => assert_eq!(Value::Object(actual), *expected),
                (Err(expected), Err(ConnectionError::Msp(error))) => {
                    assert_eq!(Some(error.code()), expected["code"].as_i64());
                    assert_eq!(Some(error.message()), expected["message"].as_str());
                }
                (expected, actual) => {
                    return Err(format!("initialize expected {expected:?}, got {actual:?}"));
                }
            }
        }
        let result = exchange(&connection, &mut peer, method, json!({}), Ok(result)).await?;
        // A malformed method result settles that request without destroying
        // the connection or making an unrelated method require the metadata.
        exchange(
            &connection,
            &mut peer,
            "session/list",
            json!({}),
            Ok(json!({"sessions": []})),
        )
        .await?
        .map_err(|error| format!("healthy follow-up: {error}"))?;
        Ok::<_, String>(result)
    })
    .await;
    connection.close().await;
    task.abort();
    let _ = task.await;
    outcome.map_err(|_| "reply did not settle".to_owned())?
}

#[tokio::test]
async fn negotiated_child_completeness_rejects_missing_or_malformed_arrays() -> Result<(), String> {
    for method in ["approval/listPending", "session/read", "session/resume"] {
        for result in [
            json!({}),
            json!({"incompleteChildApprovals": null}),
            json!({"incompleteChildApprovals": {}}),
            json!({"incompleteChildApprovals": [null]}),
            json!({"incompleteChildApprovals": [{}]}),
            json!({"incompleteChildApprovals": [{"sessionId": "child"}]}),
            json!({"incompleteChildApprovals": [{"subagentId": "agent"}]}),
            json!({"incompleteChildApprovals": [{"sessionId": 1, "subagentId": "agent"}]}),
            json!({"incompleteChildApprovals": [{"sessionId": "child", "subagentId": null}]}),
        ] {
            let reply = exercise(
                json!({"childApprovalCompleteness": true}),
                json!({"childApprovalCompleteness": true}),
                method,
                result.clone(),
            )
            .await?;
            match reply {
                Err(ConnectionError::Protocol(error))
                    if error.to_string().contains("incompleteChildApprovals") => {}
                other => return Err(format!("{method} accepted {result}: {other:?}")),
            }
        }
    }
    Ok(())
}

#[tokio::test]
async fn negotiated_child_completeness_preserves_empty_and_future_descriptors() -> Result<(), String>
{
    for method in ["approval/listPending", "session/read", "session/resume"] {
        for children in [
            json!([]),
            json!([{"sessionId": "child", "subagentId": "agent", "futureField": {"x": 1}}]),
        ] {
            let expected = json!({"incompleteChildApprovals": children, "healthyData": [1]});
            let reply = exercise(
                json!({"childApprovalCompleteness": true}),
                json!({"childApprovalCompleteness": true}),
                method,
                expected.clone(),
            )
            .await?
            .map_err(|error| error.to_string())?;
            assert_eq!(Value::Object(reply), expected);
        }
    }
    Ok(())
}

#[tokio::test]
async fn child_completeness_requires_both_explicit_request_and_echo() -> Result<(), String> {
    for method in ["approval/listPending", "session/read", "session/resume"] {
        for (capabilities, initialized) in [
            (json!({}), json!({})),
            (json!({"childApprovalCompleteness": false}), json!({})),
            (json!({"childApprovalCompleteness": true}), json!({})),
            (json!({}), json!({"childApprovalCompleteness": true})),
            (
                json!({"childApprovalCompleteness": false}),
                json!({"childApprovalCompleteness": true}),
            ),
            (
                json!({"childApprovalCompleteness": null}),
                json!({"childApprovalCompleteness": true}),
            ),
            (
                json!({"childApprovalCompleteness": "true"}),
                json!({"childApprovalCompleteness": true}),
            ),
            (
                json!({"childApprovalCompleteness": true}),
                json!({"childApprovalCompleteness": false}),
            ),
            (
                json!({"childApprovalCompleteness": true}),
                json!({"childApprovalCompleteness": null}),
            ),
            (
                json!({"childApprovalCompleteness": true}),
                json!({"childApprovalCompleteness": "true"}),
            ),
        ] {
            let expected = json!({"healthyData": [1]});
            let reply = exercise(capabilities, initialized, method, expected.clone())
                .await?
                .map_err(|error| error.to_string())?;
            assert_eq!(Value::Object(reply), expected);
        }
    }
    Ok(())
}

#[tokio::test]
async fn child_completeness_retry_fixes_the_first_successful_negotiation() -> Result<(), String> {
    for method in ["approval/listPending", "session/read", "session/resume"] {
        for negotiated in [true, false] {
            let capabilities = json!({"childApprovalCompleteness": true});
            let replies = [
                (
                    capabilities.clone(),
                    Err(json!({
                        "code": -32602, "message": "retry initialize", "data": {"kind": "invalidParams"},
                    })),
                ),
                (
                    capabilities.clone(),
                    Ok(json!({"childApprovalCompleteness": negotiated})),
                ),
                (
                    capabilities,
                    Ok(if negotiated {
                        json!({})
                    } else {
                        json!({"childApprovalCompleteness": true})
                    }),
                ),
            ];
            let actual = exercise_initializations(&replies, method, json!({})).await?;
            match actual {
                Err(ConnectionError::Protocol(error)) if negotiated => {
                    assert!(error.to_string().contains("incompleteChildApprovals"));
                }
                Ok(value) if !negotiated => assert_eq!(Value::Object(value), json!({})),
                other => {
                    return Err(format!(
                        "{method}, first negotiation {negotiated}: {other:?}"
                    ));
                }
            }
        }
    }
    Ok(())
}
