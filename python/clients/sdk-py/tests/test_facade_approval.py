"""The charter test ``approval_and_user_input_round_trip``.

Port of ``clients/sdk-ts/test/facade-approval.test.ts``, plus the user-input dialog arms the Python task names: the round
trip is the contract, so every arm either drives a real ``approval/decide``
(or ``userInput/answer``/``userInput/cancel``) frame out of the fake duplex,
or asserts that none was written.

These arms drive the ``approval/requested`` notification in and the
``approval/decide`` command out, plus one transcript arm that replays the
recorded ``approval/request`` with a resume reply. That server request's other
arms are in ``test_facade_approval_resend.py``. USER INPUT is the other shape:
``userInput/request`` is a server request (integer id, answered ``{}``), and
the decision travels separately as the ``userInput/answer`` /
``userInput/cancel`` command — the transcript arms below pin both halves.
"""

from __future__ import annotations

import asyncio
import json
import pathlib
from typing import Any, List

import pytest

from muse_code import (
    MuseClient,
    MuseClientOptions,
    ResumeSessionOptions,
    Session,
    read_session_durability,
)
from muse_code.connection import Connection
from muse_code.connection import connection as connection_module
from muse_code.facade import (
    ApprovalDecisionInput,
    ApprovalFailure,
)
from muse_code.fold import ApprovalPending, ApprovalReviewingNotice, IgnoredStaleFrame

from helpers_connection import (
    FakeDuplex,
    answer,
    answer_error,
    frame,
    pump,
    sent_frame,
    sent_params,
    settled_io,
    wait_for_writes,
)

Params = dict[str, Any]

SESSION = "s-1"
SOURCE: Params = {
    "first": {"id": "e-1", "sequence": 1},
    "last": {"id": "e-1", "sequence": 1},
    "stream": {"id": "str-1", "kind": "session"},
}

CHOICES: List[Params] = [
    {"choiceId": "allow_once", "decision": "approved", "label": "Allow once", "scope": "once"},
    {
        "acceptsFeedback": True,
        "choiceId": "deny",
        "decision": "denied",
        "label": "Deny",
        "scope": "once",
    },
]

TRANSCRIPTS = (
    pathlib.Path(__file__).resolve().parents[3] / "schema" / "msp" / "transcripts"
)


def approval_requested(**overrides: Any) -> Params:
    approval_id = str(overrides.get("approvalId", "a-1"))
    params: Params = {
        "approvalId": approval_id,
        "availableChoices": CHOICES,
        "currentRequirementId": {"approvalId": approval_id, "sourceIndex": 0},
        "itemId": "i-1",
        "judgeEscalated": False,
        "protectedWrite": False,
        "rawArgs": "{}",
        "sessionId": SESSION,
        "sourceRange": SOURCE,
        "subject": {"kind": "shell", "command": "ls"},
        "taskId": "task-1",
        "toolCallId": "call-1",
        "toolName": "shell",
        "turnId": "turn-1",
        "viewCursor": "v:1",
        **overrides,
    }
    return {"method": "approval/requested", "params": params}


def approval_resolved(decided_by: str, view_cursor: str = "v:2") -> Params:
    return {
        "method": "approval/resolved",
        "params": {
            "approvalId": "a-1",
            "decidedByCommandId": decided_by,
            "decision": "approved",
            "itemId": "i-1",
            "policyResult": {"kind": "allowed"},
            "resolvedBy": {"kind": "client"},
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "stageEvidence": [],
            "turnId": "turn-1",
            "viewCursor": view_cursor,
        },
    }


def decide_result(command_id: str, approval_id: str = "a-1") -> Params:
    return {
        "approvalId": approval_id,
        "commandId": command_id,
        "status": "accepted",
        "terminal": True,
    }


def wired_connection(
    transport: FakeDuplex,
) -> tuple[Connection, "Session[str]", List[str]]:
    minted: List[str] = []

    def mint() -> str:
        minted.append(f"mint-{len(minted)}")
        return minted[-1]

    connection = Connection(transport, mint_command_id=mint)
    session: Session[str] = Session(
        SESSION,
        read_session_durability({"sessionDurability": "durable"}),
        connection=connection,
    )
    return connection, session, minted


def wired() -> tuple[FakeDuplex, "Session[str]", List[str]]:
    transport = FakeDuplex()
    _connection, session, minted = wired_connection(transport)
    return transport, session, minted


def wired_notifying() -> tuple[FakeDuplex, "Session[str]"]:
    """Like :func:`wired`, but notifications reach the session through the
    connection, so a response and a notification can arrive in one read."""
    transport = FakeDuplex()
    minted: List[str] = []

    def mint() -> str:
        minted.append(f"mint-{len(minted)}")
        return minted[-1]

    connection = Connection(transport, mint_command_id=mint)
    session: Session[str] = Session(
        SESSION,
        read_session_durability({"sessionDurability": "durable"}),
        connection=connection,
    )
    connection.on_notification(lambda event: session.apply(event))
    return transport, session


def fold_only() -> "Session[str]":
    return Session(SESSION, read_session_durability({"sessionDurability": "durable"}))


# ---- the governing rule: the approval round trip ----------------------------------


@pytest.mark.asyncio
async def test_the_handlers_choice_reaches_the_wire_as_approval_decide() -> None:
    transport, session, minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)

    outcome = session.apply(approval_requested())
    # Inbound half: the fold tracks it while the decision is in flight.
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]

    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "approval/decide"
    params = sent_params(transport, 0)
    command_id = params.pop("commandId")
    # The rule: the connection's mint is still the only minter.
    assert minted == ["mint-0"]
    assert command_id == "mint-0"
    assert params == {
        "approvalId": "a-1",
        "choiceId": "allow_once",
        "requirementId": {"approvalId": "a-1", "sourceIndex": 0},
        "sessionId": SESSION,
    }
    # The handler saw the SERVER's request verbatim, choices included — that is
    # what makes "server-minted choices only" checkable by the consumer.
    assert len(seen) == 1
    assert seen[0]["availableChoices"] == CHOICES

    answer(transport, 0, decide_result("mint-0"))
    await settled_io(outcome.io)

    # Round trip closed: the authoritative outcome is the view stream's
    # approval/resolved, never the ack, so the fold must move only
    # when that lands.
    assert len(session.fold.pending_approvals()) == 1
    session.apply(approval_resolved("mint-0"))
    assert len(session.fold.pending_approvals()) == 0
    assert [r["decidedByCommandId"] for r in session.fold.resolved_approvals()] == [
        "mint-0"
    ]


@pytest.mark.asyncio
async def test_a_redelivered_request_decides_once_and_mints_no_second_command_id() -> None:
    # the protocol idempotency is about the SUBMISSION; the client half is not
    # sending a second one. A redelivered request for the same stage must not
    # author a second decide, or a two-stage approval races itself.
    transport, session, minted = wired()
    calls = 0

    def handler(_request: Any) -> ApprovalDecisionInput:
        nonlocal calls
        calls += 1
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)

    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(first.io)

    second = session.apply(approval_requested())
    await settled_io(second.io)
    await pump()

    assert len(transport.writes) == 1, "the redelivery must author no second decide"
    assert calls == 1, "the handler must not be asked twice for one stage"
    assert minted == ["mint-0"]


@pytest.mark.asyncio
async def test_a_new_requirement_id_is_a_new_stage_and_gets_its_own_decision() -> None:
    # the protocol spec: `requirementId` is the multi-stage race guard — a decision
    # aimed at stage 1 can never satisfy stage 2. Memoizing on `approvalId`
    # alone would leave stage 2 undecided forever.
    transport, session, minted = wired()
    session.on_approval(lambda _r: ApprovalDecisionInput(choice_id="allow_once"))

    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    # The stage is accepted but the approval isn't terminal, or no later
    # stage could need this consumer.
    answer(
        transport,
        0,
        {"approvalId": "a-1", "commandId": "mint-0", "status": "accepted", "terminal": False},
    )
    await settled_io(first.io)

    second = session.apply(
        approval_requested(currentRequirementId={"approvalId": "a-1", "sourceIndex": 1})
    )
    await wait_for_writes(transport, 2)
    assert sent_params(transport, 1)["requirementId"] == {
        "approvalId": "a-1",
        "sourceIndex": 1,
    }
    assert sent_params(transport, 1)["commandId"] == "mint-1"
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(second.io)
    assert minted == ["mint-0", "mint-1"]


