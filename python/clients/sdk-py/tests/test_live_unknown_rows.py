"""Unknown rows from a newer host, carried through the live client.

The transcript-fold tolerance tests prove the fold accepts names this SDK
doesn't know, but they can't prove the client around it does. This test
spawns the real ``muse-conformance serve-fixture`` host as a subprocess and
drives one session over MSP stdio from the handshake to a settled turn, so
connection framing, client routing, ``session.events()``, turn item routing,
and a ``view/gap`` fill all meet the unknown rows on the path a consumer uses.

The fixture host plays a transcript this test writes at run time, because the
unknown names have to stay unknown. The test derives each enumerated name
from the generated ``muse_code_msp`` lists, and picks another name when a
later schema claims its first choice. The host still matches every client
frame structurally and refuses an off-script one, so a client that stops
sending ``view/page``, or sends it for the wrong session or cursor, can't
pass by quietly dropping the hole.

A real server can't emit rows unknown to itself, which is why the tolerance
class is hand-authored in the first place. This test therefore proves what
the client does with such rows when a newer host sends them; it doesn't claim
today's server produces them.
"""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Awaitable, Iterable, TypeVar

import pytest

import muse_code_msp
from helpers_host_lifetime import fixture_host_bin
from muse_code import (
    MuseClient,
    MuseClientOptions,
    SchemaFingerprintWarning,
    SendUserTurnOptions,
    StartSessionOptions,
    read_session_durability,
)
from muse_code.connection import spawn_msp_connection
from muse_code.facade.gap_fill import PAGE_LIMIT
from muse_code.fold import DeliveryGap, IgnoredUnrecognizedMethod

Params = dict[str, Any]
_T = TypeVar("_T")

# Failure-path bound only: a healthy fixture host answers in milliseconds,
# and a run that reaches this wall is wedged rather than slow.
REPORTING_DEADLINE_S = 60.0

SESSION = "0198f0aa-1111-7000-8000-0000000000aa"
OTHER_SESSION = "0198f0aa-1111-7000-8000-0000000000bb"
TURN = "018f6a1e-9b3c-7c21-a54a-2f30bd3c9f10"
COMMANDS = (
    "0198f0ab-9999-7000-8000-0000000000c1",
    "0198f0ab-9999-7000-8000-0000000000c2",
    TURN,
)
WORKSPACE = "/home/me/src/proj"
PROMPT = "Carry the newer host's rows"


def _unknown_name(stem: str, known: Iterable[str]) -> str:
    """A name that isn't in ``known``, even when ``stem`` itself now is."""
    taken = set(known)
    name = stem
    while name in taken:
        name = f"{name}Future"
    return name


def _generated_names() -> set[str]:
    """Every name the generated package lists, methods included."""
    names = set(muse_code_msp.METHODS) | set(muse_code_msp.NOTIFICATIONS)
    for attribute, value in vars(muse_code_msp).items():
        if attribute.endswith("_KNOWN_VALUES"):
            names.update(value)
    return names


@dataclass(frozen=True)
class Unknowns:
    """The names this SDK doesn't know, derived when the test runs."""

    session_method: str
    host_method: str
    item_kind: str
    item_status: str
    turn_terminal: str
    stream_kind: str
    delta_field: str


def _unknowns() -> Unknowns:
    methods = set(muse_code_msp.METHODS) | set(muse_code_msp.NOTIFICATIONS)
    generated = _generated_names()
    # Stream kinds and delta fields are free strings in the generated types,
    # so they have no list of their own. Checking them against every generated
    # name, and the delta field against the item's own members too, keeps
    # them names this SDK has never seen anywhere.
    return Unknowns(
        session_method=_unknown_name("session/futureChanged", methods),
        host_method=_unknown_name("host/futureChanged", methods),
        item_kind=_unknown_name("futurePreview", muse_code_msp.ITEM_KIND_KNOWN_VALUES),
        item_status=_unknown_name("futureSettled", muse_code_msp.ITEM_STATUS_KNOWN_VALUES),
        turn_terminal=_unknown_name("futureTerminal", muse_code_msp.TURN_TERMINAL_KNOWN_VALUES),
        stream_kind=_unknown_name("vendor.future", generated),
        delta_field=_unknown_name(
            "futureText", generated | set(muse_code_msp.Item.__annotations__)
        ),
    )


