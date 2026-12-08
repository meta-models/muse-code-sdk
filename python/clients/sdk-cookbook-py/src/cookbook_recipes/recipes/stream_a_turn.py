"""Recipe twin: stream a turn's answer into a UI.

Runs against ``muse-conformance serve-fixture`` playing two committed golden
transcripts — ``schema/msp/transcripts/text-run-single-turn`` (the answer
alone) and ``schema/msp/transcripts/reasoning-committed-stream`` (the same
turn with the agent's reasoning streamed and settled before the answer) — the
canned stdio host, so this recipe is deterministic and needs no credentials
and no model.

What it teaches (the docs page walks the same points): ``item/delta``
frames are the LIVE text, appended keyed by ``itemId``; ``item/completed`` is
AUTHORITATIVE and the accumulation must equal it; the turn is over on
``turn/completed``, not on the last delta; and once it is over, every
completed ``agentMessage`` is shown with its ``messagePhase`` — the last one
is not "the answer": the phase labels a message, its position does not. A
``reasoning`` item streams and settles by the same rules: it opens empty with
no ``messagePhase`` (that member belongs to completed ``agentMessage``
items), its deltas accumulate to the ``item/completed`` text at revision 2,
and it is not the answer — the answer still arrives as its own
``agentMessage``.

Fixture mechanics, so the code reads honestly: serve-fixture matches our
frames structurally against the transcript's client lines and replays the
recorded server lines byte-exactly. Acks echo the RECORDED ``commandId`` —
and ``Connection.command`` verifies that echo — so each command passes the
transcript's own commandId explicitly.
"""

from __future__ import annotations

import os
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

from ..kit import (
    equals,
    Host,
    JourneyReport,
    object_at,
    RecordedNotification,
    require_host,
    run_journey,
    Segment,
    spawn_fixture_host,
    string_at,
    within,
)
from ..runner import Recipe, RecipeHosts

HANDSHAKE_BUDGET_MS = 30_000
COMMAND_BUDGET_MS = 30_000
CLOSE_BUDGET_MS = 30_000

# The transcripts' own client-side values; see the module docstring.
WORKSPACE_ROOT = "/home/me/src/proj"
PROMPT = "Run the agent test suite and summarize failures"
SESSION_START_COMMAND_ID = "0198f0ab-9999-7000-8000-0000000000c1"
TURN_START_COMMAND_ID = "018f6a1e-9b3c-7c21-a54a-2f30bd3c9f10"


@dataclass
class Context:
    """The recipe's own state, one segment feeding the next."""

    conformance_bin: str
    transcript_root: str
    host: Host | None = None
    session_id: str | None = None
    turn_id: str | None = None
    item_id: str | None = None
    reasoning_item_id: str | None = None
    spawn_id: str = "spawn-fixture"


def _accumulate(
    notifications: Sequence[RecordedNotification], item_id: str
) -> tuple[str, int]:
    """The delta text for one item, in arrival order, plus the piece count.

    ``field`` is checked because a delta names WHICH member of the item it
    extends; appending a non-text delta to a text buffer is the quiet way to
    corrupt the rendered answer. The count comes from the accumulation itself
    so the streaming floor counts exactly the frames it summed.
    """
    text = ""
    pieces = 0
    for notification in notifications:
        if notification.method != "item/delta":
            continue
        if notification.params.get("itemId") != item_id:
            continue
        if notification.params.get("field") != "text":
            continue
        delta = notification.params.get("delta")
        if not isinstance(delta, str):
            raise AssertionError(
                f"an item/delta for {item_id} carried a non-string delta: {delta!r}"
            )
        text += delta
        pieces += 1
    return text, pieces


def _spawn_for(scenario: str, segment_id: str) -> Callable[[Context], Awaitable[None]]:
    """The spawn segment for one arm: reclaim, reset, and play its transcript."""

    async def spawn(context: Context) -> None:
        # Reclaim before overwriting the slot, and reset everything this arm
        # learns from its own wire HERE, not in drain: a drain that throws
        # after its close assertions would otherwise leave stale ids for the
        # next arm (the approve-or-deny twin's spawn keeps the same
        # discipline).
        if context.host is not None:
            await context.host.abandon(CLOSE_BUDGET_MS)
            context.host = None
        context.session_id = None
        context.turn_id = None
        context.item_id = None
        context.reasoning_item_id = None
        context.spawn_id = segment_id
        context.host = await spawn_fixture_host(
            conformance_bin=context.conformance_bin,
            transcript_dir=Path(context.transcript_root) / scenario,
            env={"PATH": os.environ.get("PATH", "/usr/bin:/bin")},
            client_info={"name": "conformance", "version": "0.0.0"},
            budget_ms=HANDSHAKE_BUDGET_MS,
        )

    return spawn