@pytest.mark.asyncio
async def test_no_handler_registered_writes_nothing_and_parks_nothing() -> None:
    # The ruled default: "no handler registered means the client runs
    # under the server's default-deny posture — the SDK parks nothing".
    transport, session, _minted = wired()

    outcome = session.apply(approval_requested())
    # Settle the queue and assert BEFORE awaiting `io`: an implementation that
    # auto-answered would leave `io` pending on a round trip nobody answers, so
    # awaiting first turns a clean assertion failure into an arm hang.
    await pump()
    assert len(transport.writes) == 0, "no handler must produce no frame"
    assert await settled_io(outcome.io) == ()
    # The approval is still VISIBLE — folding it is the inbound half and is
    # not a park; the server's own timeout resolves it.
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]
    # And nothing was decided BEHIND the consumer's back either: registering a
    # handler afterwards must find the stage unclaimed, so the next delivery of
    # the same request still reaches it.
    calls = 0

    def handler(_request: Any) -> ApprovalDecisionInput:
        nonlocal calls
        calls += 1
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    second = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    assert calls == 1
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(second.io)


@pytest.mark.asyncio
async def test_an_unoffered_choice_is_refused_before_the_wire() -> None:
    # Select-never-create: choices are server-minted. Sending an
    # invented one bounces -32052 a round trip later, and by then the stage may
    # have advanced — so the refusal belongs on this side of the transport.
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(lambda _r: ApprovalDecisionInput(choice_id="allow_always"))

    outcome = session.apply(approval_requested())
    await settled_io(outcome.io)
    await pump()

    assert len(transport.writes) == 0, "an unoffered choice must never reach the wire"
    assert len(failures) == 1
    failure = failures[0]
    assert failure.kind == "unofferedChoice"
    assert failure.approval_id == "a-1"
    assert failure.kind == "unofferedChoice" and failure.choice_id == "allow_always"
    assert failure.kind == "unofferedChoice" and failure.available_choice_ids == (
        "allow_once",
        "deny",
    )


@pytest.mark.asyncio
async def test_feedback_on_a_choice_that_does_not_accept_it_is_refused_and_answered_with_the_offered_reject() -> (
    None
):
    # The host refuses feedback on a choice without ``acceptsFeedback``
    # (-32052) and leaves its approval open, so the refusal belongs on this
    # side, and the offered ``denied`` choice closes the approval instead.
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id="allow_once", feedback="looks safe")
    )

    outcome = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny", "the offered reject is sent"
    assert "feedback" not in sent_params(transport, 0), "refused feedback never reaches the wire"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(outcome.io)
    assert len(transport.writes) == 1, "one decision only"
    assert len(failures) == 1
    failure = failures[0]
    assert failure.kind == "feedbackNotAccepted"
    assert failure.approval_id == "a-1"
    assert failure.kind == "feedbackNotAccepted" and failure.choice_id == "allow_once"
    assert failure.kind == "feedbackNotAccepted" and failure.feedback_choice_ids == (
        "deny",
    )


@pytest.mark.asyncio
async def test_a_failed_decide_for_the_substituted_reject_is_reported_after_the_refusal() -> (
    None
):
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id="allow_once", feedback="looks safe")
    )

    outcome = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    answer_error(
        transport,
        0,
        {"code": -32053, "message": "stale requirementId", "data": {"kind": "invalidParams"}},
    )
    await settled_io(outcome.io)

    assert [failure.kind for failure in failures] == ["feedbackNotAccepted", "submitFailed"]


@pytest.mark.asyncio
async def test_refused_feedback_falls_back_to_abort_and_sends_nothing_without_a_reject() -> (
    None
):
    allow: Params = {
        "choiceId": "allow_once",
        "decision": "approved",
        "label": "Allow once",
        "scope": "once",
    }
    abort: Params = {
        "acceptsFeedback": True,
        "choiceId": "stop",
        "decision": "abort",
        "label": "Stop",
        "scope": "once",
    }
    transport, session, _minted = wired()
    session.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id="allow_once", feedback="looks safe")
    )
    outcome = session.apply(approval_requested(availableChoices=[allow, abort]))
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "stop", "abort when no denied choice"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(outcome.io)

    # Denied wins over abort even when abort is offered first.
    deny: Params = {"choiceId": "deny", "decision": "denied", "label": "Deny", "scope": "once"}
    both_transport, both, _both_minted = wired()
    both.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id="allow_once", feedback="looks safe")
    )
    both_outcome = both.apply(approval_requested(availableChoices=[allow, abort, deny]))
    await wait_for_writes(both_transport, 1)
    assert sent_params(both_transport, 0)["choiceId"] == "deny", "denied wins over abort"
    answer(both_transport, 0, decide_result("mint-0"))
    await settled_io(both_outcome.io)

    bare_transport, bare, _bare_minted = wired()
    failures: List[ApprovalFailure] = []
    bare.on_approval_error(failures.append)
    bare.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id="allow_once", feedback="looks safe")
    )
    bare_outcome = bare.apply(approval_requested(availableChoices=[allow]))
    await settled_io(bare_outcome.io)
    await pump()
    assert len(bare_transport.writes) == 0, "no reject offered, so nothing is sent"
    assert [failure.kind for failure in failures] == ["feedbackNotAccepted"]


@pytest.mark.asyncio
async def test_feedback_is_forwarded_when_set_and_omitted_when_unset() -> None:
    transport, session, _minted = wired()
    session.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id="deny", feedback="not this path")
    )

    outcome = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["feedback"] == "not this path"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(outcome.io)

    # The twin: unset feedback is ABSENT from the frame, never null.
    transport2, session2, _minted2 = wired()
    session2.on_approval(lambda _r: ApprovalDecisionInput(choice_id="deny"))
    second = session2.apply(approval_requested())
    await wait_for_writes(transport2, 1)
    assert "feedback" not in sent_params(transport2, 0), "feedback must be omitted"
    answer(transport2, 0, decide_result("mint-0"))
    await settled_io(second.io)


@pytest.mark.asyncio
async def test_a_handler_that_raises_surfaces_the_failure_and_writes_nothing() -> None:
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)

    def handler(_request: Any) -> ApprovalDecisionInput:
        raise RuntimeError("handler blew up")

    session.on_approval(handler)

    outcome = session.apply(approval_requested())
    # A raising handler must not escape the notification pump, and must not
    # take the fold down with it.
    await settled_io(outcome.io)
    await pump()

    assert len(transport.writes) == 0
    assert len(failures) == 1
    assert failures[0].kind == "handlerThrew"
    assert len(session.fold.pending_approvals()) == 1


@pytest.mark.asyncio
async def test_a_rejected_decide_surfaces_as_submit_failed_never_a_silent_drop() -> None:
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(lambda _r: ApprovalDecisionInput(choice_id="allow_once"))

    outcome = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    # -32053: the stale-requirement bounce. The client learns the stage moved.
    answer_error(
        transport,
        0,
        {"code": -32053, "message": "stale requirementId", "data": {"kind": "invalidParams"}},
    )
    await settled_io(outcome.io)

    assert len(failures) == 1
    assert failures[0].kind == "submitFailed"


@pytest.mark.asyncio
async def test_on_approval_does_not_fire_for_a_fold_only_sessions_approvals() -> None:
    # A handler on a session with no connection cannot answer, and calling it
    # would ask the consumer for a decision the SDK then drops on the floor.
    session = fold_only()
    failures: List[ApprovalFailure] = []
    calls = 0
    session.on_approval_error(failures.append)

    def handler(_request: Any) -> ApprovalDecisionInput:
        nonlocal calls
        calls += 1
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)

    outcome = session.apply(approval_requested())
    await settled_io(outcome.io)

    assert calls == 0
    assert len(failures) == 1
    assert failures[0].kind == "submitFailed"


@pytest.mark.asyncio
async def test_a_handler_returning_the_wrong_thing_is_reported_never_escaped() -> None:
    # A handler that forgot its `return` (or returned a wrong type) is the
    # consumer's callback misbehaving, exactly like a raise: it must reach
    # `on_approval_error` as `handlerThrew`, never escape into the
    # never-rejecting `io` as an unretrieved-task exception.
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(lambda _r: None)  # type: ignore[arg-type,return-value]

    outcome = session.apply(approval_requested())
    assert await settled_io(outcome.io) == ()
    await pump()

    assert len(transport.writes) == 0, "a malformed decision must write nothing"
    assert len(failures) == 1
    assert failures[0].kind == "handlerThrew"


