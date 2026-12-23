"""Negotiated partial results retain their child approval completeness."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from muse_code.connection import Connection, MspError, ProtocolError

from helpers_connection import FakeDuplex, answer, answer_error, settlement, wait_for_writes

METHODS = ("approval/listPending", "session/read", "session/resume")
MISSING = object()


async def initialize(
    connection: Connection,
    transport: FakeDuplex,
    capabilities: dict[str, Any],
    result: dict[str, Any],
    index: int = 0,
) -> None:
    pending = connection.request(
        "initialize",
        {
            "clientInfo": {"name": "child_approval_contract_test", "version": "0.0.0"},
            "capabilities": capabilities,
        },
    )
    await wait_for_writes(transport, index + 1)
    answer(transport, index, result)
    assert await settlement(pending) == ("resolved", result)


@pytest.mark.asyncio
@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize(
    "metadata",
    [
        MISSING, None, {}, [None], [{}], [{"sessionId": "child"}],
        [{"subagentId": "worker"}], [{"sessionId": 4, "subagentId": "worker"}],
        [{"sessionId": "child", "subagentId": None}],
    ],
    ids=[
        "missing", "null", "object", "null-child", "empty-child", "no-subagent",
        "no-session", "numeric-session", "null-subagent",
    ],
)
async def test_negotiated_incomplete_child_array_must_be_present_and_well_formed(
    method: str, metadata: Any
) -> None:
    transport = FakeDuplex()
    connection = Connection(transport)
    try:
        await initialize(
            connection,
            transport,
            {"childApprovalCompleteness": True},
            {"childApprovalCompleteness": True},
        )
        pending = connection.request(method, {"sessionId": "parent"})
        await wait_for_writes(transport, 2)
        result = {} if metadata is MISSING else {"incompleteChildApprovals": metadata}
        answer(transport, 1, result)
        state, value = await settlement(pending)
        assert state == "rejected", "unknown child approvals must not become an empty set"
        assert isinstance(value, ProtocolError)
        assert "incompleteChildApprovals" in value.message

        independent = connection.request("session/list", {})
        await wait_for_writes(transport, 3)
        answer(transport, 2, {"sessions": []})
        assert await settlement(independent) == ("resolved", {"sessions": []})
    finally:
        await connection.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("metadata", [[], [{
    "sessionId": "019b3b77-3010-7000-8000-000000000001",
    "subagentId": "worker",
    "futureDescriptorField": {"preserve": True},
}]])
async def test_negotiated_child_completeness_is_retained_verbatim(
    method: str, metadata: list[dict[str, Any]]
) -> None:
    transport = FakeDuplex()
    connection = Connection(transport)
    try:
        await initialize(
            connection,
            transport,
            {"childApprovalCompleteness": True},
            {"childApprovalCompleteness": True},
        )
        pending = connection.request(method, {"sessionId": "parent"})
        await wait_for_writes(transport, 2)
        result = {"incompleteChildApprovals": metadata, "healthyData": ["parent", "sibling"]}
        answer(transport, 1, result)
        assert await settlement(pending) == ("resolved", result)
    finally:
        await connection.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("capabilities,echo", [
    ({}, {}),
    ({"childApprovalCompleteness": False}, {}),
    ({"childApprovalCompleteness": True}, {}),
    ({}, {"childApprovalCompleteness": True}),
    ({"childApprovalCompleteness": False}, {"childApprovalCompleteness": True}),
    ({"childApprovalCompleteness": None}, {"childApprovalCompleteness": True}),
    ({"childApprovalCompleteness": "true"}, {"childApprovalCompleteness": True}),
    ({"childApprovalCompleteness": True}, {"childApprovalCompleteness": False}),
    ({"childApprovalCompleteness": True}, {"childApprovalCompleteness": None}),
    ({"childApprovalCompleteness": True}, {"childApprovalCompleteness": "true"}),
])
async def test_only_true_request_and_echo_negotiate_child_completeness(
    method: str, capabilities: dict[str, Any], echo: dict[str, Any]
) -> None:
    transport = FakeDuplex()
    connection = Connection(transport)
    try:
        await initialize(connection, transport, capabilities, echo)
        pending = connection.request(method, {"sessionId": "parent"})
        await wait_for_writes(transport, 2)
        result = {"approvals": [], "userInputs": []}
        answer(transport, 1, result)
        assert await settlement(pending) == ("resolved", result)
    finally:
        await connection.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("negotiated", [True, False])
async def test_retry_fixes_the_first_successful_negotiation(
    method: str, negotiated: bool
) -> None:
    transport = FakeDuplex()
    connection = Connection(transport)
    try:
        capabilities = {"childApprovalCompleteness": True}
        failed = connection.request("initialize", {"capabilities": capabilities})
        await wait_for_writes(transport, 1)
        answer_error(transport, 0, {
            "code": -32602, "message": "retry initialize", "data": {"kind": "invalidParams"},
        })
        state, value = await settlement(failed)
        assert state == "rejected"
        assert isinstance(value, MspError)
        assert value.code == -32602
        await initialize(connection, transport, capabilities,
                         {"childApprovalCompleteness": negotiated}, 1)
        await initialize(connection, transport, capabilities,
                         {} if negotiated else {"childApprovalCompleteness": True}, 2)
        pending = connection.request(method, {"sessionId": "parent"})
        await wait_for_writes(transport, 4)
        answer(transport, 3, {})
        state, value = await settlement(pending)
        if negotiated:
            assert state == "rejected"
            assert isinstance(value, ProtocolError)
            assert "incompleteChildApprovals" in value.message
        else:
            assert (state, value) == ("resolved", {})
    finally:
        await connection.close()


async def cancel_initialize(
    connection: Connection,
    transport: FakeDuplex,
    capabilities: dict[str, Any],
    result: dict[str, Any],
) -> asyncio.Future[dict[str, Any]]:
    pending = connection.request("initialize", {
        "clientInfo": {"name": "child_approval_contract_test", "version": "0.0.0"},
        "capabilities": capabilities,
    })
    await wait_for_writes(transport, 1)
    assert pending.cancel(), "the consumer cancels after its request is submitted"
    answer(transport, 0, result)
    connection.notify("initialized")
    await wait_for_writes(transport, 2)
    return pending


@pytest.mark.asyncio
@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("metadata", [MISSING, None], ids=["missing", "null"])
async def test_cancelled_initialize_still_records_child_completeness(
    method: str, metadata: Any
) -> None:
    transport = FakeDuplex()
    connection = Connection(transport)
    try:
        initializing = await cancel_initialize(
            connection, transport,
            {"childApprovalCompleteness": True},
            {"childApprovalCompleteness": True},
        )
        pending = connection.request(method, {"sessionId": "parent"})
        await wait_for_writes(transport, 3)
        result = {} if metadata is MISSING else {"incompleteChildApprovals": metadata}
        answer(transport, 2, result)
        state, value = await settlement(pending)
        assert state == "rejected", "consumer cancellation must not erase the wire negotiation"
        assert isinstance(value, ProtocolError)
        assert "incompleteChildApprovals" in value.message
        assert initializing.cancelled(), "recording the echo must not complete the cancelled consumer"

        independent = connection.request("session/list", {})
        await wait_for_writes(transport, 4)
        answer(transport, 3, {"sessions": []})
        assert await settlement(independent) == ("resolved", {"sessions": []})
    finally:
        await connection.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("capabilities,echo", [
    ({"childApprovalCompleteness": True}, {}),
    ({"childApprovalCompleteness": False}, {"childApprovalCompleteness": True}),
    ({}, {"childApprovalCompleteness": True}),
])
async def test_cancelled_initialize_without_negotiation_keeps_legacy_results(
    capabilities: dict[str, Any], echo: dict[str, Any]
) -> None:
    transport = FakeDuplex()
    connection = Connection(transport)
    try:
        initializing = await cancel_initialize(connection, transport, capabilities, echo)
        for index, method in enumerate(METHODS, start=2):
            pending = connection.request(method, {"sessionId": "parent"})
            await wait_for_writes(transport, index + 1)
            answer(transport, index, {})
            assert await settlement(pending) == ("resolved", {})
        assert initializing.cancelled()
    finally:
        await connection.close()