async def _session(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    result = await within("the session/start ack", COMMAND_BUDGET_MS, host.connection.command(
        "session/start",
        {"workspaceRoot": WORKSPACE_ROOT},
        max_attempts=1,
        command_id=SESSION_START_COMMAND_ID,
    ))
    session = object_at(result, "session", "session/start result")
    equals(session.get("status"), "idle", "a fresh session's status")
    context.session_id = string_at(session, "sessionId", "session/start session")
    # The recorded client discovers the model catalog right at session
    # acquisition — one read-only model/list, taught in depth by the
    # list-models-and-switch-mid-session recipe.
    await within("the model/list reply", COMMAND_BUDGET_MS, host.connection.request("model/list", {"sessionId": context.session_id}))


async def _turn_start(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    session_id = context.session_id
    if session_id is None:
        raise RuntimeError("`session` did not finish")
    ack = await within("the turn/start ack", COMMAND_BUDGET_MS, host.connection.command(
        "turn/start",
        {"sessionId": session_id, "input": [{"type": "text", "text": PROMPT}]},
        max_attempts=1,
        command_id=TURN_START_COMMAND_ID,
    ))
    equals(ack.get("status"), "accepted", "turn/start ack status")
    equals(ack.get("disposition"), "started", "turn/start ack disposition")
    equals(ack.get("startedNewTurn"), True, "turn/start ack startedNewTurn")
    context.turn_id = string_at(ack, "turnId", "turn/start ack")
    await host.wait_for(
        "the turn/started notification",
        COMMAND_BUDGET_MS,
        lambda n: n.method == "turn/started" and n.params.get("sessionId") == session_id,
    )


async def _reasoning_item_begins(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    turn_id = context.turn_id
    if turn_id is None:
        raise RuntimeError("`turn-start` did not finish")

    # A UI that shows reasoning creates its placeholder HERE — on
    # item/started — so the first delta has somewhere to land. The opening
    # frame carries the itemId every later delta is keyed by, and it carries
    # NO messagePhase: that member labels completed agentMessage items, and
    # a reasoning item is not one.
    def _reasoning_started(notification: RecordedNotification) -> bool:
        if notification.method != "item/started":
            return False
        item = notification.params.get("item")
        return isinstance(item, dict) and item.get("kind") == "reasoning"

    started = await host.wait_for(
        "the reasoning item/started notification", COMMAND_BUDGET_MS, _reasoning_started
    )
    item = object_at(started.params, "item", "item/started params")
    equals(item.get("turnId"), turn_id, "the reasoning item's turn id")
    equals(item.get("status"), "inProgress", "the reasoning item's status while it streams")
    equals(item.get("text"), "", "the reasoning item's text before any delta")
    equals(item.get("revision"), 1, "the reasoning item's revision while it streams")
    if "messagePhase" in item:
        raise AssertionError(
            "a reasoning item must not carry messagePhase: it labels agentMessage items"
        )
    context.reasoning_item_id = string_at(item, "itemId", "item/started item")


async def _reasoning_item_settles(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    reasoning_item_id = context.reasoning_item_id
    if reasoning_item_id is None:
        raise RuntimeError("`reasoning-item-begins` did not finish")

    def _item_completed(notification: RecordedNotification) -> bool:
        if notification.method != "item/completed":
            return False
        item = notification.params.get("item")
        return isinstance(item, dict) and item.get("itemId") == reasoning_item_id

    completed = await host.wait_for(
        "the reasoning item's item/completed notification", COMMAND_BUDGET_MS, _item_completed
    )
    item = object_at(completed.params, "item", "item/completed params")
    equals(item.get("status"), "completed", "the finished reasoning item's status")
    equals(item.get("revision"), 2, "the finished reasoning item's revision")
    authoritative = string_at(item, "text", "item/completed item")

    # The same streaming assertion as the answer: what arrived in pieces
    # reassembles to exactly what the authoritative frame carries.
    streamed_text, pieces = _accumulate(host.notifications(), reasoning_item_id)
    equals(
        streamed_text,
        authoritative,
        "the accumulated reasoning deltas vs the authoritative text",
    )

    # ...and it genuinely STREAMED: one delta carrying the whole thought would
    # satisfy the equality while proving nothing about the incremental path.
    if pieces < 2:
        raise AssertionError(
            f"the reasoning arrived in {pieces} delta(s); this arm needs a "
            "genuinely incremental stream"
        )


async def _answer_begins(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    turn_id = context.turn_id
    if turn_id is None:
        raise RuntimeError("`turn-start` did not finish")

    # A UI creates its message bubble HERE — on item/started — so the very
    # first delta has somewhere to land. The opening frame carries the itemId
    # every later delta is keyed by.
    def _agent_message_started(notification: RecordedNotification) -> bool:
        if notification.method != "item/started":
            return False
        item = notification.params.get("item")
        return isinstance(item, dict) and item.get("kind") == "agentMessage"

    started = await host.wait_for(
        "the agentMessage item/started notification", COMMAND_BUDGET_MS, _agent_message_started
    )
    item = object_at(started.params, "item", "item/started params")
    equals(item.get("turnId"), turn_id, "the agent message's turn id")
    equals(item.get("status"), "inProgress", "the agent message's status while it streams")
    equals(item.get("text"), "", "the agent message's text before any delta")
    context.item_id = string_at(item, "itemId", "item/started item")


async def _stream_and_settle(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    item_id = context.item_id
    if item_id is None:
        raise RuntimeError("`answer-begins` did not finish")

    def _item_completed(notification: RecordedNotification) -> bool:
        if notification.method != "item/completed":
            return False
        item = notification.params.get("item")
        return isinstance(item, dict) and item.get("itemId") == item_id

    completed = await host.wait_for(
        "the agent message's item/completed notification", COMMAND_BUDGET_MS, _item_completed
    )
    item = object_at(completed.params, "item", "item/completed params")
    equals(item.get("status"), "completed", "the finished agent message's status")
    authoritative = string_at(item, "text", "item/completed item")

    # The streaming assertion, and the reason a UI may draw deltas at all:
    # what arrived in pieces reassembles to exactly what the authoritative
    # frame carries.
    streamed_text, pieces = _accumulate(host.notifications(), item_id)
    equals(streamed_text, authoritative, "the accumulated deltas vs the authoritative text")

    # ...and it genuinely STREAMED: one delta carrying the whole answer would
    # satisfy the equality while proving nothing about the incremental path.
    if pieces < 2:
        raise AssertionError(
            f"the answer arrived in {pieces} delta(s); this recipe needs a "
            "genuinely incremental stream"
        )


async def _turn_terminal(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    turn_id = context.turn_id
    if turn_id is None:
        raise RuntimeError("`turn-start` did not finish")
    completed = await host.wait_for(
        "the turn/completed notification",
        COMMAND_BUDGET_MS,
        lambda n: n.method == "turn/completed" and n.params.get("turnId") == turn_id,
    )
    equals(completed.params.get("terminal"), "completed", "the turn's terminal")
    # The settle frame is also where a UI reads what the turn cost.
    usage = object_at(completed.params, "usage", "turn/completed params")
    if not isinstance(usage.get("inputTokens"), (int, float)) or not isinstance(
        usage.get("outputTokens"), (int, float)
    ):
        raise AssertionError(f"turn/completed usage lacks numeric token counts: {usage!r}")
    if not isinstance(usage.get("reasoningTokens"), (int, float)):
        raise AssertionError(
            f"turn/completed usage lacks a numeric reasoningTokens count: {usage!r}"
        )


async def _every_message(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    if context.turn_id is None:
        raise RuntimeError("`turn-start` did not finish")
    # Only after turn/completed is the set of agent messages whole. A turn may
    # narrate before and between tool calls (``messagePhase: "commentary"``)
    # and then answer (``"finalAnswer"``); a UI shows each one as it arrived,
    # labelled by its phase, and never treats the LAST agentMessage as "the
    # answer": the phase labels a message, its position does not. This
    # transcript was recorded before the member existed, so its phase is
    # absent, which reads as a final answer.
    completed: list[dict[str, object]] = []
    for notification in host.notifications():
        if notification.method != "item/completed":
            continue
        item = notification.params.get("item")
        if not isinstance(item, dict) or item.get("kind") != "agentMessage":
            continue
        if item.get("status") != "completed":
            continue
        completed.append(item)
    # The recorded answer predates the member, so it carries no
    # ``messagePhase`` at all: the absent member is what this recipe proves
    # reads as a final answer. Check that once, on the recording, before the
    # mapping below (a current host labels every finished message, so copied
    # code keeps the mapping and drops this recording check).
    if any("messagePhase" in item for item in completed):
        raise AssertionError(
            "the recorded transcript's answer must not carry messagePhase: it is the old-host example"
        )
    messages: list[tuple[str, str, str]] = [
        (
            string_at(item, "itemId", "item/completed item"),
            "commentary" if item.get("messagePhase") == "commentary" else "finalAnswer",
            string_at(item, "text", "item/completed item"),
        )
        for item in completed
    ]
    if not messages:
        raise AssertionError("the turn served no completed agentMessage")
    if not any(item_id == context.item_id for item_id, _, _ in messages):
        raise AssertionError("the streamed message is missing from the turn's completed messages")
    equals(messages[0][1], "finalAnswer", "the recorded transcript's (absent) phase")


async def _drain(context: Context) -> None:
    host = require_host(context.host, context.spawn_id)
    exit_ = await host.close(CLOSE_BUDGET_MS)
    equals(exit_.code, 0, "the fixture host's exit code after stdin EOF")
    context.host = None


def _stream_segments(
    scenario: str, prefix: str, with_reasoning: bool
) -> tuple[Segment[Context], ...]:
    """One arm: the shared turn segments, plus the reasoning pair when asked."""
    segments: list[Segment[Context]] = [
        Segment(
            f"{prefix}spawn-fixture",
            f"Spawn the canned host playing the {scenario} transcript",
            _spawn_for(scenario, f"{prefix}spawn-fixture"),
        ),
        Segment(f"{prefix}session", "Start the session the turn will run in", _session),
        Segment(
            f"{prefix}turn-start",
            "Send the prompt and take the turn id off the ack",
            _turn_start,
        ),
    ]
    if with_reasoning:
        segments.extend(
            [
                Segment(
                    "reasoning-item-begins",
                    "Catch the reasoning opening, empty, before any thought text arrives",
                    _reasoning_item_begins,
                ),
                Segment(
                    "reasoning-item-settles",
                    "Accumulate the reasoning deltas, then let item/completed have the last word",
                    _reasoning_item_settles,
                ),
            ]
        )
    segments.extend(
        [
            Segment(
                f"{prefix}answer-begins",
                "Catch the agent's message opening, empty, before any text arrives",
                _answer_begins,
            ),
            Segment(
                f"{prefix}stream-and-settle",
                "Accumulate the deltas, then let item/completed have the last word",
                _stream_and_settle,
            ),
            Segment(
                f"{prefix}turn-terminal",
                "Wait for the turn's own terminal, not the last delta",
                _turn_terminal,
            ),
            Segment(
                f"{prefix}every-message",
                "Show every completed agent message with its phase, now the turn is over",
                _every_message,
            ),
            Segment(
                f"{prefix}drain", "Close stdin and let the fixture host exit cleanly", _drain
            ),
        ]
    )
    return tuple(segments)


SEGMENTS: tuple[Segment[Context], ...] = (
    *_stream_segments("text-run-single-turn", "", False),
    *_stream_segments("reasoning-committed-stream", "reasoning-", True),
)


async def _run(hosts: RecipeHosts) -> JourneyReport:
    if hosts.conformance_bin is None:
        raise ValueError("conformance_bin is required")
    context = Context(
        conformance_bin=hosts.conformance_bin,
        transcript_root=hosts.transcript_root,
    )

    async def teardown(owned: Context) -> None:
        if owned.host is not None:
            await owned.host.abandon(CLOSE_BUDGET_MS)

    return await run_journey(SEGMENTS, context, teardown)


RECIPE = Recipe(
    id="stream-a-turn",
    title="Stream a turn's answer into a UI",
    docs_page="cookbook/stream-a-turns-answer",
    needs=("conformance_bin",),
    run=_run,
)