def test_fold_only_approval_reports_submit_failed_with_no_event_loop_at_all() -> None:
    # Deliberately NO asyncio marker: a fold-only consumer may apply events
    # outside any loop, and the SubmitFailed report must fire synchronously
    # rather than ride a coroutine nothing can schedule — scheduling one here
    # minted an orphan event loop and the report never fired (a prior review
    # review round 1).
    session = fold_only()
    failures: List[ApprovalFailure] = []
    calls = 0
    session.on_approval_error(failures.append)

    def handler(_request: Any) -> ApprovalDecisionInput:
        nonlocal calls
        calls += 1
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    outcome = session.apply(approval_requested())

    assert calls == 0, "a handler with no connection to answer on is never asked"
    assert len(failures) == 1 and failures[0].kind == "submitFailed"

    async def drain_io() -> tuple[Any, ...]:
        return await outcome.io

    assert asyncio.run(drain_io()) == ()


UPDATE_SOURCE: Params = {
    "first": {"id": "e-3", "sequence": 3},
    "last": {"id": "e-3", "sequence": 3},
    "stream": {"id": "str-1", "kind": "session"},
}


def stage_resolved(
    advance_to: int,
    choices: List[Params],
    **overrides: Any,
) -> Params:
    """The host's stage-advance frame: stage 0 resolved, ``currentRequirementId``
    moved on, and NO second ``approval/requested`` follows."""
    params: Params = {
        "approvalId": "a-1",
        "availableChoices": choices,
        "change": {
            "choiceId": "allow_once",
            "decision": "approved",
            "kind": "stageResolved",
            "requirementId": {"approvalId": "a-1", "sourceIndex": 0},
        },
        "currentRequirementId": {"approvalId": "a-1", "sourceIndex": advance_to},
        "sessionId": SESSION,
        "sourceRange": UPDATE_SOURCE,
        "subject": {"kind": "shell", "command": "echo two > b.txt"},
        "viewCursor": "v:3",
        **overrides,
    }
    return {"method": "approval/updated", "params": params}