def test_unknown_names_come_from_the_generated_lists() -> None:
    unknowns = _unknowns()
    assert unknowns.session_method not in muse_code_msp.NOTIFICATIONS
    assert unknowns.host_method not in muse_code_msp.NOTIFICATIONS
    assert unknowns.item_kind not in muse_code_msp.ITEM_KIND_KNOWN_VALUES
    assert unknowns.item_status not in muse_code_msp.ITEM_STATUS_KNOWN_VALUES
    assert unknowns.turn_terminal not in muse_code_msp.TURN_TERMINAL_KNOWN_VALUES
    assert unknowns.stream_kind not in _generated_names()
    assert unknowns.delta_field not in muse_code_msp.Item.__annotations__
    # The derivation itself has to move when a schema claims the first
    # choice, or these tests would keep passing while testing a known row.
    for known in (
        muse_code_msp.ITEM_KIND_KNOWN_VALUES,
        muse_code_msp.ITEM_STATUS_KNOWN_VALUES,
        muse_code_msp.TURN_TERMINAL_KNOWN_VALUES,
        tuple(muse_code_msp.NOTIFICATIONS),
    ):
        assert _unknown_name(known[0], known) not in known


def _additive_fingerprint() -> str:
    """A fingerprint that differs from this SDK's, at its own epoch."""
    pinned = muse_code_msp.SCHEMA_FINGERPRINT
    return pinned[:-1] + ("0" if pinned[-1] != "0" else "1")


def _source(stream_kind: str, sequence: int) -> Params:
    event_id = f"018f9008-71aa-7000-8000-{sequence:012d}"
    return {
        "stream": {"kind": stream_kind, "id": TURN},
        "first": {"id": event_id, "sequence": sequence},
        "last": {"id": event_id, "sequence": sequence},
    }


def _view(method: str, cursor: str, **params: Any) -> Params:
    """One view event, in the shape a notification and a page both carry."""
    return {
        "method": method,
        "params": {"sessionId": SESSION, "viewCursor": cursor, **params},
    }


def _notification(event: Params) -> Params:
    return {"jsonrpc": "2.0", **event}


def _session(session_id: str) -> Params:
    return {
        "sessionId": session_id,
        "status": "idle",
        "turnCount": 0,
        "path": f"/home/fixture/.muse/sessions/{session_id}/session.jsonl",
        "createdAt": "2026-08-07T18:02:11.412Z",
        "updatedAt": "2026-08-07T18:02:11.412Z",
        "workspaceRoot": WORKSPACE,
        "providerId": "muse",
        "modelId": "muse-large-2",
        "approvalMode": {"mode": "promptUnmatched", "source": "startup", "lastCommandId": None},
        "forkedFrom": None,
        "activeTurnId": None,
    }


@dataclass(frozen=True)
class Scenario:
    lines: list[tuple[str, Params]]
    session_row: Params
    paged_row: Params
    host_row: Params
    started_item: Params
    completed_item: Params
    paged_item: Params


