"""A reserved ``approval/request`` can overtake the view frames that opened
it, so a release can arrive before its own ``approval/reviewing``.

Cursor equality alone can't tell that inverted release from a genuine
retraction, but the ordered view stream can once ``approval/requested``
arrives. The ledger therefore retracts an opening that came only from the
server request provisionally: the card comes down and the generation bumps
either way, and the notification for that same cursor restores it. A
genuinely retracted card never gets that notification, because its requested
frame drained before the subscription existed.

Port of ``clients/sdk-ts/test/facade-approval-provisional.test.ts``, with one
Python-only arm for the scheduling this SDK has and TypeScript doesn't. The
connection runs a server request as its own task while it routes
notifications synchronously, so every arm pumps the loop and asserts the
handler really opened before the next frame goes in. Nothing here depends on
which task the loop happens to run first.
"""

from __future__ import annotations

import asyncio
from typing import Any, List

import pytest

from muse_code import Session, read_session_durability
from muse_code.connection import Connection
from muse_code.facade import ApprovalDecisionInput, ApprovalFailure
from muse_code.facade.session import SessionGapBuffered
from muse_code.fold import ApprovalPending, ApprovalReviewingNotice, IgnoredStaleFrame

from helpers_connection import (
    FakeDuplex,
    answer,
    answer_error,
    pump,
    sent_frame,
    sent_params,
    settled_io,
    wait_for_writes,
)

Params = dict[str, Any]

SESSION = "s-1"
REASON = "pipes a downloaded script into sh"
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


def requested(**overrides: Any) -> Params:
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


def release(view_cursor: str, **overrides: Any) -> Params:
    # The judge's release: the same approval, handed back with its reason.
    return requested(
        judgeEscalated=True, reviewerReason=REASON, viewCursor=view_cursor, **overrides
    )


def reviewing(**overrides: Any) -> Params:
    return {"method": "approval/reviewing", "params": requested(**overrides)["params"]}


def server_request(frame: Params) -> Params:
    # The server request carrying the same params as its notification twin.
    return {"method": "approval/request", "params": frame["params"]}


def updated(kind: str, view_cursor: str, source_index: int = 0) -> Params:
    change: Params = (
        {
            "choiceId": "allow_once",
            "decision": "approved",
            "kind": kind,
            "requirementId": {"approvalId": "a-1", "sourceIndex": 0},
        }
        if kind == "stageResolved"
        else {"kind": kind}
    )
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