@pytest.mark.asyncio
async def test_an_approval_updated_that_advances_the_requirement_re_asks_the_handler() -> None:
    # A 3-stage shell approval where stages 0 and 2 need decisions. The host
    # resolves stage 0, advances `currentRequirementId` 0 -> 2 through
    # `approval/updated` (`change.kind: stageResolved`) and sends no second
    # `approval/requested` on the notification plane. Routing only
    # `approval/requested` leaves stage 2 undecided and the turn pending.
    transport, session, minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        # Stage 2 answers with a choice stage 0 NEVER offered, so a router
        # that validated against stage 0's retained choices refuses it.
        stage = request["currentRequirementId"]["sourceIndex"]
        return ApprovalDecisionInput(choice_id="allow_write" if stage == 2 else "allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    # The stage decision is accepted but the APPROVAL is not terminal.
    answer(transport, 0, {**decide_result("mint-0"), "terminal": False})
    await settled_io(first.io)

    stage_two_choices = [
        *CHOICES,
        {"choiceId": "allow_write", "decision": "approved", "label": "Allow write", "scope": "once"},
    ]
    subagent_origin = {"childRunId": "run-9", "childSessionId": "s-child", "subagentId": "sub-1"}
    updated = session.apply(
        stage_resolved(2, stage_two_choices, subagentOrigin=subagent_origin)
    )

    # The advanced stage reaches the wire as its own decision, choosing from
    # the UPDATE's refreshed choices.
    await wait_for_writes(transport, 2)
    assert sent_frame(transport, 1)["method"] == "approval/decide"
    assert sent_params(transport, 1)["requirementId"] == {"approvalId": "a-1", "sourceIndex": 2}
    assert sent_params(transport, 1)["choiceId"] == "allow_write"
    assert minted == ["mint-0", "mint-1"]
    # The handler saw an honest refreshed request: stage-scoped members from
    # the update, identity members from the retained original request.
    assert len(seen) == 2
    assert seen[1] == {
        "approvalId": "a-1",
        "availableChoices": stage_two_choices,
        "currentRequirementId": {"approvalId": "a-1", "sourceIndex": 2},
        "itemId": "i-1",
        "judgeEscalated": False,
        "protectedWrite": False,
        "rawArgs": "{}",
        "sessionId": SESSION,
        "sourceRange": UPDATE_SOURCE,
        "subagentOrigin": subagent_origin,
        "subject": {"kind": "shell", "command": "echo two > b.txt"},
        "taskId": "task-1",
        "toolCallId": "call-1",
        "toolName": "shell",
        "turnId": "turn-1",
        "viewCursor": "v:3",
    }
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(updated.io)

    # A late re-issued approval/requested for the same stage (a host that
    # does both) authors no second decide: the stage latch already claimed it.
    reissued = session.apply(
        approval_requested(currentRequirementId={"approvalId": "a-1", "sourceIndex": 2})
    )
    await settled_io(reissued.io)
    await pump()
    assert len(seen) == 2, "one stage asks the consumer once, whichever frame delivers it"
    assert len(transport.writes) == 2, "the re-issued request must author no third decide"

    session.apply(approval_resolved("mint-1", view_cursor="v:4"))
    assert session.fold.pending_approvals() == []


CUA_CARD_FACTS: Params = {
    "page": {"host": "shop.example.com", "hostAscii": "shop.example.com"},
    "steps": [
        {
            "step": 1,
            "kind": "verb:buy",
            "action": "click",
            "effect": "may buy or pay with your account",
            "roleWord": "button",
            "label": "Place order",
        }
    ],
}


@pytest.mark.asyncio
@pytest.mark.parametrize("facts", [CUA_CARD_FACTS, None])
async def test_a_stage_advance_keeps_the_requests_cua_card_facts(facts: Any) -> None:
    # `cuaCardFacts` belongs to the call and `approval/updated` doesn't carry
    # it, so the refreshed stage-2 request keeps the original request's facts,
    # and a request without facts stays without the key.
    transport, session, minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    overrides: Params = {} if facts is None else {"cuaCardFacts": facts}
    first = session.apply(approval_requested(**overrides))
    await wait_for_writes(transport, 1)
    answer(transport, 0, {**decide_result("mint-0"), "terminal": False})
    await settled_io(first.io)

    updated = session.apply(stage_resolved(2, CHOICES))
    await wait_for_writes(transport, 2)
    assert minted == ["mint-0", "mint-1"]
    assert len(seen) == 2
    if facts is None:
        assert "cuaCardFacts" not in seen[1]
    else:
        assert seen[1]["cuaCardFacts"] == facts
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(updated.io)


@pytest.mark.asyncio
@pytest.mark.parametrize("reason", ["pipes a downloaded script into sh", None])
async def test_a_stage_advance_keeps_the_requests_reviewer_reason(reason: Any) -> None:
    # `reviewerReason` belongs to the call and `approval/updated` doesn't
    # carry it, so the refreshed stage-2 request keeps the original request's
    # reason, and a request without one stays without the key.
    transport, session, minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    overrides: Params = {} if reason is None else {"reviewerReason": reason}
    first = session.apply(approval_requested(**overrides))
    await wait_for_writes(transport, 1)
    answer(transport, 0, {**decide_result("mint-0"), "terminal": False})
    await settled_io(first.io)

    updated = session.apply(stage_resolved(2, CHOICES))
    await wait_for_writes(transport, 2)
    assert minted == ["mint-0", "mint-1"]
    assert len(seen) == 2
    if reason is None:
        assert "reviewerReason" not in seen[1]
    else:
        assert seen[1]["reviewerReason"] == reason
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(updated.io)


@pytest.mark.asyncio
async def test_an_approval_updated_naming_the_decided_stage_asks_nothing() -> None:
    # The per-stage latch: an update that still names the stage this client
    # already decided (here a policy-persistence report on stage 0) is not a
    # new question.
    transport, session, _minted = wired()
    calls: List[int] = []

    def handler(_request: Any) -> ApprovalDecisionInput:
        calls.append(1)
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    answer(transport, 0, {**decide_result("mint-0"), "terminal": False})
    await settled_io(first.io)

    outcome = session.apply(
        stage_resolved(
            0,
            CHOICES,
            change={"kind": "policyPersistence", "status": "succeeded"},
        )
    )
    await pump()
    assert len(calls) == 1, "an update naming the decided stage must not re-ask the handler"
    assert len(transport.writes) == 1
    await settled_io(outcome.io)


@pytest.mark.asyncio
async def test_a_terminal_ack_and_its_trailing_update_in_one_read_ask_once() -> None:
    # The `terminal: true` ack and the trailing `stageResolved` update can be
    # delivered in ONE read, so the update is folded before the decide that
    # sent stage 0 has seen its ack. The update must wait for that ack.
    transport, session = wired_notifying()
    calls: List[int] = []

    def handler(_request: Any) -> ApprovalDecisionInput:
        calls.append(1)
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    ack = {
        "jsonrpc": "2.0",
        "id": sent_frame(transport, 0)["id"],
        "result": decide_result("mint-0"),
    }
    trailing = {"jsonrpc": "2.0", **stage_resolved(1, CHOICES)}
    transport.chunks.push(frame(ack) + frame(trailing))
    await settled_io(first.io)
    await pump()
    assert len(calls) == 1, "a stage the host closed in the same read must not re-ask"
    assert len(transport.writes) == 1, "no decide may chase a terminal ack"


@pytest.mark.asyncio
async def test_a_non_terminal_ack_and_a_stage_update_in_one_read_ask_the_new_stage() -> None:
    # The wait must END by asking when the ack was not terminal: the next
    # stage is still somebody's question.
    transport, session = wired_notifying()
    seen: List[int] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(request["currentRequirementId"]["sourceIndex"])
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    ack = {
        "jsonrpc": "2.0",
        "id": sent_frame(transport, 0)["id"],
        "result": {**decide_result("mint-0"), "terminal": False},
    }
    advance = {"jsonrpc": "2.0", **stage_resolved(2, CHOICES)}
    transport.chunks.push(frame(ack) + frame(advance))
    await settled_io(first.io)
    await wait_for_writes(transport, 2)
    assert seen == [0, 2]
    assert sent_params(transport, 1)["requirementId"] == {"approvalId": "a-1", "sourceIndex": 2}
    answer(transport, 1, decide_result("mint-1"))
    await pump()


@pytest.mark.asyncio
async def test_a_failed_decide_and_a_stage_update_in_one_read_ask_the_new_stage() -> None:
    # A failed earlier decide still lets the waiting stage be asked.
    transport, session = wired_notifying()
    seen: List[int] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(request["currentRequirementId"]["sourceIndex"])
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    session.on_approval_error(lambda _failure: None)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    refusal = {
        "jsonrpc": "2.0",
        "id": sent_frame(transport, 0)["id"],
        "error": {
            "code": -32053,
            "message": "approval requirement is stale",
            "data": {"kind": "approvalRequirementStale", "retryable": False},
        },
    }
    advance = {"jsonrpc": "2.0", **stage_resolved(2, CHOICES)}
    transport.chunks.push(frame(refusal) + frame(advance))
    await settled_io(first.io)
    await wait_for_writes(transport, 2)
    assert seen == [0, 2]
    assert sent_params(transport, 1)["requirementId"] == {"approvalId": "a-1", "sourceIndex": 2}
    answer(transport, 1, decide_result("mint-1"))
    await pump()


@pytest.mark.asyncio
async def test_a_stage_update_while_the_earlier_handler_is_open_is_asked() -> None:
    # Another client advanced the approval while stage 0's handler still
    # waits on a human. Stage 2 must not wait for that answer.
    transport, session, _minted = wired()
    seen: List[int] = []
    failures: List[ApprovalFailure] = []
    human = asyncio.get_running_loop().create_future()

    async def handler(request: Any) -> ApprovalDecisionInput:
        stage = request["currentRequirementId"]["sourceIndex"]
        seen.append(stage)
        if stage == 0:
            await human
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval_error(failures.append)
    session.on_approval(handler)
    first = session.apply(approval_requested())
    await pump()
    assert seen == [0]
    updated = session.apply(stage_resolved(2, CHOICES))
    await pump()
    assert seen == [0, 2], "stage 2 must not wait for stage 0's open handler"
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["requirementId"] == {"approvalId": "a-1", "sourceIndex": 2}
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(updated.io)
    # The late stage-0 answer sends nothing: our own terminal ack already
    # told this client the host closed the approval, so a decide could only
    # bounce and report a failure for a question that's gone.
    human.set_result(None)
    await settled_io(first.io)
    await pump()
    assert len(transport.writes) == 1
    assert failures == []


@pytest.mark.asyncio
async def test_a_cancelled_io_does_not_block_a_later_stage() -> None:
    # A consumer may cancel ``io``; a decide that never started must not
    # leave later stages of the same approval waiting forever. (The decide
    # that never ran is reported as a never-awaited coroutine when it is
    # garbage-collected, after this test: that warning is the scenario.)
    transport, session, _minted = wired()
    seen: List[int] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(request["currentRequirementId"]["sourceIndex"])
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    first.io.cancel()
    await pump()
    updated = session.apply(stage_resolved(2, CHOICES))
    await wait_for_writes(transport, 1)
    assert seen == [2]
    assert sent_params(transport, 0)["requirementId"] == {"approvalId": "a-1", "sourceIndex": 2}
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(updated.io)


@pytest.mark.asyncio
async def test_a_stage_resolved_update_after_a_terminal_decide_ack_asks_nothing() -> None:
    # A stage-0 answer whose rule also satisfies the remaining stages closes
    # the approval in one submission, but the host can still emit one
    # trailing `stageResolved` update naming a stage it already closed, just
    # before `approval/resolved`. The ack's `terminal: true` is the router's
    # evidence that the stage is nobody's question.
    transport, session, _minted = wired()
    calls: List[int] = []

    def handler(_request: Any) -> ApprovalDecisionInput:
        calls.append(1)
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0"))  # terminal: true
    await settled_io(first.io)

    outcome = session.apply(stage_resolved(1, CHOICES))
    await pump()
    assert len(calls) == 1, "a stage the host already closed must not re-ask the handler"
    assert len(transport.writes) == 1, "no decide may chase a terminal ack"
    await settled_io(outcome.io)

    session.apply(approval_resolved("mint-0", view_cursor="v:4"))
    assert session.fold.pending_approvals() == []


@pytest.mark.asyncio
async def test_an_already_terminal_approval_updated_asks_nothing() -> None:
    # `alreadyTerminal` says the host holds a durable terminal the resolve
    # frame has not delivered yet; a decision against it can only bounce, so
    # asking the consumer for one would be a pointless question.
    transport, session, _minted = wired()
    calls: List[int] = []

    def handler(_request: Any) -> ApprovalDecisionInput:
        calls.append(1)
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    answer(transport, 0, {**decide_result("mint-0"), "terminal": False})
    await settled_io(first.io)

    outcome = session.apply(
        stage_resolved(2, CHOICES, change={"kind": "alreadyTerminal"})
    )
    await pump()
    assert len(calls) == 1, "an alreadyTerminal update must not re-ask the handler"
    assert len(transport.writes) == 1
    await settled_io(outcome.io)


@pytest.mark.asyncio
async def test_an_approval_updated_the_fold_ignored_asks_nothing() -> None:
    # A failed policy write can arrive as `approval/updated` AFTER
    # `approval/resolved`, when the fold no longer holds the entry. The
    # fold's ignored-stale verdict must gate the route.
    transport, session, _minted = wired()
    calls: List[int] = []

    def handler(_request: Any) -> ApprovalDecisionInput:
        calls.append(1)
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    # Non-terminal, so the fold's verdict is the only thing that can block it.
    answer(transport, 0, {**decide_result("mint-0"), "terminal": False})
    await settled_io(first.io)
    session.apply(approval_resolved("mint-0"))

    outcome = session.apply(
        stage_resolved(
            5,
            CHOICES,
            change={"kind": "policyPersistence", "reason": "disk", "status": "failed"},
        )
    )
    await pump()
    assert len(calls) == 1, "an update the fold ignored must not re-ask the handler"
    assert len(transport.writes) == 1
    await settled_io(outcome.io)


@pytest.mark.asyncio
async def test_a_raising_on_approval_error_observer_still_lets_io_resolve() -> None:
    # The failure observer is a consumer entry point too. If its raise escaped
    # `_report`, it would ride the gather into `SessionApplyOutcome.io` — and
    # since most consumers never await `io`, that is an escaping failure the
    # "io never rejects" contract exists to prevent.
    transport, session, _minted = wired()

    def observer(_failure: ApprovalFailure) -> None:
        raise RuntimeError("observer boom")

    session.on_approval_error(observer)
    # An unoffered choice drives `_report` without needing any wire I/O.
    session.on_approval(lambda _r: ApprovalDecisionInput(choice_id="not-offered"))

    outcome = session.apply(approval_requested())
    await settled_io(outcome.io)  # must RESOLVE — an exception here fails the arm.

    assert len(transport.writes) == 0


@pytest.mark.asyncio
async def test_a_request_redelivered_after_resolved_authors_no_second_decide() -> None:
    # The `ApprovalPending` gate's own splitting arm. A post-resolution
    # redelivery arrives with an ADVANCED `sourceIndex`, so the router's stage
    # latch does NOT cover it — only the fold's verdict stands between the
    # handler and a doomed second decide (no second resolution is coming).
    transport, session, _minted = wired()
    calls = 0

    def handler(_request: Any) -> ApprovalDecisionInput:
        nonlocal calls
        calls += 1
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(first.io)
    session.apply(approval_resolved("mint-0"))

    redelivered = session.apply(
        approval_requested(currentRequirementId={"approvalId": "a-1", "sourceIndex": 1})
    )
    await settled_io(redelivered.io)
    await pump()

    assert calls == 1, "the handler must not be asked about a resolved approval"
    assert len(transport.writes) == 1, "no second approval/decide may reach the wire"


@pytest.mark.asyncio
async def test_a_redelivery_during_an_in_flight_decide_authors_no_second_decide() -> None:
    # The latch-before-first-await guard's own splitting arm: the handler
    # spans a loop yield, and the same stage folds again with NO await in
    # between. A latch moved past the first await lets both frames pass the
    # decided-stages check — two handler calls, two decide frames, the
    # double-decide the protocol forbids.
    transport, session, _minted = wired()
    calls = 0

    async def handler(_request: Any) -> ApprovalDecisionInput:
        nonlocal calls
        calls += 1
        await pump()
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)

    first = session.apply(approval_requested())
    second = session.apply(approval_requested())
    # Asserted BEFORE answering and awaiting the ios: under the latch-slipped
    # mutant a SECOND decide goes out, only the first is answered, and the io
    # gather would wait forever on a reply nobody sends — the arm must fail on
    # the extra WRITE, fast, not on a hang.
    await pump(40)
    assert len(transport.writes) == 1, "one stage authors one decide"
    assert calls == 1, "one stage asks the consumer once"
    answer(transport, 0, decide_result("mint-0"))
    await asyncio.gather(settled_io(first.io), settled_io(second.io))


