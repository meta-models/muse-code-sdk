"""The approval round trip: inbound ``approval/requested`` or
``approval/request`` → the consumer's handler → outbound ``approval/decide``.
Port of the TypeScript SDK's approval router.

Split out of ``session.py`` rather than added to it: the router owns a
handler, a per-stage latch, and a decision-shaping guard chain that have
nothing to do with folding a view, and ``Session`` was already the package's
largest module.

Two frames carry a request in: the ``approval/requested`` notification and
the ``approval/request`` server request, which the host sends beside it and
re-sends after a resume. A client-owned connection routes both here, and the
per-stage latch decides each stage once per presentation, whichever arrives
first. A review can take a presented card back and hand the same requirement
back, sometimes with the judge's reason, so the router shares the fold's
presentation ledger. The decision goes out as the ``approval/decide`` command.
"""

from __future__ import annotations

import asyncio
import inspect
from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Literal, Union

from muse_code_msp import (
    ApprovalDecideParams,
    ApprovalRequestParams,
    ApprovalUpdatedParams,
)

from ..connection.connection import Connection, _CommandDropped
from ..fold.approval_presentations import ApprovalOpeningSource, ApprovalPresentations

# Every ``approval/decide`` member the guard chain below forwards. Composition
# alone does not stop drift — the chain is hand-listed — so a regenerated
# member reds THIS import (and thus every test) until it is forwarded, exactly
# as the ``MuseClient`` option pins do. ``commandId`` is excluded because the
# connection is the single minter.
_DECIDE_FORWARDED = frozenset(
    {"approvalId", "choiceId", "requirementId", "sessionId", "feedback"}
)
assert _DECIDE_FORWARDED | {"commandId"} == (
    ApprovalDecideParams.__required_keys__ | ApprovalDecideParams.__optional_keys__
), "approval/decide grew a member — forward it through ApprovalRouter"

# The refreshed-request merge in ``ApprovalRouter.updated``, listed by SOURCE:
# stage-scoped members come from the ``approval/updated`` frame, identity
# members from the retained request (stable across the stages of one
# approval). A regenerated member, required or optional, fails this import
# until it is given a side; otherwise it would silently vanish from every
# later stage's request.
_REFRESH_FROM_UPDATE = frozenset(
    {
        "availableChoices",
        "currentRequirementId",
        "sessionId",
        "sourceRange",
        "subagentOrigin",
        "subject",
        "viewCursor",
    }
)
_REFRESH_FROM_REQUEST = frozenset(
    {
        "approvalId",
        "cuaCardFacts",
        "itemId",
        "judgeEscalated",
        "protectedWrite",
        "rawArgs",
        "reviewerReason",
        "taskId",
        "toolCallId",
        "toolName",
        "turnId",
    }
)
assert _REFRESH_FROM_UPDATE | _REFRESH_FROM_REQUEST == (
    ApprovalRequestParams.__required_keys__ | ApprovalRequestParams.__optional_keys__
), "approval/requested grew a member — give it a side in ApprovalRouter.updated"


@dataclass(frozen=True)
class ApprovalDecisionInput:
    """What an approval handler answers with: a choice the SERVER offered, and
    optional feedback.

    The governing decision is select-never-create, and this TYPE cannot enforce it —
    ``choiceId`` is a string on the wire — so the router checks the answer
    against the request's own ``availableChoices`` before the frame is built.

    Attributes:
        choice_id: The chosen ``availableChoices`` entry's ``choiceId``.
        feedback: Optional feedback text; omitted from the frame when ``None``.
    """

    choice_id: str
    feedback: str | None = None


ApprovalHandler = Callable[
    [ApprovalRequestParams],
    "ApprovalDecisionInput | Awaitable[ApprovalDecisionInput]",
]
"""The consumer's decision callback. May be sync or async.

A review can take a presented card back and hand the same requirement back,
and a release whose request overtook its own reviewing frame comes back at
that same cursor once the stream catches up, so this can be asked twice
about one requirement either way. A stage the host already acknowledged
doesn't ask again. The release can carry the
judge's reason, but a failure, a timeout and some other outcomes carry none.
The second ask doesn't wait for the first call, and the SDK won't cancel that
call for you, so a handler that shows a dialog should close the first one
itself: the cue is the ``ApprovalReviewingNotice`` fold outcome for that
approval, or a second ask naming the same approval and requirement. An answer
to the retracted card that hadn't reached the transport is dropped rather than
deciding the card that replaced it, even when it was already queued behind
another frame or waiting to retry a refusal that admitted nothing.
"""


