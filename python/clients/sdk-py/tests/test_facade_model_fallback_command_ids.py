"""Each resume that replaces the model fallback policy gets its own command id.

A ``session/resume`` whose ``config`` carries ``modelFallback`` is a command
of its own: the client mints a fresh UUIDv7 command id for every such
resume, through the production minter. A retry of one command keeps its id;
``Connection.command``'s own retry is covered by
``test_nothing_admitted_retry_reuses_command_id_and_replay_ack_must_be_value_identical``
in test_connection.py, and the facade never re-sends a resume itself.
"""

from __future__ import annotations

import asyncio
import re
from typing import Any

import pytest

from muse_code import (
    MuseClient,
    MuseClientOptions,
    ResumeSessionOptions,
    read_session_durability,
)
from muse_code.connection import Connection

from helpers_connection import FakeDuplex, answer, sent_params, wait_for_writes

Params = dict[str, Any]

UUID_V7 = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")


def _client() -> "tuple[MuseClient[Any], FakeDuplex]":
    transport = FakeDuplex()
    client: MuseClient[Any] = MuseClient(
        Connection(transport),
        MuseClientOptions(
            durability=read_session_durability({"sessionDurability": "durable"})
        ),
    )
    return client, transport


def _resume_result(view_cursor: str) -> Params:
    return {
        "session": {"sessionId": "s-1", "status": "idle"},
        "history": {"mode": "none", "items": []},
        "pendingRequests": [],
        "viewCursor": view_cursor,
    }


def _replacement(models: "dict[str, str]") -> Any:
    # An experimental member: the stable SessionConfig TypedDict omits it.
    return {"modelFallback": {"models": {key: {"modelId": value} for key, value in models.items()}}}


async def _resume(
    client: "MuseClient[Any]", transport: FakeDuplex, index: int, models: "dict[str, str]"
) -> Params:
    pending = asyncio.ensure_future(
        client.resume_session(
            ResumeSessionOptions(session_id="s-1", config=_replacement(models))
        )
    )
    await wait_for_writes(transport, index + 1)
    params = sent_params(transport, index)
    answer(transport, index, _resume_result(f"v:{index + 1}"))
    await pending
    return params


@pytest.mark.asyncio
async def test_two_resume_replacements_carry_fresh_uuid_v7_command_ids() -> None:
    client, transport = _client()
    first = await _resume(client, transport, 0, {"claude-opus-5": "claude-opus-4-8"})
    second = await _resume(client, transport, 1, {})

    ids = [first["commandId"], second["commandId"]]
    assert ids[0] != ids[1], "each resume replacement mints its own id"
    for command_id in ids:
        assert UUID_V7.match(command_id), command_id
    assert first["config"] == {
        "modelFallback": {"models": {"claude-opus-5": {"modelId": "claude-opus-4-8"}}}
    }