# ---- review retractions ----------------------

REVIEW_REASON = "pipes a downloaded script into sh"


class HeldWriteDuplex(FakeDuplex):
    """Parks one write until the test frees it, so a later frame really sits
    in the connection's write tail instead of reaching the wire."""

    def __init__(self) -> None:
        super().__init__()
        self._held: asyncio.Event | None = None

    def hold_next_write(self) -> asyncio.Event:
        gate = asyncio.Event()
        self._held = gate
        return gate

    async def write(self, chunk: str) -> None:
        held = self._held
        self._held = None
        if held is not None:
            await held.wait()
        await super().write(chunk)


def approval_reviewing(**overrides: Any) -> Params:
    return {
        "method": "approval/reviewing",
        "params": approval_requested(**overrides)["params"],
    }


def approval_updated(change: Params, view_cursor: str, source_index: int = 0) -> Params:
    return {
        "method": "approval/updated",
        "params": {
            "approvalId": "a-1",
            "availableChoices": CHOICES,
            "change": change,
            "currentRequirementId": {"approvalId": "a-1", "sourceIndex": source_index},
            "sessionId": SESSION,
            "sourceRange": SOURCE,
            "subject": {"kind": "shell", "command": "ls"},
            "viewCursor": view_cursor,
        },
    }


def escalated_release(view_cursor: str, **overrides: Any) -> Params:
    # The judge's release: the same approval, handed back with its reason.
    return approval_requested(
        judgeEscalated=True,
        reviewerReason=REVIEW_REASON,
        viewCursor=view_cursor,
        **overrides,
    )


@pytest.mark.asyncio
async def test_a_review_retraction_drops_the_open_answer_and_the_release_asks_again() -> None:
    transport, session, minted = wired()
    seen: List[Params] = []
    failures: List[ApprovalFailure] = []
    gates: List[asyncio.Event] = []

    async def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        gate = asyncio.Event()
        gates.append(gate)
        index = len(gates) - 1
        await gate.wait()
        return ApprovalDecisionInput(choice_id="allow_once" if index == 0 else "deny")

    session.on_approval_error(failures.append)
    session.on_approval(handler)

    first = session.apply(approval_requested())
    await pump()
    assert len(seen) == 1, "the first handler really started and is still open"

    reviewing = approval_reviewing(viewCursor="v:2")
    assert session.apply(reviewing).fold == ApprovalReviewingNotice(approval_id="a-1")
    assert session.fold.pending_approvals() == [], "the retraction withdraws the card"
    # The start update refreshes nothing, because an update never opens an entry.
    assert session.apply(approval_updated({"kind": "reviewStarted"}, "v:3")).fold == (
        IgnoredStaleFrame("approval/updated", "a-1")
    )
    # Both stale forms carry the opening cursor this client already saw, so
    # neither the notification nor the server request brings the card back.
    assert session.apply(approval_requested()).fold == IgnoredStaleFrame(
        "approval/requested", "a-1"
    )
    session.apply({"method": "approval/request", "params": approval_requested()["params"]})
    await pump()
    assert session.fold.pending_approvals() == []
    assert len(seen) == 1

    release = session.apply(escalated_release("v:4"))
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]
    await pump()
    assert len(seen) == 2, "the same requirement reaches the handler again"
    assert seen[1]["currentRequirementId"] == {"approvalId": "a-1", "sourceIndex": 0}
    assert seen[1]["judgeEscalated"] is True
    assert seen[1]["reviewerReason"] == REVIEW_REASON
    # A repeated reviewing cursor can't take back the released card.
    assert session.apply(reviewing).fold == IgnoredStaleFrame("approval/reviewing", "a-1")
    assert len(session.fold.pending_approvals()) == 1

    gates[1].set()
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "approval/decide"
    assert sent_params(transport, 0)["choiceId"] == "deny", "the decide answers the release"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(release.io)

    gates[0].set()
    await settled_io(first.io)
    await pump()
    assert len(transport.writes) == 1, "the retracted handler sends nothing"
    assert failures == [], "dropping an unsent answer isn't a failure to report"
    assert minted == ["mint-0"]


@pytest.mark.asyncio
async def test_a_stage_update_waiting_on_our_own_ack_does_not_present_a_taken_stage() -> None:
    # The same-chunk wait can span a retraction: the update was read while
    # the card stood, but by the time our ack lands the judge holds the
    # next stage, so only the release may ask about it.
    transport, session, _minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)

    updated = session.apply(
        approval_updated(
            {
                "choiceId": "allow_once",
                "decision": "approved",
                "kind": "stageResolved",
                "requirementId": {"approvalId": "a-1", "sourceIndex": 0},
            },
            "v:2",
            source_index=1,
        )
    )
    assert len(seen) == 1, "the update is waiting on our ack"
    session.apply(
        approval_reviewing(
            currentRequirementId={"approvalId": "a-1", "sourceIndex": 1},
            viewCursor="v:3",
        )
    )
    assert session.fold.pending_approvals() == []

    # The decide was already on the wire, so its receipt still lands.
    answer(
        transport,
        0,
        {"approvalId": "a-1", "commandId": "mint-0", "status": "accepted", "terminal": False},
    )
    await settled_io(first.io)
    # Assert before awaiting the update's io: a regression authors a decide
    # nobody answers, and that io would pend instead of failing cleanly.
    await pump(40)
    assert len(seen) == 1, "the retracted stage isn't presented when the ack lands"
    assert len(transport.writes) == 1
    await settled_io(updated.io)

    release = session.apply(
        escalated_release("v:4", currentRequirementId={"approvalId": "a-1", "sourceIndex": 1})
    )
    await wait_for_writes(transport, 2)
    assert len(seen) == 2, "the release asks about the advanced stage"
    assert seen[1]["currentRequirementId"]["sourceIndex"] == 1
    assert seen[1]["reviewerReason"] == REVIEW_REASON
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(release.io)