def _scenario(unknowns: Unknowns) -> Scenario:
    """One turn whose hole and live tail both carry unknown rows.

    Cursors stay opaque to the client; the numbers only make the order
    readable here. The gap drops ``v:7`` and ``v:8``, live delivery resumes
    at ``v:9``, and the page serves ``v:9`` again, so the fill also has to
    discard that overlap instead of yielding the row twice.
    """
    future_item: Params = {
        "itemId": "item-future",
        "kind": unknowns.item_kind,
        "turnId": TURN,
        "revision": 1,
        "status": unknowns.item_status,
        "fallbackText": "A preview this SDK doesn't know how to draw",
        "futurePayload": {"nodes": 3, "palette": ["amber", None, True]},
    }
    completed_item = {
        **future_item,
        "revision": 2,
        unknowns.delta_field: "first second",
    }
    paged_item: Params = {
        "itemId": "item-paged",
        "kind": unknowns.item_kind,
        "turnId": TURN,
        "revision": 1,
        "status": unknowns.item_status,
        "fallbackText": "This one only the page carries",
        "futurePayload": {"recovered": True},
    }
    session_row = _view(
        unknowns.session_method,
        "v:3",
        sourceRange=_source(unknowns.stream_kind, 3),
        futureState={"level": 3, "palette": "amber"},
    )
    paged_row = _view(
        unknowns.session_method,
        "v:8",
        sourceRange=_source(unknowns.stream_kind, 8),
        futureState={"level": 4, "palette": "blue"},
    )
    host_row: Params = {
        "jsonrpc": "2.0",
        "method": unknowns.host_method,
        "params": {"futureHostState": {"ready": True, "rows": [1, "two"]}},
    }
    overlap = _view(
        "item/completed",
        "v:9",
        sourceRange=_source(unknowns.stream_kind, 9),
        item=completed_item,
    )
    initialize_result: Params = {
        "serverInfo": {"name": "muse-session-server", "version": "0.0.0-fixture"},
        "userAgent": "muse-session-server/0.0.0-fixture (linux; x86_64)",
        "museHome": "/home/fixture/.muse",
        "platformFamily": "unix",
        "platformOs": "linux",
        "schema": {
            "version": muse_code_msp.SCHEMA_VERSION,
            "fingerprint": _additive_fingerprint(),
            "compatibilityEpoch": muse_code_msp.COMPATIBILITY_EPOCH,
        },
        "grantedCapabilities": [],
        "experimentalApi": False,
        "sessionDurability": "durable",
    }

    def request(request_id: int, method: str, params: Params) -> tuple[str, Params]:
        return "client", {"jsonrpc": "2.0", "id": request_id, "method": method, "params": params}

    def result(request_id: int, value: Params) -> tuple[str, Params]:
        return "server", {"jsonrpc": "2.0", "id": request_id, "result": value}

    def server(frame: Params) -> tuple[str, Params]:
        return "server", frame

    lines = [
        request(1, "initialize", {"clientInfo": {"name": "conformance", "version": "0.0.0"}}),
        result(1, initialize_result),
        ("client", {"jsonrpc": "2.0", "method": "initialized"}),
    ]
    # A second session stays open for the whole turn, so routing has
    # somewhere wrong to send these rows.
    for request_id, session_id, command_id in (
        (2, SESSION, COMMANDS[0]),
        (3, OTHER_SESSION, COMMANDS[1]),
    ):
        lines += [
            request(
                request_id,
                "session/start",
                {"commandId": command_id, "workspaceRoot": WORKSPACE},
            ),
            server(_notification({"method": "session/started", "params": {"session": _session(session_id)}})),
            result(request_id, {"session": _session(session_id), "viewCursor": "v:0"}),
        ]
    lines += [
        server(host_row),
        request(
            4,
            "turn/start",
            {
                "commandId": COMMANDS[2],
                "input": [{"type": "text", "text": PROMPT}],
                "sessionId": SESSION,
            },
        ),
        result(
            4,
            {
                "commandId": COMMANDS[2],
                "status": "accepted",
                "turnId": TURN,
                "startedNewTurn": True,
                "disposition": "started",
            },
        ),
        server(_notification(_view("turn/started", "v:1", sourceRange=_source("run", 1), turnId=TURN, commandId=COMMANDS[2]))),
        server(
            _notification(
                _view(
                    "item/completed",
                    "v:2",
                    sourceRange=_source("run", 2),
                    item={
                        "itemId": "item-user",
                        "kind": "userMessage",
                        "turnId": TURN,
                        "revision": 1,
                        "status": "completed",
                        "text": PROMPT,
                        "commandId": COMMANDS[2],
                    },
                )
            )
        ),
        server(_notification(session_row)),
        server(_notification(_view("item/started", "v:4", sourceRange=_source(unknowns.stream_kind, 4), item=future_item))),
        server(_notification(_view("item/delta", "v:5", itemId="item-future", field=unknowns.delta_field, delta="first "))),
        server(_notification(_view("item/delta", "v:6", itemId="item-future", field=unknowns.delta_field, delta="second"))),
        server(_notification({"method": "view/gap", "params": {"sessionId": SESSION, "after": "v:6", "next": "v:9"}})),
        # The live tail arrives while the fill runs, so the client buffers
        # both frames and can't settle the turn until the page splices in.
        server(_notification(overlap)),
        server(
            _notification(
                _view(
                    "turn/completed",
                    "v:10",
                    sourceRange=_source(unknowns.stream_kind, 10),
                    turnId=TURN,
                    terminal=unknowns.turn_terminal,
                    durationMs=4000,
                )
            )
        ),
        request(
            5,
            "view/page",
            # The page size is the client's own choice inside the published
            # bound, and the gap-fill suite pins that bound. Taking it from
            # the client keeps this test about the rows, while the host still
            # checks the method, session, cursor, and place in the sequence.
            {"cursor": "v:6", "limit": PAGE_LIMIT, "sessionId": SESSION},
        ),
        result(
            5,
            {
                "events": [
                    _view("item/completed", "v:7", sourceRange=_source(unknowns.stream_kind, 7), item=paged_item),
                    paged_row,
                    overlap,
                ],
                "nextCursor": "v:9",
            },
        ),
    ]
    return Scenario(lines, session_row, paged_row, host_row, future_item, completed_item, paged_item)