def resolved(view_cursor: str) -> Params:
    return {
        "method": "approval/resolved",
        "params": {
            "approvalId": "a-1",
            "decidedByCommandId": "mint-0",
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


def wired() -> tuple[FakeDuplex, "Session[str]"]:
    transport = FakeDuplex()
    minted: List[str] = []

    def mint() -> str:
        minted.append(f"mint-{len(minted)}")
        return minted[-1]

    session: Session[str] = Session(
        SESSION,
        read_session_durability({"sessionDurability": "durable"}),
        connection=Connection(transport, mint_command_id=mint),
    )
    return transport, session


class Gated:
    """A handler that parks every ask until the test answers it by index."""

    def __init__(self, session: "Session[str]") -> None:
        self.seen: List[Params] = []
        self.failures: List[ApprovalFailure] = []
        self._gates: List[asyncio.Future[str]] = []
        session.on_approval_error(self.failures.append)
        session.on_approval(self._handler)

    async def _handler(self, request: Any) -> ApprovalDecisionInput:
        self.seen.append(dict(request))
        gate: asyncio.Future[str] = asyncio.get_running_loop().create_future()
        self._gates.append(gate)
        return ApprovalDecisionInput(choice_id=await gate)

    def answer(self, index: int, choice_id: str) -> None:
        assert index < len(self._gates), f"ask {index} is open"
        self._gates[index].set_result(choice_id)


def decide_result(command_id: str, terminal: bool = True) -> Params:
    return {
        "approvalId": "a-1",
        "commandId": command_id,
        "status": "accepted",
        "terminal": terminal,
    }


@pytest.mark.asyncio
async def test_the_requested_notification_restores_a_release_the_request_delivered_first() -> None:
    # The live race in the wire's own order: the release's approval/request
    # at v:7 overtakes the backlog holding reviewing v:5, the completion v:6
    # and requested v:7. The dialog still comes down on the reviewing frame,
    # because at that moment the client can't yet tell this from a genuine
    # retraction, and an answer given in the window decides nothing.
    transport, session = wired()
    gated = Gated(session)

    first = session.apply(server_request(release("v:7")))
    await pump()
    assert len(gated.seen) == 1, "the overtaking request really asked first"
    assert session.fold.pending_approvals() == [], "a server request lists nothing"

    review = reviewing(viewCursor="v:5")
    assert session.apply(review).fold == ApprovalReviewingNotice(approval_id="a-1")
    assert session.apply(updated("reviewCompleted", "v:6")).fold == IgnoredStaleFrame(
        "approval/updated", "a-1"
    )
    # A request repeat can't restore its own opening: only the ordered
    # stream settles which side of the review this cursor sits on.
    session.apply(server_request(release("v:7")))
    await pump()
    assert len(gated.seen) == 1, "the request repeat asks nothing in the window"

    gated.answer(0, "allow_once")
    await settled_io(first.io)
    assert transport.writes == [], "the window's answer sends nothing"

    restored = session.apply(release("v:7"))
    assert isinstance(restored.fold, ApprovalPending), "stream order restores the opening"
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]
    await pump()
    assert len(gated.seen) == 2, "the restored card reaches the handler again"
    assert gated.seen[1]["viewCursor"] == "v:7"
    assert gated.seen[1]["reviewerReason"] == REASON

    gated.answer(1, "deny")
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "approval/decide"
    assert sent_params(transport, 0)["choiceId"] == "deny", "only the restored ask decides"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(restored.io)
    assert gated.failures == [], "dropping the window's answer isn't a failure"


@pytest.mark.asyncio
async def test_all_three_frames_before_a_yield_still_ask_exactly_once() -> None:
    # Python's own asymmetry, driven rather than hoped for. A decide task
    # here doesn't start until the loop yields, so a card that arrives in one
    # chunk survives today by accident of scheduling. Applying the request,
    # the reviewing frame and the notification with no yield between them
    # fixes that order: the first task finds its generation gone and never
    # asks, and the restored card asks once.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(release("v:7")))
    session.apply(reviewing(viewCursor="v:5"))
    restored = session.apply(release("v:7"))
    assert isinstance(restored.fold, ApprovalPending)
    await pump(40)
    assert len(gated.seen) == 1, "the stale task asks nobody and the restore asks once"
    assert gated.seen[0]["viewCursor"] == "v:7"

    gated.answer(0, "deny")
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(restored.io)


@pytest.mark.asyncio
async def test_a_genuine_retraction_stays_retracted_until_the_distinct_release() -> None:
    # The control the fix must not break. A restored card often arrives only
    # as a re-issued request, and the reviewing frame after it is the judge
    # really taking it back. Its requested frame drained before the
    # subscription existed, so no notification ever restores v:1.
    transport, session = wired()
    gated = Gated(session)

    first = session.apply(server_request(requested()))
    await pump()
    assert len(gated.seen) == 1
    assert session.apply(reviewing(viewCursor="v:2")).fold == ApprovalReviewingNotice(
        approval_id="a-1"
    )
    session.apply(server_request(requested()))
    await pump()
    assert len(gated.seen) == 1, "a request repeat doesn't bring the card back"
    assert session.fold.pending_approvals() == [], "the card stays down through the review"

    released = session.apply(release("v:3"))
    assert isinstance(released.fold, ApprovalPending)
    await pump()
    assert len(gated.seen) == 2, "the distinct release asks again"
    assert gated.seen[1]["reviewerReason"] == REASON
    gated.answer(1, "deny")
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(released.io)

    gated.answer(0, "allow_once")
    await settled_io(first.io)
    await pump()
    assert len(transport.writes) == 1, "the retracted handler sends nothing"


@pytest.mark.asyncio
async def test_a_second_review_retracts_a_restored_opening_for_good() -> None:
    # Two cycles, with both kinds of opening live at once. When the second
    # reviewing frame lands, v:7 is view-seen and v:12 came only from a
    # server request, so the partition has to be per opening: v:7 must never
    # come back, and v:12 must.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(release("v:7")))
    await pump()
    session.apply(reviewing(viewCursor="v:5"))
    session.apply(release("v:7"))
    await pump()
    assert len(gated.seen) == 2, "the first restore asks again"

    # The next release's request overtakes its review too. The stage latch
    # keeps it from asking beside the restored card, but the ledger still
    # has to remember where its opening came from.
    session.apply(server_request(release("v:12")))
    await pump()
    assert len(gated.seen) == 2, "one stage asks once per presentation"
    assert session.apply(reviewing(viewCursor="v:10")).fold == ApprovalReviewingNotice(
        approval_id="a-1"
    )
    assert session.fold.pending_approvals() == []
    assert session.apply(release("v:7")).fold == IgnoredStaleFrame("approval/requested", "a-1")

    restored = session.apply(release("v:12"))
    assert isinstance(restored.fold, ApprovalPending), "the request-only opening restores"
    await pump()
    assert len(gated.seen) == 3
    assert gated.seen[2]["viewCursor"] == "v:12"
    gated.answer(2, "deny")
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(restored.io)

    gated.answer(0, "allow_once")
    gated.answer(1, "allow_once")
    await pump(40)
    assert len(transport.writes) == 1, "neither earlier presentation decides"


@pytest.mark.asyncio
async def test_a_stage_reask_keeps_the_restored_cursor_and_gets_its_own_decision() -> None:
    # The pending projection advances the requirement in place and keeps the
    # opening cursor, so the stage re-ask for stage 1 carries v:7 again. A
    # restore that left v:7 retracted would strand the second stage instead.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(release("v:7")))
    await pump()
    session.apply(reviewing(viewCursor="v:5"))
    session.apply(release("v:7"))
    await pump()
    assert len(gated.seen) == 2
    gated.answer(1, "allow_once")
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0", terminal=False))
    await pump(40)

    reasked = session.apply(
        server_request(
            release("v:7", currentRequirementId={"approvalId": "a-1", "sourceIndex": 1})
        )
    )
    await pump()
    assert len(gated.seen) == 3, "the re-ask at the same cursor asks about stage 1"
    assert gated.seen[2]["currentRequirementId"]["sourceIndex"] == 1
    # The stage update carries the same stage through the notification
    # plane, and the latch keeps it from asking a second time.
    session.apply(updated("stageResolved", "v:8", source_index=1))
    await pump(40)
    assert len(gated.seen) == 3

    gated.answer(2, "deny")
    await wait_for_writes(transport, 2)
    assert sent_params(transport, 1)["requirementId"] == {"approvalId": "a-1", "sourceIndex": 1}
    assert sent_params(transport, 1)["choiceId"] == "deny"
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(reasked.io)
    gated.answer(0, "allow_once")
    await pump(40)
    assert len(transport.writes) == 2


@pytest.mark.asyncio
async def test_an_approval_closed_during_the_window_isnt_asked_about_again() -> None:
    # The first handler can answer fast enough that its decide reaches the
    # host and closes the approval before the backlog drains. The fold
    # doesn't know the ack, so the restore re-lists the card the way a paged
    # release already does, but the router must not ask about it.
    transport, session = wired()
    seen: List[Params] = []

    def handler(request: Any) -> ApprovalDecisionInput:
        seen.append(dict(request))
        return ApprovalDecisionInput(choice_id="deny")

    session.on_approval(handler)
    first = session.apply(server_request(release("v:7")))
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0"))  # terminal: true
    await settled_io(first.io)

    session.apply(reviewing(viewCursor="v:5"))
    restored = session.apply(release("v:7"))
    assert isinstance(restored.fold, ApprovalPending), "the fold restores what it can't know closed"
    # Assert before awaiting its io, since a regression's decide pends.
    await pump(40)
    assert len(seen) == 1, "the closed approval doesn't ask again"
    assert len(transport.writes) == 1
    await settled_io(restored.io)

    session.apply(resolved("v:8"))
    assert session.fold.pending_approvals() == []
    assert session.apply(release("v:7")).fold == IgnoredStaleFrame("approval/requested", "a-1")


@pytest.mark.asyncio
async def test_a_settlement_before_the_notification_keeps_a_provisional_opening_settled() -> None:
    # The provisional set sits behind the fold's resolved guard, not beside
    # it. Whatever order a hand-fed page uses, a settled approval has no
    # second resolution coming and must not pend again.
    transport, session = wired()
    gated = Gated(session)

    first = session.apply(server_request(release("v:7")))
    await pump()
    session.apply(reviewing(viewCursor="v:5"))
    session.apply(resolved("v:8"))
    assert session.apply(release("v:7")).fold == IgnoredStaleFrame("approval/requested", "a-1")
    session.apply(server_request(release("v:7")))
    await pump()
    assert len(gated.seen) == 1
    assert session.fold.pending_approvals() == []

    gated.answer(0, "allow_once")
    await settled_io(first.io)
    assert transport.writes == []


@pytest.mark.asyncio
async def test_a_child_approval_restores_on_the_parent_with_its_origin_intact() -> None:
    # A child's frames project onto the parent's subscription with the
    # parent's session id and the child's cursor. The ledger compares
    # cursors only for equality and the queue stays in enqueue order, so the
    # child's stream settles the question the same way the parent's does.
    transport, session = wired()
    gated = Gated(session)
    origin = {"childRunId": "run-9", "childSessionId": "s-child", "subagentId": "sub-1"}

    session.apply(server_request(release("v:s-child:7", subagentOrigin=origin)))
    await pump()
    assert len(gated.seen) == 1
    session.apply(reviewing(viewCursor="v:s-child:5", subagentOrigin=origin))
    restored = session.apply(release("v:s-child:7", subagentOrigin=origin))
    assert isinstance(restored.fold, ApprovalPending)
    await pump()
    assert len(gated.seen) == 2
    assert gated.seen[1]["subagentOrigin"] == origin

    gated.answer(1, "deny")
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["sessionId"] == SESSION, "the parent decides it"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(restored.io)
    gated.answer(0, "allow_once")
    await pump(40)
    assert len(transport.writes) == 1


@pytest.mark.asyncio
async def test_a_gap_fill_restores_a_request_that_landed_before_the_marker() -> None:
    # The request overtook the queue before it collapsed, so the opening is
    # request-only when the page splices reviewing, the completion and
    # requested back into fold order. The buffered live twin and the buffered
    # request repeat must not ask a third time between them. This doesn't
    # cover a collapse that drops the reviewing frame itself, which no
    # ledger can see; protecting that frame in the queue is its own fix.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(release("v:7")))
    await pump()
    assert len(gated.seen) == 1
    gap = session.apply(
        {"method": "view/gap", "params": {"after": "v:1", "next": "v:7", "sessionId": SESSION}}
    )
    await wait_for_writes(transport, 1)
    assert sent_frame(transport, 0)["method"] == "view/page"
    assert isinstance(session.apply(release("v:7")).fold, SessionGapBuffered)
    assert isinstance(session.apply(server_request(release("v:7"))).fold, SessionGapBuffered)

    answer(
        transport,
        0,
        {
            "events": [reviewing(viewCursor="v:5"), updated("reviewCompleted", "v:6"), release("v:7")],
            "nextCursor": "v:7",
        },
    )
    await pump(40)
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"], "the page restores it"
    assert len(gated.seen) == 2, "the restored card asks once, twins included"
    assert session.fold.current is True

    gated.answer(1, "deny")
    await wait_for_writes(transport, 2)
    assert sent_frame(transport, 1)["method"] == "approval/decide"
    assert sent_params(transport, 1)["choiceId"] == "deny"
    answer(transport, 1, decide_result("mint-0"))
    await settled_io(gap.io)
    gated.answer(0, "allow_once")
    await pump(40)
    assert len(transport.writes) == 2, "the first presentation still sends nothing"


@pytest.mark.asyncio
async def test_a_replayed_opening_under_genuine_review_comes_back_down() -> None:
    # A page or a replay isn't the live stream's evidence. This card was
    # re-issued request-only and the judge really holds it, and then a
    # second resume of the same session from an older cursor replays the
    # requested frame at v:2 before the reviewing frame at v:5 that this
    # ledger already saw. The SDKs can't mark that suffix as a page on its
    # way in, so the ledger settles it in stream order instead: the repeat
    # of the reviewing cursor that withdrew a restored opening takes it
    # back, and an answer to the flicker decides nothing.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(requested(viewCursor="v:2")))
    await pump()
    assert len(gated.seen) == 1
    review = reviewing(viewCursor="v:5")
    session.apply(review)
    assert session.fold.pending_approvals() == []

    # The replay, in view order: opening first, review second.
    session.apply(requested(viewCursor="v:2"))
    await pump()
    assert session.apply(review).fold == ApprovalReviewingNotice(approval_id="a-1")
    assert session.fold.pending_approvals() == [], "the card stays down through the review"
    for index in range(len(gated.seen)):
        gated.answer(index, "allow_once")
    await pump(40)
    assert transport.writes == [], "no answer to a held card decides it"

    released = session.apply(release("v:8"))
    assert isinstance(released.fold, ApprovalPending), "the distinct release still presents"
    await pump()
    gated.answer(len(gated.seen) - 1, "deny")
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(released.io)


@pytest.mark.asyncio
async def test_a_replay_of_an_inverted_release_ends_with_the_card_presented() -> None:
    # The other side of the repeat rule. A replay that serves a genuinely
    # inverted release in view order shows the reviewing frame first and
    # the requested frame second, so whatever the repeat took down, the
    # opening behind it in the same segment restores. A repeat that made
    # the opening permanent would strand the card here instead.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(release("v:7")))
    await pump()
    review = reviewing(viewCursor="v:5")
    session.apply(review)
    session.apply(release("v:7"))
    await pump()
    assert len(gated.seen) == 2, "the live restore asks again"

    session.apply(review)
    replayed = session.apply(release("v:7"))
    assert isinstance(replayed.fold, ApprovalPending)
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"]
    await pump()
    gated.answer(len(gated.seen) - 1, "deny")
    await wait_for_writes(transport, 1)
    assert sent_params(transport, 0)["choiceId"] == "deny", "the last presentation decides"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(replayed.io)
    assert len(transport.writes) == 1


@pytest.mark.asyncio
async def test_a_stage_acknowledged_before_the_restoration_isnt_asked_again() -> None:
    # The decide response advances past ordinary backlog too, so a handler
    # can answer the first stage successfully while the reviewing frame is
    # still queued. The stage latch includes the generation and the bump
    # walks past it, which is why this needs its own record: the fold entry
    # comes back, the settled stage doesn't, and the next stage still asks.
    transport, session = wired()
    gated = Gated(session)

    first = session.apply(server_request(release("v:7")))
    await pump()
    gated.answer(0, "allow_once")
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0", terminal=False))
    await settled_io(first.io)

    session.apply(reviewing(viewCursor="v:5"))
    restored = session.apply(release("v:7"))
    assert isinstance(restored.fold, ApprovalPending), "the fold entry comes back"
    await pump(40)
    assert len(gated.seen) == 1, "the acknowledged stage isn't asked about again"

    session.apply(updated("stageResolved", "v:8", source_index=1))
    await pump(40)
    assert len(gated.seen) == 2, "the next stage still gets its decision"
    assert gated.seen[1]["currentRequirementId"]["sourceIndex"] == 1
    gated.answer(1, "deny")
    await wait_for_writes(transport, 2)
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(restored.io)


@pytest.mark.asyncio
async def test_an_acknowledgement_after_the_retraction_still_settles_its_stage() -> None:
    # The same race with the ack later: the decide is already on the wire
    # when the reviewing frame lands, and the restoring notification beats
    # the response back. The restored claim has to wait for that ack the way
    # a stage update already does, or it would ask about a stage the host
    # is in the middle of accepting.
    transport, session = wired()
    gated = Gated(session)

    first = session.apply(server_request(release("v:7")))
    await pump()
    gated.answer(0, "allow_once")
    await wait_for_writes(transport, 1)
    session.apply(reviewing(viewCursor="v:5"))
    restored = session.apply(release("v:7"))
    assert isinstance(restored.fold, ApprovalPending)
    await pump(40)
    assert len(gated.seen) == 1, "the restored claim waits for the decide on the wire"

    answer(transport, 0, decide_result("mint-0", terminal=False))
    await settled_io(first.io)
    await settled_io(restored.io)
    await pump(40)
    assert len(gated.seen) == 1, "the acknowledged stage stays settled"

    session.apply(updated("stageResolved", "v:8", source_index=1))
    await pump(40)
    assert len(gated.seen) == 2, "the next stage still asks"
    gated.answer(1, "deny")
    await wait_for_writes(transport, 2)
    answer(transport, 1, decide_result("mint-1"))


@pytest.mark.asyncio
async def test_a_replay_stopping_after_the_reviewing_repeat_leaves_the_card_down() -> None:
    # The replay guard's other cut-off direction, pinned rather than
    # implied. A segment that serves the reviewing repeat and then stops
    # leaves an inverted release down until its opening arrives again.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(release("v:7")))
    await pump()
    review = reviewing(viewCursor="v:5")
    session.apply(review)
    session.apply(release("v:7"))
    await pump()
    assert len(gated.seen) == 2, "a replay asks again under a bumped generation"

    assert session.apply(review).fold == ApprovalReviewingNotice(approval_id="a-1")
    assert session.fold.pending_approvals() == [], "the cut-off segment leaves the card down"
    for index in range(len(gated.seen)):
        gated.answer(index, "allow_once")
    await pump(40)
    assert transport.writes == [], "neither earlier answer decides it"

    again = session.apply(release("v:7"))
    assert isinstance(again.fold, ApprovalPending), "the opening arriving again restores it"
    await pump()
    gated.answer(len(gated.seen) - 1, "deny")
    await wait_for_writes(transport, 1)
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(again.io)


@pytest.mark.asyncio
async def test_a_replay_stopping_before_the_review_leaves_a_held_card_presented() -> None:
    # And the first cut-off direction in its own arm: the segment serves a
    # genuinely held card's opening and stops before the review, so the card
    # stands presented until that review arrives. Nothing in the ledger can
    # know the segment ended, which is why the residual is stated.
    transport, session = wired()
    gated = Gated(session)

    session.apply(server_request(requested(viewCursor="v:2")))
    await pump()
    review = reviewing(viewCursor="v:5")
    session.apply(review)
    session.apply(requested(viewCursor="v:2"))
    await pump()
    assert [a.approval_id for a in session.fold.pending_approvals()] == ["a-1"], (
        "the cut-off segment leaves the held card presented"
    )
    assert len(gated.seen) == 2

    session.apply(review)
    assert session.fold.pending_approvals() == [], "the review arriving takes it back"
    for index in range(len(gated.seen)):
        gated.answer(index, "allow_once")
    await pump(40)
    assert transport.writes == []


@pytest.mark.asyncio
async def test_a_failed_decide_leaves_the_restored_stage_presentable() -> None:
    transport, session = wired()
    gated = Gated(session)
    first = session.apply(server_request(release("v:7")))
    await pump()
    gated.answer(0, "allow_once")
    await wait_for_writes(transport, 1)
    session.apply(reviewing(viewCursor="v:5"))
    restored = session.apply(release("v:7"))
    await pump(40)
    assert len(gated.seen) == 1, "the restored claim waits for the wire"
    answer_error(
        transport, 0, {"code": -32053, "message": "stale", "data": {"kind": "invalidParams"}}
    )
    await settled_io(first.io)
    await pump(40)
    assert len(gated.seen) == 2, "a failed decide doesn't settle the stage"
    gated.answer(1, "deny")
    await wait_for_writes(transport, 2)
    assert sent_params(transport, 1)["choiceId"] == "deny"
    answer(transport, 1, decide_result("mint-1"))
    await settled_io(restored.io)


@pytest.mark.asyncio
async def test_a_distinct_release_also_waits_for_a_decide_on_the_wire() -> None:
    transport, session = wired()
    gated = Gated(session)
    first = session.apply(server_request(requested(viewCursor="v:2")))
    await pump()
    gated.answer(0, "allow_once")
    await wait_for_writes(transport, 1)
    session.apply(reviewing(viewCursor="v:5"))
    released = session.apply(release("v:8"))
    await pump(40)
    assert len(gated.seen) == 1, "the distinct release waits too"
    answer(transport, 0, decide_result("mint-0", terminal=False))
    await settled_io(first.io)
    await settled_io(released.io)
    await pump(40)
    assert len(gated.seen) == 1, "the acknowledged stage doesn't ask again"
    assert len(transport.writes) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("request_first", [True, False])
async def test_both_twins_before_a_review_make_the_opening_view_seen(
    request_first: bool,
) -> None:
    # The ordinary live path: whichever twin lands first, the stream has
    # delivered the opening, so the review retracts it for good and a
    # replayed notification reads stale.
    _transport, session = wired()
    gated = Gated(session)
    opening = requested(viewCursor="v:2")
    if request_first:
        session.apply(server_request(opening))
        await pump()
        session.apply(opening)
    else:
        session.apply(opening)
        await pump()
        session.apply(server_request(opening))
    await pump(40)
    assert len(gated.seen) == 1
    session.apply(reviewing(viewCursor="v:5"))
    assert session.apply(opening).fold == IgnoredStaleFrame("approval/requested", "a-1")
    await pump(40)
    assert len(gated.seen) == 1, "a held card doesn't flicker back on replay"


@pytest.mark.asyncio
async def test_a_handler_already_open_when_a_terminal_ack_lands_sends_no_decide() -> None:
    # A different stage doesn't wait for stage 0's decide, so its handler can
    # still be open when a terminal ack closes the whole approval. The
    # recheck after the handler is what keeps that answer off the wire.
    transport, session = wired()
    gated = Gated(session)
    first = session.apply(requested())
    await pump()
    gated.answer(0, "allow_once")
    await wait_for_writes(transport, 1)
    session.apply(reviewing(viewCursor="v:2"))
    released = session.apply(
        release("v:3", currentRequirementId={"approvalId": "a-1", "sourceIndex": 1})
    )
    await pump(40)
    assert len(gated.seen) == 2, "the next stage claims right away"
    answer(transport, 0, decide_result("mint-0"))
    await settled_io(first.io)
    gated.answer(1, "deny")
    await pump(40)
    assert len(transport.writes) == 1, "the closed approval gets no second decide"
    await settled_io(released.io)