@pytest.mark.asyncio
async def test_a_server_request_only_opening_is_retracted_before_its_task_runs() -> None:
    # A resume re-issue skips the fold, so only the router can record this
    # opening; the main journey can't prove that, because the fold already
    # recorded its cursor. The decide coroutine also doesn't start until
    # the loop yields, so a retraction read in between means the handler
    # never sees the card at all. This change reverses what this arm used to
    # assert about the notification: it called v:3 stale in either form and
    # waited for a distinct release, which is exactly how an inverted
    # release stranded the card. The retraction still takes the opening
    # back, and the ordered stream's own v:3 restores it.
    transport, session, _minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="deny")

    session.on_approval(handler)
    first = session.apply(
        {"method": "approval/request", "params": escalated_release("v:3")["params"]}
    )
    assert session.fold.pending_approvals() == [], "the server request lists nothing"
    session.apply(approval_reviewing(viewCursor="v:2"))
    await pump()
    assert seen == [], "the retracted card never reached the handler"
    assert transport.writes == []
    await settled_io(first.io)

    session.apply({"method": "approval/request", "params": escalated_release("v:3")["params"]})
    await pump()
    assert seen == [], "a request repeat can't restore its own opening"

    release = session.apply(escalated_release("v:3"))
    assert isinstance(release.fold, ApprovalPending), "the notification restores v:3"
    await wait_for_writes(transport, 1)
    assert len(seen) == 1, "the restored opening asks once"
    assert seen[0]["judgeEscalated"] is True
    assert seen[0]["reviewerReason"] == REVIEW_REASON
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(release.io)


@pytest.mark.asyncio
async def test_a_live_held_card_asks_once_and_a_terminal_ack_closes_later_presentations() -> None:
    # Reviewing first, with no prior request, is today's live-held path: it
    # needs no special case, and the release still asks exactly once.
    transport, session, _minted = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    assert session.apply(approval_reviewing(viewCursor="v:1")).fold == (
        ApprovalReviewingNotice(approval_id="a-1")
    )
    assert session.fold.pending_approvals() == []
    assert session.apply(approval_updated({"kind": "reviewStarted"}, "v:2")).fold == (
        IgnoredStaleFrame("approval/updated", "a-1")
    )
    release = session.apply(escalated_release("v:3"))
    await wait_for_writes(transport, 1)
    assert len(seen) == 1, "the release asks exactly once"
    assert seen[0]["reviewerReason"] == REVIEW_REASON
    answer(transport, 0, decide_result("mint-0"))  # terminal: true
    await settled_io(release.io)

    # The ack can land while a gap fill is walking, so the page can then
    # fold a reviewing/release pair this client hadn't seen, ahead of the
    # resolution. The fold doesn't know the ack, so the card withdraws and
    # re-lists — but a new generation mustn't walk past the terminal
    # record and ask about an approval the host already closed.
    assert session.apply(approval_reviewing(viewCursor="v:4")).fold == (
        ApprovalReviewingNotice(approval_id="a-1")
    )
    assert session.fold.pending_approvals() == []
    paged = session.apply(escalated_release("v:5"))
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]
    # Assert before awaiting its io, since a regression's decide pends.
    await pump(40)
    assert len(seen) == 1, "the paged release doesn't ask again"
    assert len(transport.writes) == 1
    await settled_io(paged.io)

    session.apply(approval_resolved("mint-0", view_cursor="v:6"))
    assert session.fold.pending_approvals() == []
    assert session.apply(approval_reviewing(viewCursor="v:7")).fold == IgnoredStaleFrame(
        "approval/reviewing", "a-1"
    )
    assert session.apply(approval_requested(viewCursor="v:8")).fold == IgnoredStaleFrame(
        "approval/requested", "a-1"
    )
    session.apply(
        {"method": "approval/request", "params": approval_requested(viewCursor="v:9")["params"]}
    )
    await pump()
    assert session.fold.pending_approvals() == []
    assert len(seen) == 1, "nothing after the resolution asks"
    assert len(transport.writes) == 1


@pytest.mark.asyncio
async def test_a_bare_review_started_update_leaves_the_presented_card_where_it_is() -> None:
    # The old-server control: only `approval/reviewing` retracts, because a
    # bare start doesn't know whether anything was withheld, and the open
    # answer must still land.
    transport, session, _minted = wired()
    seen: List[Params] = []
    gate = asyncio.Event()

    async def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        await gate.wait()
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    first = session.apply(approval_requested())
    await pump()
    assert len(seen) == 1

    updated = session.apply(approval_updated({"kind": "reviewStarted"}, "v:2"))
    assert isinstance(updated.fold, ApprovalPending), "the bare start refreshes, not retracts"
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]
    await pump()
    assert len(seen) == 1, "the same stage isn't asked twice"

    gate.set()
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "allow_once"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(first.io)


@pytest.mark.asyncio
async def test_a_release_with_no_reason_asks_again_and_a_retracted_handler_that_raises_reports_nothing() -> None:
    # A failure, a timeout, a blank escalation and an approved decision that
    # wasn't applied all release with no reason, so the second ask can't
    # depend on one. The overtaken handler's raise is the twin of its dropped
    # answer: its question no longer exists.
    transport, session, _minted = wired()
    seen: List[Params] = []
    failures: List[ApprovalFailure] = []
    gates: List[asyncio.Event] = []

    async def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        gate = asyncio.Event()
        gates.append(gate)
        index = len(gates) - 1
        await gate.wait()
        if index == 0:
            raise RuntimeError("the consumer gave up on a card that was taken back")
        return ApprovalDecisionInput(choice_id="deny")

    session.on_approval_error(failures.append)
    session.on_approval(handler)
    first = session.apply(approval_requested())
    await pump()
    assert len(seen) == 1, "the first handler really started"
    session.apply(approval_reviewing(viewCursor="v:2"))

    release = session.apply(approval_requested(judgeEscalated=True, viewCursor="v:3"))
    await pump()
    assert len(seen) == 2, "the release asks again without a reason"
    assert seen[1]["judgeEscalated"] is True
    assert "reviewerReason" not in seen[1]
    gates[1].set()
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(release.io)

    gates[0].set()
    await settled_io(first.io)
    await pump()
    assert len(transport.writes) == 1
    assert failures == [], "a raise for a retracted question isn't a failure to report"


@pytest.mark.asyncio
async def test_a_cursor_less_opening_presents_and_a_cursor_less_reviewing_cant_retract_it() -> None:
    # Routing doesn't require a cursor, so both frames are reachable. The
    # opening can't be proven stale and passes unrecorded; the reviewing
    # frame can't be told from its own repeat, so the ledger rejects it.
    transport, session, _minted = wired()
    seen: List[Params] = []
    gate = asyncio.Event()

    async def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        await gate.wait()
        return ApprovalDecisionInput(choice_id="allow_once")

    session.on_approval(handler)
    opening = approval_requested()
    del opening["params"]["viewCursor"]
    first = session.apply(opening)
    assert isinstance(first.fold, ApprovalPending)
    await pump()
    assert len(seen) == 1, "the cursor-less opening still asks"

    reviewing = approval_reviewing()
    del reviewing["params"]["viewCursor"]
    assert session.apply(reviewing).fold == IgnoredStaleFrame("approval/reviewing", "a-1")
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]

    gate.set()
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "allow_once"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(first.io)


@pytest.mark.asyncio
async def test_a_server_request_only_opening_nobody_answered_is_taken_back() -> None:
    # The TypeScript twin's other half: the router records the opening before
    # the handler check, so an opening that arrived with no handler registered
    # is still one a retraction can take back. This change reverses the
    # notification's verdict here too, for the reason the arm above gives:
    # the stream's own v:3 restores the opening instead of reading as stale.
    transport, session, _minted = wired()
    session.apply({"method": "approval/request", "params": escalated_release("v:3")["params"]})
    assert session.fold.pending_approvals() == [], "the server request lists nothing"
    session.apply(approval_reviewing(viewCursor="v:2"))

    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="deny")

    session.on_approval(handler)
    session.apply({"method": "approval/request", "params": escalated_release("v:3")["params"]})
    await pump()
    assert seen == [], "a request repeat can't restore its own opening"
    assert transport.writes == []

    release = session.apply(escalated_release("v:3"))
    assert isinstance(release.fold, ApprovalPending), "the notification restores v:3"
    await wait_for_writes(transport, 1)
    assert len(seen) == 1, "the restored opening asks once"
    assert seen[0]["judgeEscalated"] is True
    assert seen[0]["reviewerReason"] == REVIEW_REASON
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(release.io)


