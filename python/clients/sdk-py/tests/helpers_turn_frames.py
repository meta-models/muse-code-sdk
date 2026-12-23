"""Turn-event frames shared by the fold and facade tests."""

from __future__ import annotations

from typing import Any

SESSION = "s-1"
SOURCE: dict[str, Any] = {
    "first": {"id": "e-1", "sequence": 1},
    "last": {"id": "e-1", "sequence": 1},
    "stream": {"id": "str-1", "kind": "session"},
}


def turn_completed(
    turn_id: str, terminal: str, view_cursor: str, error: dict[str, Any] | None = None
) -> dict[str, Any]:
    params: dict[str, Any] = {
        "sessionId": SESSION,
        "sourceRange": SOURCE,
        "terminal": terminal,
        "turnId": turn_id,
        "viewCursor": view_cursor,
    }
    if error is not None:
        params["error"] = error
    return {"method": "turn/completed", "params": params}


def model_attempt_started(turn_id: str, view_cursor: str) -> dict[str, Any]:
    return {
        "method": "turn/modelAttemptStarted",
        "params": {
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "turnId": turn_id,
            "viewCursor": view_cursor,
        },
    }


def model_retry_scheduled(turn_id: str, view_cursor: str) -> dict[str, Any]:
    return {
        "method": "turn/modelRetryScheduled",
        "params": {
            "attempt": 2,
            "errorKind": "overloaded",
            "httpStatus": 529,
            "maxAttempts": 5,
            "nextAttempt": 3,
            "retryDelayMs": 4_000,
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "system": "meta",
            "turnId": turn_id,
            "viewCursor": view_cursor,
        },
    }


def foreground_completed(turn_id: str, view_cursor: str) -> dict[str, Any]:
    return {
        "method": "turn/foregroundCompleted",
        "params": {
            "blockingAgents": ["goal-reminder"],
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "turnId": turn_id,
            "viewCursor": view_cursor,
        },
    }