def _write_transcript(tmp_path: Path, scenario: Scenario) -> Path:
    directory = tmp_path / "live-unknown-rows"
    directory.mkdir()
    manifest = {
        "kind": "mspTranscript",
        "schemaVersion": 1,
        "scenario": directory.name,
        "provenance": "sdk-tolerance",
        "viewSchemaVersion": 1,
        "serverConfig": {"frameLimitBytes": 10485760},
        "transports": ["stdio"],
        "normalize": ["id", "params.commandId"],
        "seeds": {"idSeed": 7, "clockStartMs": 1754590931000},
    }
    (directory / "manifest.json").write_text(json.dumps(manifest) + "\n")
    (directory / "transcript.ndjson").write_text(
        "".join(
            json.dumps({"dir": direction, "raw": json.dumps(frame)}) + "\n"
            for direction, frame in scenario.lines
        )
    )
    return directory


async def _bounded(awaitable: Awaitable[_T]) -> _T:
    return await asyncio.wait_for(awaitable, timeout=REPORTING_DEADLINE_S)


@pytest.mark.asyncio
async def test_unknown_rows_survive_live_routing_events_and_a_gap_fill(tmp_path: Path) -> None:
    binary = fixture_host_bin()
    if binary is None:
        pytest.skip("no muse-conformance fixture host available (Rust build)")
    unknowns = _unknowns()
    scenario = _scenario(unknowns)
    minted = iter(COMMANDS)
    stderr: list[str] = []
    handshake = await spawn_msp_connection(
        binary,
        args=("serve-fixture", "--transcript", str(_write_transcript(tmp_path, scenario))),
        on_stderr=stderr.append,
        # Acks echo the recorded command id and the connection checks the
        # echo, so the one minter hands out the transcript's ids in order.
        connection_options={"mint_command_id": lambda: next(minted)},
        tolerate_additive_schema=True,
    )
    # The newer host is additive rather than breaking: a different
    # fingerprint at this SDK's epoch warns, then connects.
    with pytest.warns(SchemaFingerprintWarning) as caught:
        spawned = await _bounded(
            handshake.initialize({"clientInfo": {"name": "conformance", "version": "0.0.0"}})
        )
    assert caught[0].message.mismatch.tier == "additive"  # type: ignore[attr-defined]
    assert caught[0].message.mismatch.served == _additive_fingerprint()  # type: ignore[attr-defined]
    client: MuseClient[str] = MuseClient(
        spawned.connection,
        MuseClientOptions(
            durability=read_session_durability(spawned.initialize_result), host=spawned
        ),
    )
    observed: list[Params] = []
    protocol_errors: list[Any] = []
    gap_errors: list[Any] = []
    client.on_notification(lambda frame: observed.append(dict(frame)))
    client.on_protocol_error(protocol_errors.append)
    try:
        session = await _bounded(
            client.start_session(StartSessionOptions(workspace_root=WORKSPACE))
        )
        other = await _bounded(
            client.start_session(StartSessionOptions(workspace_root=WORKSPACE))
        )
        session.on_gap_error(gap_errors.append)
        stream = session.events()
        turn = await _bounded(
            session.send_user_turn(
                SendUserTurnOptions(
                    input=[{"type": "text", "text": PROMPT}], composer_input=PROMPT
                )
            )
        )
        # This wait is also the synchronization. The terminal arrived in the
        # buffered live tail, so it can only settle after the page filled the
        # hole and the splice folded every row ahead of it.
        outcome = await _bounded(turn.completed)
        events = [await _bounded(stream.__anext__()) for _ in range(11)]

        methods = [str(event.frame["method"]) for event in events]
        assert methods == [
            "turn/started",
            "item/completed",
            unknowns.session_method,
            "item/started",
            "item/delta",
            "item/delta",
            "view/gap",
            "item/completed",
            unknowns.session_method,
            "item/completed",
            "turn/completed",
        ], f"events() must yield the spliced rows once, in order; host stderr: {''.join(stderr)}"
        cursors = [
            event.frame["params"].get("viewCursor")
            for event in events
            if event.frame["method"] != "view/gap"
        ]
        assert cursors == [f"v:{n}" for n in range(1, 11)]
        assert isinstance(events[6].outcome.fold, DeliveryGap)

        # An unknown notification isn't folded into state this SDK doesn't
        # understand, but it isn't dropped either. Both the live row and the
        # one only the page carried reach the consumer whole.
        assert events[2].frame == _notification(scenario.session_row)
        assert events[8].frame == scenario.paged_row
        for event in (events[2], events[8]):
            assert event.outcome.fold == IgnoredUnrecognizedMethod(unknowns.session_method)
        assert _notification(scenario.session_row) in observed
        assert scenario.host_row in observed, "a host-wide unknown row reaches observers whole"

        # Unknown items keep every member, live and paged alike, and the
        # event carries the item as it stood at that revision.
        assert events[3].item == scenario.started_item
        assert events[7].item == scenario.paged_item
        assert events[9].item == scenario.completed_item
        assert session.fold.items.get("item-future") == scenario.completed_item
        assert session.fold.items.get("item-paged") == scenario.paged_item
        assert session.fold.items.accumulated("item-future", unknowns.delta_field) == "first second"
        assert session.fold.items.accumulated_fields("item-future") == [unknowns.delta_field]
        turn_items = [item async for item in turn.items()]
        assert scenario.completed_item in turn_items
        assert scenario.paged_item in turn_items

        # The unknown terminal settles the wait verbatim. Rewriting it to a
        # terminal this SDK knows would invent how the turn ended.
        assert outcome.kind == "completed"
        assert outcome.params["terminal"] == unknowns.turn_terminal  # type: ignore[attr-defined]
        folded_turn = session.fold.turn(TURN)
        assert folded_turn is not None and folded_turn.terminal == unknowns.turn_terminal
        assert session.fold.current
        assert session.fold.pending_gap is None
        assert gap_errors == []
        assert protocol_errors == []
        assert other.fold.items.list() == []
        assert other.fold.turns() == []
    finally:
        await _bounded(client.close())

    # The host matched every client frame it was owed, including the
    # view/page the gap triggered. Without this, a client that never filled
    # the hole could look like one that simply hadn't finished yet.
    reports = [json.loads(line) for line in "".join(stderr).splitlines() if line.strip()]
    assert reports == [
        {
            "kind": "serveFixtureComplete",
            "scenario": "live-unknown-rows",
            "clientFrames": sum(1 for direction, _ in scenario.lines if direction == "client"),
            "serverFrames": sum(1 for direction, _ in scenario.lines if direction == "server"),
        }
    ]
    exit_row = await _bounded(client.exit)
    assert exit_row.kind == "cleanShutdown"