@pytest.mark.asyncio
async def test_a_release_claimed_on_the_wire_sends_nothing_once_our_decide_closes_it() -> None:
    # The server emitted the reviewing/release pair before our decide reached
    # it. This change makes the release wait for that decide the way a stage
    # update already did, since the ack may settle the very stage it would
    # ask about, so a `terminal: true` ack means no second ask at all. This
    # reverses the arm's old timing on purpose; its promise, no second
    # decide for a closed approval, only gets stronger.
    transport, session, _minted = wired()
    seen: List[Params] = []
    failures: List[ApprovalFailure] = []
    gate = asyncio.Event()

    async def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        if len(seen) == 1:
            return ApprovalDecisionInput(choice_id="allow_once")
        await gate.wait()
        return ApprovalDecisionInput(choice_id="deny")

    session.on_approval_error(failures.append)
    session.on_approval(handler)
    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)

    session.apply(approval_reviewing(viewCursor="v:2"))
    release = session.apply(escalated_release("v:3"))
    await pump()
    assert len(seen) == 1, "the release waits for the decide on the wire"

    answer(transport, 0, decide_result("mint-0"))  # terminal: true
    await settled_io(first.io)
    gate.set()
    # Assert before awaiting the release's io: a regression authors a decide
    # nobody answers, and that io would pend instead of failing cleanly.
    await pump(40)
    assert len(transport.writes) == 1, "the closed approval gets no second decide"
    assert failures == [], "dropping the overtaken answer isn't a failure"
    await settled_io(release.io)


@pytest.mark.asyncio
async def test_a_decide_queued_behind_another_write_doesnt_go_out_after_a_retraction() -> None:
    # Currency checked only when the handler settles isn't enough: the
    # decide can sit in the write tail behind a slow frame while the review
    # takes the card back, and the tail must drop it when it gets there.
    transport = HeldWriteDuplex()
    connection, session, minted = wired_connection(transport)
    failures: List[ApprovalFailure] = []
    asked: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        asked.append(dict(request))
        return ApprovalDecisionInput(
            choice_id="allow_once" if len(asked) == 1 else "deny"
        )

    session.on_approval_error(failures.append)
    session.on_approval(handler)

    gate = transport.hold_next_write()
    connection.notify("test/blocker")
    await pump()
    first = session.apply(approval_requested())
    await pump()
    assert transport.writes == [], "the decide is queued behind the held write"
    assert minted == ["mint-0"], "the command was built, so only the tail can drop it"

    session.apply(approval_reviewing(viewCursor="v:2"))
    gate.set()
    # Assert before awaiting the first io: a regression writes a decide
    # nobody answers, and that io would pend instead of failing.
    await pump(40)
    assert len(transport.writes) == 1, "only the blocker reaches the wire"
    assert sent_frame(transport, 0)["method"] == "test/blocker"
    assert failures == [], "a queued drop isn't a submit failure"
    await settled_io(first.io)
    await connection.flush()

    # The drop doesn't wedge or finish the connection: the release still
    # asks again, and its answer goes out.
    release = session.apply(escalated_release("v:3"))
    await wait_for_writes(transport, 2)
    assert sent_params(transport, 1)["choiceId"] == "deny"
    assert sent_params(transport, 1)["commandId"] == "mint-1"
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(release.io)


@pytest.mark.asyncio
async def test_a_nothing_admitted_retry_in_the_write_tail_doesnt_go_out_after_a_retraction(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The host admitted nothing on the first attempt, so the same-id retry
    # is a fresh submission rather than a frame already on the wire. The
    # retraction lands after that retry has joined the tail, which is later
    # than any check that only runs when the backoff ends. The backoff parks
    # on an event, so no arm sleeps.
    parked: List[asyncio.Event] = []

    async def backoff(_attempt: int, _error: Any) -> None:
        wait = asyncio.Event()
        parked.append(wait)
        await wait.wait()

    monkeypatch.setattr(connection_module, "_default_retry_delay", backoff)
    transport = HeldWriteDuplex()
    connection, session, _minted = wired_connection(transport)
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(lambda _r: ApprovalDecisionInput(choice_id="allow_once"))

    first = session.apply(approval_requested())
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "approval/decide"

    gate = transport.hold_next_write()
    connection.notify("test/blocker")
    await pump()
    answer_error(
        transport,
        0,
        {
            "code": -32031,
            "message": "full",
            "data": {"kind": "backpressured", "capacity": 4},
        },
    )
    await pump()
    assert len(parked) == 1, "the retry waits out its backoff first"
    parked[0].set()
    await pump()
    assert len(transport.writes) == 1, "the retry is queued behind the held write"

    session.apply(approval_reviewing(viewCursor="v:2"))
    gate.set()
    await pump(40)
    assert len(transport.writes) == 2, "the retry never follows the blocker out"
    assert sent_frame(transport, 1)["method"] == "test/blocker"
    assert failures == [], "dropping a retracted retry isn't a submit failure"
    await settled_io(first.io)


@pytest.mark.asyncio
async def test_another_approvals_queued_decide_still_goes_out_behind_a_dropped_one() -> None:
    # The control for the queued drop: currency belongs to one approval, so
    # a retraction mustn't take a neighbour's answer with it, and dropping
    # a frame mustn't wedge the tail the neighbour is waiting in.
    transport = HeldWriteDuplex()
    connection, session, _minted = wired_connection(transport)
    failures: List[ApprovalFailure] = []
    session.on_approval_error(failures.append)
    session.on_approval(
        lambda request: ApprovalDecisionInput(
            choice_id="allow_once" if request["approvalId"] == "a-1" else "deny"
        )
    )

    gate = transport.hold_next_write()
    connection.notify("test/blocker")
    await pump()
    first = session.apply(approval_requested())
    second = session.apply(approval_requested(approvalId="a-2", viewCursor="v:2"))
    await pump()
    assert transport.writes == [], "both decides are queued behind the held write"

    session.apply(approval_reviewing(viewCursor="v:3"))
    gate.set()
    await wait_for_writes(transport, 2)
    await pump(40)
    assert len(transport.writes) == 2, "the blocker and the neighbour go out, nothing else"
    assert sent_frame(transport, 0)["method"] == "test/blocker"
    assert sent_frame(transport, 1)["method"] == "approval/decide"
    assert sent_params(transport, 1)["approvalId"] == "a-2"
    assert sent_params(transport, 1)["choiceId"] == "deny"
    assert failures == []
    answer(transport, 1, decide_result("mint-1", "a-2"))
    await settled_io(first.io)
    await settled_io(second.io)


@pytest.mark.asyncio
async def test_a_retraction_leaves_a_second_pending_approval_and_its_open_handler_alone() -> None:
    # Every other retraction arm uses one approval, so a ledger, currency
    # check or pending delete keyed by session would pass them all while
    # quietly dropping the answer to a card nobody took back.
    transport, session, _minted = wired()
    failures: List[ApprovalFailure] = []
    gates: dict[str, asyncio.Event] = {}

    async def handler(request: Any) -> ApprovalDecisionInput:
        gate = asyncio.Event()
        gates[str(request["approvalId"])] = gate
        await gate.wait()
        return ApprovalDecisionInput(
            choice_id="allow_once" if request["approvalId"] == "a-1" else "deny"
        )

    session.on_approval_error(failures.append)
    session.on_approval(handler)

    first = session.apply(approval_requested())
    second = session.apply(approval_requested(approvalId="a-2", viewCursor="v:2"))
    await pump()
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1", "a-2"], (
        "both handlers are still open"
    )

    session.apply(approval_reviewing(viewCursor="v:3"))
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-2"], (
        "only the reviewed card leaves the pending set"
    )

    gates["a-2"].set()
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "approval/decide"
    assert sent_params(transport, 0)["approvalId"] == "a-2"
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0", "a-2"))
    await settled_io(second.io)

    gates["a-1"].set()
    await settled_io(first.io)
    await pump()
    assert len(transport.writes) == 1, "the retracted handler still sends nothing"
    assert failures == []


# ---- the transcript arms ----------------------


