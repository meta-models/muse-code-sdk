"""A turn still running when its session closes has ended.

The host sends no ``turn/completed`` for it: a session the host fail-stopped
because its journal writer failed closes with ``session/closed {reason:
"journalError"}`` and nothing more, so a wait that settles only on the turn's
own terminal hangs forever. The wait settles as failed, naming the close's
reason; a turn that already ended keeps its outcome.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from muse_code import Session, read_session_durability

SESSION = "s-1"
SOURCE = {
    "first": {"id": "e-1", "sequence": 1},
    "last": {"id": "e-1", "sequence": 1},
    "stream": {"id": "str-1", "kind": "session"},
}


def session() -> "Session[str]":
    handshake: dict[str, Any] = {
        "experimentalApi": False,
        "grantedCapabilities": [],
        "museHome": "/home/agent/.muse",
        "platformFamily": "unix",
        "platformOs": "linux",
        "schema": {"fingerprint": "sha256:0", "version": 1},
        "serverInfo": {"name": "muse-session-server", "version": "0.9.4"},
        "userAgent": "muse-session-server/0.9.4",
        "sessionDurability": "durable",
    }
    return Session(SESSION, read_session_durability(handshake))


def turn_started(turn_id: str, view_cursor: str) -> dict[str, Any]:
    return {
        "method": "turn/started",
        "params": {
            "commandId": turn_id,
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "turnId": turn_id,
            "viewCursor": view_cursor,
        },
    }


def turn_completed(turn_id: str, view_cursor: str) -> dict[str, Any]:
    return {
        "method": "turn/completed",
        "params": {
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "terminal": "completed",
            "turnId": turn_id,
            "viewCursor": view_cursor,
        },
    }


def closed(reason: str, view_cursor: str | None) -> dict[str, Any]:
    return {
        "method": "session/closed",
        "params": {"reason": reason, "sessionId": SESSION, "viewCursor": view_cursor},
    }


def is_closed_failure(error: BaseException, reason: str) -> bool:
    """The close's typed failure, read by name and members so this file runs
    before the type exists."""
    return (
        type(error).__name__ == "MuseSessionClosedError"
        and getattr(error, "reason", None) == reason
        and getattr(error, "session_id", None) == SESSION
        and "resume the session" in str(error)
    )


async def settled(turn: Any) -> BaseException | None:
    """The turn's failure, or None when it settled with an outcome; a wait
    that never settles fails the test instead of hanging it."""
    try:
        await asyncio.wait_for(turn.completed, timeout=5)
    except asyncio.TimeoutError:
        pytest.fail("the turn never settled after its session closed")
    except Exception as error:  # noqa: BLE001 - the failure under test
        return error
    return None


@pytest.mark.asyncio
async def test_a_running_turn_settles_failed_when_its_session_closes() -> None:
    s = session()
    turn = s.turn("t-1")
    s.apply(turn_started("t-1", "v:1"))
    # No turn/completed follows: the host ended the session instead.
    s.apply(closed("journalError", "v:1"))
    error = await settled(turn)
    assert error is not None and is_closed_failure(error, "journalError"), error


@pytest.mark.asyncio
async def test_a_turn_not_started_yet_settles_failed_and_keeps_an_unknown_reason() -> None:
    s = session()
    turn = s.turn("t-queued")
    s.apply(closed("someFutureReason", None))
    error = await settled(turn)
    assert error is not None and is_closed_failure(error, "someFutureReason"), error


@pytest.mark.asyncio
async def test_a_turn_that_ended_before_the_close_keeps_its_outcome() -> None:
    s = session()
    turn = s.turn("t-done")
    s.apply(turn_started("t-done", "v:1"))
    s.apply(turn_completed("t-done", "v:2"))
    s.apply(closed("idle", "v:2"))
    outcome = await turn.completed
    assert outcome.kind == "completed"


@pytest.mark.asyncio
async def test_a_turn_claimed_after_its_session_closed_settles_failed() -> None:
    s = session()
    s.apply(closed("journalError", None))
    error = await settled(s.turn("t-late"))
    assert error is not None and is_closed_failure(error, "journalError"), error


@pytest.mark.asyncio
async def test_a_close_with_no_string_reason_names_unknown() -> None:
    s = session()
    turn = s.turn("t-1")
    s.apply({"method": "session/closed", "params": {"sessionId": SESSION}})
    error = await settled(turn)
    assert error is not None and is_closed_failure(error, "unknown"), error


@pytest.mark.asyncio
async def test_another_sessions_close_leaves_this_sessions_turns_open() -> None:
    s = session()
    turn = s.turn("t-1")
    s.apply(turn_started("t-1", "v:1"))
    waiting = asyncio.ensure_future(turn.completed)
    from muse_code.errors import MuseForeignSessionError

    # Session.apply refuses another session's frame outright; the close's
    # branch never runs for it.
    with pytest.raises(MuseForeignSessionError):
        s.apply(
            {
                "method": "session/closed",
                "params": {"reason": "journalError", "sessionId": "s-other", "viewCursor": None},
            }
        )
    later = asyncio.ensure_future(s.turn("t-2").completed)
    await asyncio.sleep(0)
    assert not waiting.done()
    assert not later.done()
    waiting.cancel()
    later.cancel()


@pytest.mark.asyncio
async def test_a_host_death_seen_first_keeps_its_own_answer_for_turn() -> None:
    # The close latch comes after the death arms in ``turn()``.
    from muse_code.connection.spawn import ExitClassification
    from muse_code.facade.host_death import MuseHostDiedError

    s = session()
    crash = ExitClassification(kind="crash", exit_code=1, exit_signal=None, stderr_tail=())
    assert s.host_exited(crash).kind == "durableDeath"
    s.apply(closed("journalError", None))
    error = await settled(s.turn("t-new"))
    assert isinstance(error, MuseHostDiedError), error


def test_the_close_folds_as_an_ignored_lifecycle_method() -> None:
    # The close is not folded; apply reports the lifecycle interim.
    from muse_code.fold.session_fold import IgnoredUnrecognizedMethod

    s = session()
    outcome = s.apply(closed("journalError", None)).fold
    assert isinstance(outcome, IgnoredUnrecognizedMethod), outcome
    assert outcome.method == "session/closed"