@dataclass(frozen=True)
class UnofferedChoice:
    """The handler picked a ``choiceId`` the request never offered."""

    approval_id: str
    choice_id: str
    available_choice_ids: tuple[str, ...]
    kind: Literal["unofferedChoice"] = "unofferedChoice"


@dataclass(frozen=True)
class FeedbackNotAccepted:
    """The handler attached ``feedback`` to a choice whose ``acceptsFeedback``
    is not true. The host would refuse that decision, so it is not sent; the
    offered reject (the ``denied`` choice, else the ``abort`` one) is sent
    next, so the approval closes. With neither offered, nothing is sent and the
    approval stays open; a failure to send the reject is reported as
    ``SubmitFailed``. Next time, answer without feedback, or pick one of
    ``feedback_choice_ids``, the offered choices that accept it."""

    approval_id: str
    choice_id: str
    feedback_choice_ids: tuple[str, ...]
    kind: Literal["feedbackNotAccepted"] = "feedbackNotAccepted"


@dataclass(frozen=True)
class HandlerRaised:
    """The consumer's decision handler raised; nothing reached the wire."""

    approval_id: str
    error: BaseException
    kind: Literal["handlerThrew"] = "handlerThrew"


@dataclass(frozen=True)
class SubmitFailed:
    """The ``approval/decide`` round trip itself failed (or there was no
    connection to author it on)."""

    approval_id: str
    error: BaseException
    kind: Literal["submitFailed"] = "submitFailed"


ApprovalFailure = Union[UnofferedChoice, FeedbackNotAccepted, HandlerRaised, SubmitFailed]
"""Why one approval round trip did not complete.

REPORTED, not raised: the trip is driven from a notification, so an exception
would escape into the consumer's pump with nothing to catch it — the same
hazard ``Session.apply`` already refuses a malformed frame for. Each kind names
whose repair it is (the consumer's handler; the consumer's choice, for
``unofferedChoice`` and ``feedbackNotAccepted``; the host), because the repair
differs.
"""

ApprovalFailureHandler = Callable[[ApprovalFailure], None]
"""Receives each :data:`ApprovalFailure`; its ``kind`` names whose repair it is."""