def _transcript_lines(scenario: str) -> List[tuple[str, Params]]:
    lines: List[tuple[str, Params]] = []
    path = TRANSCRIPTS / scenario / "transcript.ndjson"
    for raw in path.read_text(encoding="utf-8").splitlines():
        if not raw:
            continue
        record = json.loads(raw)
        lines.append((str(record["dir"]), dict(json.loads(record["raw"]))))
    return lines


def _normalized_param_keys(scenario: str) -> List[str]:
    manifest = json.loads(
        (TRANSCRIPTS / scenario / "manifest.json").read_text(encoding="utf-8")
    )
    keys = [
        entry[len("params.") :]
        for entry in manifest["normalize"]
        if isinstance(entry, str) and entry.startswith("params.")
    ]
    assert "commandId" in keys, "sanity: the mint is per-run"
    return keys


def _strip(params: Params, normalized: List[str]) -> Params:
    return {key: value for key, value in params.items() if key not in normalized}


@pytest.mark.asyncio
async def test_the_approval_round_trip_transcript_drives_the_recorded_decide_back_out() -> None:
    # The charter names the transcripts as the vehicle, and hand-built params
    # are exactly the drift the transcript guards against. Fold the recorded
    # `approval/requested`, decide with the recorded choice, and require the
    # outbound `approval/decide` to match the recorded frame modulo the
    # manifest's normalize list — READ from manifest.json, never hand-copied.
    lines = _transcript_lines("approval-round-trip")
    normalized = _normalized_param_keys("approval-round-trip")
    requested = next(
        frame_
        for direction, frame_ in lines
        if direction == "server" and frame_.get("method") == "approval/requested"
    )
    recorded_decide = next(
        frame_
        for direction, frame_ in lines
        if direction == "client" and frame_.get("method") == "approval/decide"
    )
    requested_params = dict(requested["params"])
    recorded_params = dict(recorded_decide["params"])

    transport = FakeDuplex()
    connection = Connection(transport)
    session: Session[str] = Session(
        str(requested_params["sessionId"]),
        read_session_durability({"sessionDurability": "durable"}),
        connection=connection,
    )
    session.on_approval(
        lambda _r: ApprovalDecisionInput(choice_id=str(recorded_params["choiceId"]))
    )

    outcome = session.apply({"method": "approval/requested", "params": requested_params})
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "approval/decide"
    sent = sent_params(transport, 0)
    command_id = sent["commandId"]
    assert isinstance(command_id, str) and command_id
    assert _strip(sent, normalized) == _strip(recorded_params, normalized)

    answer(
        transport,
        0,
        {
            "approvalId": recorded_params["approvalId"],
            "commandId": command_id,
            "status": "accepted",
            "terminal": True,
        },
    )
    await settled_io(outcome.io)


@pytest.mark.asyncio
async def test_the_transcripts_recorded_request_read_with_the_resume_reply_drives_the_decide() -> None:
    # The server-request half over the same transcript: the recorded
    # `approval/request` has to pass the routing guard, or a resume hangs
    # while every hand-built arm still passes.
    lines = _transcript_lines("approval-round-trip")
    normalized = _normalized_param_keys("approval-round-trip")
    request = next(
        frame_
        for direction, frame_ in lines
        if direction == "server" and frame_.get("method") == "approval/request"
    )
    recorded_decide = next(
        frame_
        for direction, frame_ in lines
        if direction == "client" and frame_.get("method") == "approval/decide"
    )
    session_id = str(request["params"]["sessionId"])
    recorded_params = dict(recorded_decide["params"])

    transport = FakeDuplex()
    client: MuseClient[Any] = MuseClient(
        Connection(transport),
        MuseClientOptions(
            durability=read_session_durability({"sessionDurability": "durable"})
        ),
    )

    async def handler(_request: Params) -> ApprovalDecisionInput:
        return ApprovalDecisionInput(choice_id=str(recorded_params["choiceId"]))

    pending = asyncio.ensure_future(
        client.resume_session(ResumeSessionOptions(session_id=session_id, on_approval=handler))
    )
    await wait_for_writes(transport, 1)
    transport.chunks.push(
        frame(
            {
                "jsonrpc": "2.0",
                "id": sent_frame(transport, 0)["id"],
                "result": {
                    "session": {"sessionId": session_id, "status": "idle"},
                    "history": {"mode": "none", "items": []},
                    "pendingRequests": [],
                    "viewCursor": "v:resume",
                },
            }
        )
        + frame(request)
    )
    await pending
    await wait_for_writes(transport, 3)

    sent = [json.loads(line) for line in transport.writes]
    assert any(
        out.get("id") == request["id"] and out.get("result") == {} for out in sent
    ), "the recorded request gets the {} receipt"
    decide = next(
        (out for out in sent if out.get("method") == "approval/decide"), None
    )
    assert decide is not None, "the recorded request reached the resume handler"
    assert _strip(decide["params"], normalized) == _strip(recorded_params, normalized)
    await client.close()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("scenario", "decide_method"),
    [
        ("userinput-answer-round-trip", "userInput/answer"),
        ("userinput-cancel-round-trip", "userInput/cancel"),
    ],
)
async def test_the_user_input_transcripts_drive_the_recorded_decision_back_out(
    scenario: str, decide_method: str
) -> None:
    # The rule's user-input half, at TS parity: `userInput/request` is a
    # SERVER REQUEST answered `{}` (the dialog IN), the decision travels
    # separately as the recorded command (the dialog OUT), and the view
    # stream's `userInput/settled` is the authoritative settlement the fold
    # reports. The facade adds no second router here — the TS facade answers
    # through `Connection.command` and the fold's pending/settled surfaces,
    # and a Python-only handler type would be a drift surface with no oracle.
    lines = _transcript_lines(scenario)
    normalized = _normalized_param_keys(scenario)
    request = next(
        frame_
        for direction, frame_ in lines
        if direction == "server" and frame_.get("method") == "userInput/request"
    )
    recorded_decision = next(
        frame_
        for direction, frame_ in lines
        if direction == "client" and frame_.get("method") == decide_method
    )
    recorded_ack = next(
        frame_
        for direction, frame_ in lines
        if direction == "server"
        and frame_.get("id") == recorded_decision.get("id")
        and "result" in frame_
    )
    settled = next(
        frame_
        for direction, frame_ in lines
        if direction == "server" and frame_.get("method") == "userInput/settled"
    )
    request_params = dict(request["params"])
    session_id = str(request_params["sessionId"])

    transport = FakeDuplex()
    connection = Connection(transport)
    session: Session[str] = Session(
        session_id,
        read_session_durability({"sessionDurability": "durable"}),
        connection=connection,
    )

    # The dialog IN: the server request reaches the registered handler with
    # the recorded params, and is answered `{}` on its own id.
    asked: List[Params] = []

    async def on_request(frame_: Params) -> Params:
        asked.append(dict(frame_.get("params", {})))
        return {}

    connection.on_server_request(on_request)
    transport.chunks.push(
        json.dumps(request, ensure_ascii=False) + "\n"
    )
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0) == {
        "jsonrpc": "2.0",
        "id": request["id"],
        "result": {},
    }
    assert asked == [request_params]
    # The prompt is a pending dialog from the fold's point of view: the
    # re-issue notification carries the same params.
    session.apply({"method": "userInput/requested", "params": request_params})
    assert [
        p["userInputId"] for p in session.fold.pending_user_inputs()
    ] == [request_params["userInputId"]]

    # The dialog OUT: the recorded decision, replayed through the public
    # command surface, reaches the wire byte-equal modulo the normalize list.
    decision_params = _strip(dict(recorded_decision["params"]), ["commandId"])
    pending = connection.command(decide_method, decision_params)
    await wait_for_writes(transport, 2)
    sent = sent_params(transport, 1)
    assert _strip(sent, normalized) == _strip(dict(recorded_decision["params"]), normalized)
    answer(
        transport,
        1,
        {**dict(recorded_ack["result"]), "commandId": sent["commandId"]},
    )
    ack = await pending
    assert ack["status"] == "accepted"
    assert ack["userInputId"] == request_params["userInputId"]

    # The authoritative settlement is the view stream's, never the ack.
    session.apply({"method": "userInput/settled", "params": dict(settled["params"])})
    assert session.fold.pending_user_inputs() == []
    assert [
        p["userInputId"] for p in session.fold.settled_user_inputs()
    ] == [request_params["userInputId"]]