class ApprovalRouter:
    """Routes folded ``approval/requested`` frames, routed ``approval/request``
    frames, and ``approval/updated`` frames that advance a pending approval's
    stage, to the consumer's handler and authors the ``approval/decide``
    command."""

    def __init__(
        self,
        session_id: str,
        connection: Connection | None,
        presentations: ApprovalPresentations,
    ) -> None:
        """Builds the router; ``connection`` is absent on a fold-only session.

        Args:
            session_id: The owning session's id, echoed into every decide.
            connection: The wire seam the decide command authors through.
            presentations: The fold's ledger, shared because an
                ``approval/request`` skips the fold.
        """
        self._session_id = session_id
        self._connection = connection
        self._presentations = presentations
        self._handler: ApprovalHandler | None = None
        self._on_failure: ApprovalFailureHandler | None = None
        # Approval STAGES already decided, keyed by ``approvalId`` +
        # ``requirementId`` + presentation generation. Not ``approvalId``
        # alone: ``requirementId`` is the protocol's multi-stage race guard,
        # so a stage-2 request must get its own decision or the approval
        # pends forever. Not per-request either: a redelivered
        # ``approval/requested`` for the SAME stage must author no second
        # decide, or a two-stage approval races itself. The generation lets a
        # release ask again at the requirement a retraction took back;
        # clearing the latch instead would lose the record that keeps a
        # redelivery from asking twice. The key is kept on FAILURE too, so
        # "ask the consumer once per stage per presentation" holds absolutely.
        self._decided_stages: set[str] = set()
        # Approvals whose own decide ack said ``terminal: true``: the host
        # closed the whole approval, so a trailing stage update names nobody's
        # question. `_still_current` checks it for every presentation, since
        # a gap fill can fold a reviewing/release pair after the ack lands,
        # and a live release can claim a handler while the decide that closes
        # it is still on the wire.
        self._terminal_approvals: set[str] = set()
        # Stages whose decide the host acknowledged, keyed without the
        # generation. The decide response advances past ordinary backlog too,
        # so a handler can answer the first stage successfully while the
        # reviewing frame is still queued, and the generation bump would walk
        # past the latch above and ask about a settled stage again. Only an
        # acknowledgement records one: a failure or a dropped decide leaves
        # the stage presentable.
        self._acknowledged_stages: set[str] = set()
        # The decide each approval has on the wire, set when its ack lands.
        # An update read in the same chunk as a ``terminal: true`` ack is
        # folded before that decide resumes, so the update must wait for it.
        self._in_flight: dict[str, asyncio.Event] = {}
        # The same waits by stage, since an opening only waits for its own.
        self._in_flight_stages: dict[str, asyncio.Event] = {}

    def on_approval(self, handler: ApprovalHandler) -> None:
        """Register the decision callback.

        REPLACES any previous handler rather than adding to a list: two
        handlers would race to decide one approval and only one decision can
        win, so the loser's would be silently discarded.
        """
        self._handler = handler

    def on_approval_error(self, handler: ApprovalFailureHandler) -> None:
        """Observe round trips that did not complete. See :data:`ApprovalFailure`."""
        self._on_failure = handler

    def requested(
        self, params: ApprovalRequestParams, source: ApprovalOpeningSource
    ) -> Awaitable[None] | None:
        """An ``approval/requested`` the fold kept pending, or a routed
        ``approval/request``. Returns the decision round trip to
        await, or ``None`` when this call schedules nothing — no handler, an
        already-decided stage, or a fold-only session (whose ``SubmitFailed``
        is reported synchronously before returning).

        No handler at all is the supported default posture, NOT a degraded one
        : the client runs under the server's own default-deny, and this
        SDK parks nothing — no queued decision, no synthesized denial, no
        local hold.
        """
        # Recorded before the handler check and the stage latch, because an
        # opening nobody answers still has to be one a retraction can take
        # back, and a second release that overtakes while a dialog stands
        # needs its opening on the ledger too. The fold may already have
        # recorded a notification, which the ledger takes twice harmlessly; a
        # stale or still-provisional server request stops here.
        noted = self._presentations.note_requested(
            params["approvalId"], params.get("viewCursor"), source
        )
        if not noted:
            return None
        generation = self._presentations.generation(params["approvalId"])
        # An opening claim waits for a decide already on the wire, the way a
        # stage update does: the ack may settle the very stage it would ask
        # about, restored or distinct. The wait starts when the decide is
        # sent, so it never makes a second ask wait for an open dialog.
        acked = self._in_flight_stages.get(self._stage_key(params))
        if acked is not None:
            return self._after_ack(acked, params, generation)
        return self._claim(params, generation)

    def _claim(
        self, params: ApprovalRequestParams, generation: int
    ) -> Awaitable[None] | None:
        # Claim one stage of one presentation for the handler. Separate from
        # `requested` because a stage update carries its own cursor, and
        # recording that as an opening would be a lie about what presented
        # the card. The liveness check lives here, not in callers, so a claim
        # delayed past our own ack fails on its own when a retraction or a
        # ``terminal: true`` ack landed in between. The same-stage latch used
        # to cover a later request by accident, but a new generation walks
        # past it, and asking about a closed approval could only bounce.
        if not self._still_current(params["approvalId"], generation):
            return None
        handler = self._handler
        if handler is None:
            return None
        if self._stage_key(params) in self._acknowledged_stages:
            return None
        stage = self._stage_key(params, generation)
        if stage in self._decided_stages:
            return None
        # Latched BEFORE anything can yield: a redelivery folded on the very
        # next frame must find the stage already claimed, and an await boundary
        # here would let both pass the check.
        self._decided_stages.add(stage)
        connection = self._connection
        # Checked HERE, synchronously, not inside the coroutine: a fold-only
        # session may apply events with no running loop at all, and a returned
        # coroutine would force ``Session.apply`` to schedule one just to
        # deliver this report. Before the handler
        # runs, deliberately — asking a consumer to decide and then dropping
        # the answer is worse than not asking.
        if connection is None:
            # A plain ``RuntimeError``: constructing fold-only and then
            # registering a decide handler is API misuse, not a protocol STATE
            # a typed error names.
            self._report(
                SubmitFailed(
                    approval_id=params["approvalId"],
                    error=RuntimeError(
                        "approval/decide needs a connection; this Session was "
                        "constructed fold-only"
                    ),
                )
            )
            return None
        return self._decide(connection, params, handler, generation)

    def updated(
        self,
        requested: ApprovalRequestParams,
        params: ApprovalUpdatedParams,
    ) -> Awaitable[None] | None:
        """An ``approval/updated`` folded onto a STILL-PENDING approval.

        A multi-stage approval advances ``currentRequirementId`` through this
        frame alone on the notification plane, so waiting for a re-issued
        ``approval/requested`` would leave the new stage undecided and the turn
        pending. The update carries none of the request's identity members,
        but the fold retains the original request and those members are stable
        across the stages of one approval, so the merged request is honest.
        Claiming it reuses the per-stage latch: an update naming an
        already-decided stage authors nothing.
        """
        # ``alreadyTerminal``: the host holds a durable terminal whose resolve
        # frame has not landed yet; a decision against it can only bounce.
        if params["change"]["kind"] == "alreadyTerminal":
            return None
        refreshed: ApprovalRequestParams = {
            "approvalId": requested["approvalId"],
            "availableChoices": params["availableChoices"],
            "currentRequirementId": params["currentRequirementId"],
            "itemId": requested["itemId"],
            "judgeEscalated": requested["judgeEscalated"],
            "protectedWrite": requested["protectedWrite"],
            "rawArgs": requested["rawArgs"],
            "sessionId": params["sessionId"],
            "sourceRange": params["sourceRange"],
            "subject": params["subject"],
            "taskId": requested["taskId"],
            "toolCallId": requested["toolCallId"],
            "toolName": requested["toolName"],
            "turnId": requested["turnId"],
            "viewCursor": params["viewCursor"],
        }
        # Omitted rather than nulled when absent, like ``feedback`` below.
        if "subagentOrigin" in params:
            refreshed["subagentOrigin"] = params["subagentOrigin"]
        # A Computer Use card's facts belong to the call, so they stay with
        # the retained request across stages.
        if "cuaCardFacts" in requested:
            refreshed["cuaCardFacts"] = requested["cuaCardFacts"]
        # The escalation reason belongs to the call, so it stays with the
        # retained request across stages.
        if "reviewerReason" in requested:
            refreshed["reviewerReason"] = requested["reviewerReason"]
        # Captured now, while the fold still holds this presentation: the
        # wait below can span a retraction, and the stage the judge has
        # since taken isn't this client's to present.
        generation = self._presentations.generation(requested["approvalId"])
        acked = self._in_flight.get(requested["approvalId"])
        if acked is not None:
            return self._after_ack(acked, refreshed, generation)
        return self._claim(refreshed, generation)

    async def _after_ack(
        self,
        acked: asyncio.Event,
        refreshed: ApprovalRequestParams,
        generation: int,
    ) -> None:
        await acked.wait()
        decided = self._claim(refreshed, generation)
        if decided is not None:
            await decided

    def _still_current(self, approval_id: str, generation: int) -> bool:
        # Whether work started for a presentation may still act on it: no
        # retraction has taken it back, and our own ``terminal: true`` ack
        # hasn't closed the whole approval. Both can land while a claim
        # waits, a task hasn't started, or a handler is open, so every
        # recheck asks both questions.
        return (
            self._presentations.generation(approval_id) == generation
            and approval_id not in self._terminal_approvals
        )

    @staticmethod
    def _stage_key(
        params: ApprovalRequestParams, generation: int | None = None
    ) -> str:
        requirement = params["currentRequirementId"]
        stage = (
            f"{params['approvalId']} "
            f"{requirement['approvalId']}:{requirement['sourceIndex']}"
        )
        return stage if generation is None else f"{stage}:{generation}"

    async def _decide(
        self,
        connection: Connection,
        params: ApprovalRequestParams,
        handler: ApprovalHandler,
        generation: int,
    ) -> None:
        # This coroutine may not start until the loop yields, by which point
        # a review can have taken the card back or our own terminal ack can
        # have closed it. Neither should ask the consumer at all.
        if not self._still_current(params["approvalId"], generation):
            return
        try:
            answered = handler(params)
            decision = (
                await answered if inspect.isawaitable(answered) else answered
            )
            # Checked as soon as the handler settles, before its answer is
            # even read. An answer to a retracted card mustn't decide the card
            # the judge hands back, and one claimed before our own terminal
            # ack landed mustn't decide an approval the host already closed.
            # This check alone can't carry that promise to the wire, though,
            # so the connection asks the same question again when its write
            # tail reaches the frame.
            if not self._still_current(params["approvalId"], generation):
                return
            # The reads are INSIDE the try: a malformed return (a handler that
            # forgot its ``return``, a wrong type) is the consumer's callback
            # misbehaving, exactly like a raise — reported as ``handlerThrew``,
            # never escaped into the never-rejecting ``io`` (a prior review
            # round 1).
            choice_id = decision.choice_id
            feedback = decision.feedback
        except Exception as error:  # noqa: BLE001 - the consumer's callback
            # A handler a retraction or our own terminal ack overtook reports
            # nothing, the same as one that answered: its question is gone.
            if not self._still_current(params["approvalId"], generation):
                return
            self._report(HandlerRaised(approval_id=params["approvalId"], error=error))
            return

        available_choice_ids = tuple(
            choice["choiceId"] for choice in params["availableChoices"]
        )
        chosen = next(
            (
                choice
                for choice in params["availableChoices"]
                if choice["choiceId"] == choice_id
            ),
            None,
        )
        if chosen is None:
            # Select-never-create, enforced on THIS side of the
            # transport. An invented choice bounces -32052 a round trip later,
            # by which time the stage may have advanced — so the diagnosis a
            # consumer would actually see is a stale-requirement error about a
            # frame it should never have sent.
            self._report(
                UnofferedChoice(
                    approval_id=params["approvalId"],
                    choice_id=choice_id,
                    available_choice_ids=available_choice_ids,
                )
            )
            return
        if feedback is not None and chosen.get("acceptsFeedback") is not True:
            # The host refuses feedback on any other choice (-32052) and
            # keeps its approval open, so refuse it here and answer with the
            # offered reject instead, the choice the Rust SDK sends too: the
            # approval closes and the host's turn goes on. With neither a
            # ``denied`` nor an ``abort`` choice, nothing is sent.
            self._report(
                FeedbackNotAccepted(
                    approval_id=params["approvalId"],
                    choice_id=choice_id,
                    feedback_choice_ids=tuple(
                        choice["choiceId"]
                        for choice in params["availableChoices"]
                        if choice.get("acceptsFeedback") is True
                    ),
                )
            )
            reject = next(
                (
                    choice
                    for decision in ("denied", "abort")
                    for choice in params["availableChoices"]
                    if choice.get("decision") == decision
                ),
                None,
            )
            if reject is None:
                return
            choice_id = reject["choiceId"]
            feedback = None

        decide_params: dict[str, Any] = {
            "approvalId": params["approvalId"],
            "choiceId": choice_id,
            # Echoed from the request, never remembered: the protocol makes a stale
            # value a -32053, and the request in hand is the only current
            # statement of it.
            "requirementId": params["currentRequirementId"],
            "sessionId": self._session_id,
        }
        # Omitted rather than nulled: ``feedback`` is valid only on
        # choices with ``acceptsFeedback``, so an explicit null would be
        # rejected by the host.
        if feedback is not None:
            decide_params["feedback"] = feedback

        # The wait covers only this round trip: an update for this approval
        # read before the ack lands waits for it, while a handler still open
        # or a decide that never started blocks nobody.
        approval_id = params["approvalId"]
        acked = asyncio.Event()
        self._in_flight[approval_id] = acked
        stage = self._stage_key(params)
        self._in_flight_stages[stage] = acked
        try:
            # No explicit ``command_id``: unlike ``send_user_turn``, nothing
            # here needs the id before the ack, so the connection mints and
            # stamps it — and its own same-id retry then reuses that id for
            # free. The currency predicate rides into the write tail, because
            # this decide can queue behind a slow frame, or wait out a
            # nothing-admitted backoff and then queue, while a retraction or
            # our own terminal ack lands. Only a frame the tail already
            # handed to the transport keeps its receipt handling, since the
            # host may hold that one.
            result = await connection._command_while_current(
                "approval/decide",
                decide_params,
                lambda: self._still_current(approval_id, generation),
            )
            # A dropped decide isn't a failure to report: its question is
            # gone, exactly as when the handler itself was overtaken.
            if not isinstance(result, _CommandDropped):
                self._acknowledged_stages.add(self._stage_key(params))
            if not isinstance(result, _CommandDropped) and result.get("terminal") is True:
                self._terminal_approvals.add(approval_id)
        except Exception as error:  # noqa: BLE001 - reported, never escapes
            self._report(SubmitFailed(approval_id=approval_id, error=error))
        finally:
            acked.set()
            if self._in_flight.get(approval_id) is acked:
                del self._in_flight[approval_id]
            if self._in_flight_stages.get(stage) is acked:
                del self._in_flight_stages[stage]

    def _report(self, failure: ApprovalFailure) -> None:
        handler = self._on_failure
        if handler is None:
            return
        try:
            handler(failure)
        except Exception:  # noqa: BLE001, S110
            # The consumer's failure OBSERVER raised. Swallowed, deliberately:
            # an exception escaping here rides ``SessionApplyOutcome.io``,
            # whose contract is "IT NEVER REJECTS" — and since most consumers
            # never await ``io``, it would surface as an escaping failure in
            # the pump, the exact hazard that contract exists to prevent. The
            # failure itself was already handed to the observer; there is no
            # one left to tell.
            pass
