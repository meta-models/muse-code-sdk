"""``SessionFold`` — the client fold, bound to the generated wire types.

The two stores compose here, bound to ``muse_code_msp``'s shapes: items are
the generated ``Item`` dicts, state-family values are the generated
``session/*`` params objects, and every event this fold accepts is the params
object the wire actually carries. Nothing here restates a wire shape.

Beyond the two-store composition, the fold owns the parts of the view that
are neither an item nor a state family:

- the TURN LIFECYCLE — ``turn/started``, ``turn/completed``,
  ``turn/retracted``, ``turn/unqueued``, and the non-terminal
  ``turn/retryScheduled``, ``turn/modelRetryScheduled``,
  ``turn/modelAttemptStarted``, and ``turn/foregroundCompleted``;
- the APPROVAL and USER-INPUT view events as fold INPUTS — the pending sets
  and their first durable terminal. The decision flow (choosing and sending a
  resolution) is the facade's, not the fold's;
- the DELIVERY marker ``view/gap`` — it seeds no store, it moves the fold's
  CURRENCY (``pending_gap``/``current``). The recovery that fills the
  hole needs client-to-server I/O and is therefore the facade's.

One rule governs all of it: the fold never invents a terminal. A retract and a
reclaim are not ``TurnTerminal`` values and are never rendered as one, an
unrecognized ``TurnTerminal`` is kept verbatim, and a second resolution never
displaces the first durable one.

Where the TS facade seals its read surfaces at compile time
(``DeepReadonly``, interface allowlists), this port seals them at runtime
instead: ``items`` and ``session_state`` return thin read-only VIEWS that
expose no mutator at all — the same invariant, enforced in the idiom the
language has.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Literal, Mapping

from .approval_presentations import ApprovalPresentations
from .item_store import (
    DeltaApplyOutcome,
    ItemApplyOutcome,
    ItemLike,
    ItemStore,
    TerminalUnknownItemAnnotation,
)
from .state_store import SessionStateStore, StateApplyOutcome, StateValue

Params = Mapping[str, Any]
"""A wire params object at runtime: a JSON object decoded to a dict."""

SESSION_STATE_METHODS: tuple[str, ...] = (
    "session/approvalModeChanged",
    "session/branchChanged",
    "session/contextUsage",
    "session/goalChanged",
    "session/modelChanged",
    "session/nameChanged",
    "session/reasoningEffortChanged",
    "session/todoListChanged",
    "session/tokenUsage",
)
"""The session-state families, each keyed in the store by its method name."""

VIEW_EVENT_METHODS: frozenset[str] = frozenset(
    (
        "item/started",
        "item/updated",
        "item/completed",
        "item/delta",
        "turn/started",
        "turn/completed",
        "turn/foregroundCompleted",
        "turn/retracted",
        "turn/retryScheduled",
        "turn/modelRetryScheduled",
        "turn/modelAttemptStarted",
        "turn/unqueued",
        "approval/requested",
        # The reviewer-held twin of `approval/requested`: it withdraws a
        # presented card rather than storing one.
        "approval/reviewing",
        "approval/updated",
        "approval/resolved",
        "userInput/requested",
        "userInput/settled",
        "view/gap",
        # The one-shot login-swap route disclosure:
        # routed to its own non-storing outcome — a notice, never sticky
        # session state (a setModel repair would never clear a stored copy,
        # and a snapshot reseed would wipe it).
        "session/modelRouteUnserved",
        # The monitor-inbox trio: per-monitor inbox admissions,
        # drains, and wake-missed voids. Notices, never sticky state —
        # this fold holds no inbox store, so the per-task projection
        # is consumer-folded from the facts on the outcome.
        "monitor/inboxItemAdmitted",
        "monitor/inboxItemDrained",
        "monitor/inboxItemVoided",
    )
) | frozenset(SESSION_STATE_METHODS)
"""Every notification method this fold routes to its own arm.

Totality against the generated layer — every ``muse_code_msp.NOTIFICATIONS``
entry except the handshake's ``initialized`` and the live host-state
projections is a fold input — is pinned by ``test_session_fold.py``'s
coverage test, the runtime twin of the TS compile-time ``AssertNever`` pins.
"""

LIVE_HOST_STATE_PROJECTIONS: frozenset[str] = frozenset(
    (
        "skill/changed",
        "usage/changed",
        "session/statusChanged",
        # The changed ``session/list`` ROW (full-row replace, opt-in per
        # connection) — no ``viewCursor``, no ``sourceRange``; a row-table
        # consumer applies it out of band and it folds no transcript state.
        "session/listChanged",
        # The plugin change hints are live host-state projections like
        # ``skill/changed`` — re-issue hints, never folded items: an
        # install landing (``plugin/changed``) or a marketplace add,
        # update, or remove (``plugin/marketplaceChanged``) tells the
        # client to re-issue ``plugin/list``, and neither carries
        # foldable view state.
        "plugin/changed",
        "plugin/marketplaceChanged",
        # A session's computer-use setup state moved: a host-state push
        # with no view cursor, for a Settings consumer.
        "computerUseSetup/changed",
    )
)
"""Notifications that are live host-state projections, not view events:
no ``viewCursor``, no ``sourceRange``, nothing durable to fold. The consumer reaction is an
ACTION (re-issue ``skill/list``) or its own rendering (``usage/changed``
carries the full usage payload), so these ride the client's notification
callback
rather than this fold; the totality test pins the exclusion in both
directions, exactly like the TS fold's ``LiveHostStateProjection``."""

TurnState = Literal["running", "settled", "retracted", "unqueued"]
"""Where a turn stands. Client fold state — not a wire vocabulary."""


@dataclass(frozen=True)
class TurnEntry:
    """A turn as the fold has observed it.

    Attributes:
        turn_id: The wire turn id.
        state: Where the turn stands.
        command_id: The submitting command, when an event carried it.
        terminal: The server's terminal, verbatim. ``None`` unless
            ``turn/completed`` folded.
        error: Present iff the terminal was ``"failed"``.
        retry_scheduled: The latest scheduled model retry; non-terminal.
        model_retry_scheduled: The latest scheduled provider-backoff retry;
            non-terminal. The model-attempt twin of ``retry_scheduled``;
            clears on the turn's terminal.
        model_attempt_started: The latest model attempt start, recorded
            before the provider dials; non-terminal. It stays set through
            tool runs and retry backoffs until the turn's terminal, so it is
            not a live "model is working" flag.
        foreground_completed: The latest foreground-completed notice;
            non-terminal. Tells a renderer the answer is done while
            ``blockingAgents`` hold the turn; clears on the turn's terminal.
    """

    turn_id: str
    state: TurnState
    command_id: str | None = None
    terminal: str | None = None
    error: Params | None = None
    retry_scheduled: Params | None = None
    model_retry_scheduled: Params | None = None
    model_attempt_started: Params | None = None
    foreground_completed: Params | None = None


@dataclass(frozen=True)
class PendingApproval:
    """An approval awaiting its first durable terminal.

    Attributes:
        approval_id: The wire approval id.
        requested: The (latest) ``approval/requested`` params, verbatim.
        latest_update: The most recent ``approval/updated`` refresh, if any.
    """

    approval_id: str
    requested: Params
    latest_update: Params | None = None


@dataclass(frozen=True)
class ItemFold:
    """An item event folded into the item store."""

    outcome: ItemApplyOutcome


@dataclass(frozen=True)
class ItemDeltaFold:
    """An ``item/delta`` folded into the item store's accumulators."""

    outcome: DeltaApplyOutcome


@dataclass(frozen=True)
class TurnFold:
    """A turn-lifecycle event folded."""

    turn_id: str
    state: TurnState


@dataclass(frozen=True)
class SessionStateFold:
    """A session-state event folded into the state store."""

    outcome: StateApplyOutcome


@dataclass(frozen=True)
class ApprovalPending:
    """An approval opened or refreshed; it awaits a durable terminal.

    Attributes:
        approval_id: The wire approval id.
        requested: The retained ``approval/requested`` params for this
            approval, so a consumer can act on a refresh without a lookup.
    """

    approval_id: str
    requested: Params


@dataclass(frozen=True)
class ApprovalResolvedFold:
    """An approval's durable terminal folded.

    Attributes:
        approval_id: The wire approval id.
        first_terminal: ``False`` when a durable terminal had already landed;
            the first wins.
    """

    approval_id: str
    first_terminal: bool


@dataclass(frozen=True)
class UserInputPending:
    """A user-input prompt opened or refreshed."""

    user_input_id: str


@dataclass(frozen=True)
class UserInputSettledFold:
    """A user-input prompt's durable settlement folded.

    Attributes:
        user_input_id: The wire prompt id.
        first_settlement: ``False`` when a settlement had already landed.
    """

    user_input_id: str
    first_settlement: bool


@dataclass(frozen=True)
class DeliveryGap:
    """A ``view/gap`` folded: push delivery dropped the open interval
    ``(after, next)``, so this fold is not current until a sanctioned
    recovery fills the hole.

    The bounds are the FRAME's own, verbatim — the coalesced outstanding hole
    is ``SessionFold.pending_gap``, which is what a recovery walks.
    """

    after: str
    next: str


@dataclass(frozen=True)
class ModelRouteUnservedNotice:
    """The one-shot ``session/modelRouteUnserved`` disclosure.

    An accepted first-party login credential update installed a provider that
    cannot serve the session's STANDING model route. A notice, never sticky
    session state: it seeds no store — render it once; a routable
    ``session/setModel`` is the repair.
    """

    command_id: str
    installed_provider_id: str
    model_id: str
    provider_id: str | None


@dataclass(frozen=True)
class MonitorInboxNotice:
    """One monitor-inbox trio fact, surfaced verbatim.

    ``method`` names which of the three arrived (admission, drain, or
    wake-missed void); ``params`` carries that event's fact members for
    the consumer's own fold. A notice, never sticky state: the per-task
    projection (tails, badges, counts, retirement) is consumer-folded.
    """

    method: str
    params: Params


@dataclass(frozen=True)
class ApprovalReviewingNotice:
    """The ``approval/reviewing`` typed-activity signal.

    The host's built-in reviewer holds this approval. The fold drops any
    pending entry for it, since the review may have started after the card
    was presented, and no decision is open until ``approval/requested``
    releases it (or ``approval/resolved`` settles it) on the same id. A
    repeat of a reviewing cursor already seen is an
    :class:`IgnoredStaleFrame` instead, unless that cursor withdrew a
    restored opening, which a replay can serve before its review: then the
    repeat withdraws it again.
    """

    approval_id: str


@dataclass(frozen=True)
class IgnoredUnrecognizedMethod:
    """A newer host's method this SDK has never heard of."""

    method: str


@dataclass(frozen=True)
class IgnoredMissingParams:
    """A frame that carried no foldable ``params`` object.

    The wire's ``Notification`` declares ``params`` optional, and JSON-RPC
    permits ``null`` and positional arrays — none of which any arm can fold,
    since every one reads at least a ``sessionId``. Dropped rather than
    raised: the protocol's posture is that a frame this SDK cannot fold leaves the
    rest of the fold intact, and an exception here would kill the embedding
    consumer's notification pump.
    """

    method: str


@dataclass(frozen=True)
class IgnoredStaleFrame:
    """A recognized frame the fold deliberately dropped, state unchanged.

    A ``turn/started``, ``turn/retryScheduled``, ``turn/modelRetryScheduled``,
    ``turn/modelAttemptStarted`` or ``turn/foregroundCompleted`` for a turn
    that already left ``running``;
    a ``turn/completed`` for a ``retracted`` or ``unqueued`` turn; a declined
    ``turn/retracted`` for a turn the fold has not seen; an
    ``approval/updated`` for an approval it never saw requested (or whose
    entry a resolution or a review retraction already deleted); an
    ``approval/requested`` whose opening cursor a retraction took back for
    good (a provisional one restores instead), or an ``approval/reviewing``
    that repeats a cursor already applied without a restored opening behind
    it, names
    a settled approval, or carries no string cursor; or a redelivered
    ``approval/requested`` / ``userInput/requested`` for an approval/prompt
    that already has its durable terminal; or a ``userInput/requested``
    for a turn already known to have left ``running``; or a ``view/gap``
    whose ``next``
    an earlier frame already named while the hole is open (``id`` is that
    ``next``). Truthful by contract: a "pending"
    outcome here would make a renderer show an entry the fold does not hold.
    """

    method: str
    id: str


FoldOutcome = (
    ItemFold
    | ItemDeltaFold
    | TurnFold
    | SessionStateFold
    | ApprovalPending
    | ApprovalResolvedFold
    | UserInputPending
    | UserInputSettledFold
    | DeliveryGap
    | ModelRouteUnservedNotice
    | MonitorInboxNotice
    | ApprovalReviewingNotice
    | IgnoredUnrecognizedMethod
    | IgnoredMissingParams
    | IgnoredStaleFrame
)
"""What one ``apply`` did — enough to drive a render without re-diffing."""


class FoldItems:
    """The fold's read-only view of its :class:`ItemStore`.

    Every mutation goes through :meth:`SessionFold.apply`; a directly
    reachable ``seed``/``apply_delta`` would let a consumer desync the
    composite view (items cleared, turn/pending maps not), breaking the
    replay-equality contract. An ALLOWLIST: this view defines exactly the read
    surface, so a mutator added to the store later never leaks onto it.
    """

    __slots__ = ("_store",)

    def __init__(self, store: ItemStore) -> None:
        """Wraps the fold-owned store; consumers never construct one."""
        self._store = store

    def accumulated(self, item_id: str, field: str = "text") -> str | None:
        """The accumulated delta text for a field path, or ``None``."""
        return self._store.accumulated(item_id, field)

    def accumulated_fields(self, item_id: str) -> list[str]:
        """Every field path with accumulated deltas, sorted."""
        return self._store.accumulated_fields(item_id)

    @property
    def ephemeral_session_discarded(self) -> bool:
        """Whether an ephemeral host death discarded this session."""
        return self._store.ephemeral_session_discarded

    def get(self, item_id: str) -> ItemLike | None:
        """The held item at its latest revision, or ``None``."""
        return self._store.get(item_id)

    def has(self, item_id: str) -> bool:
        """Whether the fold holds this item."""
        return self._store.has(item_id)

    def is_terminal_unknown(self, item_id: str) -> bool:
        """Whether this item carries the terminal-unknown annotation."""
        return self._store.is_terminal_unknown(item_id)

    def last_opened_item_id(self) -> str | None:
        """The id of the most recently opened item, or ``None``."""
        return self._store.last_opened_item_id()

    def list(self) -> list[ItemLike]:
        """Items in first-opened order."""
        return self._store.list()

    @property
    def size(self) -> int:
        """How many items the fold holds."""
        return self._store.size


class FoldSessionState:
    """The fold's read-only view of its :class:`SessionStateStore`.

    Families are keyed by notification method name (``session/*``). Named
    ``session_state`` on the fold rather than ``state`` because the surface
    contract reserves ``state`` for the snapshot-state aggregate that arrives with
    snapshot ingestion.
    """

    __slots__ = ("_store",)

    def __init__(self, store: SessionStateStore) -> None:
        """Wraps the fold-owned store; consumers never construct one."""
        self._store = store

    def get(self, family: str) -> StateValue:
        """The family's held params object, ``None`` when absent or cleared."""
        return self._store.get(family)

    def has(self, family: str) -> bool:
        """Whether the family holds any fact (an explicit clear counts)."""
        return self._store.has(family)

    def families(self) -> list[str]:
        """Every family that holds a value, in insertion order."""
        return self._store.families()


@dataclass
class _InternalTurn:
    turn_id: str
    state: TurnState
    command_id: str | None = None
    terminal: str | None = None
    error: Params | None = None
    retry_scheduled: Params | None = None
    model_retry_scheduled: Params | None = None
    model_attempt_started: Params | None = None
    foreground_completed: Params | None = None


@dataclass
class _InternalApproval:
    requested: Params
    latest_update: Params | None = None


class SessionFold:
    """The whole client-side session view: items, session state, turns, and
    the pending approval/user-input sets."""

    def __init__(self) -> None:
        """Create an empty fold."""
        self._item_store = ItemStore()
        self._state_store = SessionStateStore()
        self._items_view = FoldItems(self._item_store)
        self._state_view = FoldSessionState(self._state_store)
        self._turns: dict[str, _InternalTurn] = {}
        self._pending_approvals: dict[str, _InternalApproval] = {}
        # Which approval frames this client has seen. `Session` hands this
        # same ledger to its approval router, because an `approval/request`
        # skips the fold and still has to be checked against its retractions.
        self._presentations = ApprovalPresentations()
        self._resolved_approvals: dict[str, Params] = {}
        self._pending_user_inputs: dict[str, Params] = {}
        # Pending prompt ids by turn, so retiring a turn's prompts costs
        # that turn's count, not every pending prompt.
        self._pending_user_input_ids_by_turn: dict[str, set[str]] = {}
        self._settled_user_inputs: dict[str, Params] = {}
        self._active_turn_id: str | None = None
        self._pending_gap: dict[str, str] | None = None
        # Every `next` a `view/gap` named while `_pending_gap` is open;
        # `gap_filled` empties it.
        self._gap_targets: set[str] = set()

    @property
    def items(self) -> FoldItems:
        """Items, snapshot-only: the mutators are ``apply()``'s, not yours."""
        return self._items_view

    @property
    def session_state(self) -> FoldSessionState:
        """The session-state families, keyed by notification method name."""
        return self._state_view

    def mark_ephemeral_host_death(
        self, is_in_progress: Callable[[ItemLike], bool]
    ) -> list[TerminalUnknownItemAnnotation]:
        """Discharge the protocol ephemeral host-death obligation.

        Every item still in progress becomes terminal-unknown and the fold
        refuses further item events. A FOLD-level method rather
        than a ``FoldItems`` entry on purpose: ``items`` is snapshot-only and
        this IS a mutator. The in-progress probe stays the caller's, so the
        store remains wire-shape-blind.

        Args:
            is_in_progress: The wire-aware probe, e.g.
                ``lambda item: item.get("status") == "inProgress"``.

        Returns:
            The terminal-unknown annotations, in first-opened item order.
        """
        return self._item_store.mark_ephemeral_host_death(is_in_progress)

    @property
    def active_turn_id(self) -> str | None:
        """The turn currently running, if one is."""
        return self._active_turn_id

    @property
    def pending_gap(self) -> Mapping[str, str] | None:
        """The outstanding delivery hole, or ``None``.

        COALESCED, keeping the FIRST ``after``: consecutive overflows are one
        hole from a filler's point of view. A later frame moves ``next`` to
        its own, but one repeating a ``next`` already named while the hole is
        open is stale and changes nothing. A recovery walks
        ``(after, next)`` and calls :meth:`gap_filled` with the target it
        actually reached, so a hole that grew while the walk was in flight
        cannot be reported filled.
        """
        return self._pending_gap

    @property
    def current(self) -> bool:
        """Is this fold current with the session view?

        The governing rule's "only then reports current": ``False`` from the moment a
        ``view/gap`` folds until its hole is filled. Live events keep folding
        meanwhile — they are real facts and dropping them would add a second
        hole — so this flag is the ONLY statement that the transcript has a
        hole in it.
        """
        return self._pending_gap is None

    def gap_filled(self, next_cursor: str) -> bool:
        """A recovery filled the hole up to ``next_cursor``.

        EQUALITY, never a relational compare: the argument is the
        target the walk reached, and it clears only when that is still the
        outstanding target. A gap that arrived mid-walk left a newer
        ``next``, so this answers ``False`` and the fold stays not-current —
        the truthful answer, since the second hole is unfilled.

        Args:
            next_cursor: The ``next`` bound the walk actually reached.

        Returns:
            Whether the outstanding hole cleared.
        """
        if self._pending_gap is None or self._pending_gap["next"] != next_cursor:
            return False
        self._pending_gap = None
        self._gap_targets.clear()
        return True

    def apply(self, event: Mapping[str, Any]) -> FoldOutcome:
        """Fold one view event (a wire notification's ``method`` + ``params``).

        The unrecognized-method arm is not defensive padding: the wire is an
        external boundary and the protocol makes a NEW notification additive
        evolution, so a host newer than this SDK really does reach it.
        Ignoring the frame keeps the rest of the fold intact, which is what
        tolerance means.

        Args:
            event: A mapping with ``method`` and (usually) ``params`` — the
                generated ``Notification`` frame folds as-is, envelope
                members tolerated.

        Returns:
            What the fold did with the frame.
        """
        method = str(event.get("method"))
        params = event.get("params")
        # `params: null`, a scalar, or a positional ARRAY are all legal
        # JSON-RPC spellings no arm can fold (every arm reads at least a
        # sessionId). Classify here so every caller inherits it (the TS
        # overload-pair rule).
        if not isinstance(params, dict):
            return IgnoredMissingParams(method)

        if method in ("item/started", "item/updated", "item/completed"):
            return ItemFold(self._item_store.apply(params["item"]))
        if method == "item/delta":
            return ItemDeltaFold(
                self._item_store.apply_delta(
                    params["itemId"], params["delta"], params.get("field", "text")
                )
            )
        if method == "turn/started":
            return self._turn_started(params)
        if method == "turn/completed":
            return self._turn_completed(params)
        if method == "turn/retracted":
            return self._turn_retracted(params)
        if method == "turn/unqueued":
            return self._turn_unqueued(params)
        if method == "turn/retryScheduled":
            return self._turn_retry_scheduled(params)
        if method == "turn/modelRetryScheduled":
            return self._turn_model_retry_scheduled(params)
        if method == "turn/modelAttemptStarted":
            return self._turn_model_attempt_started(params)
        if method == "turn/foregroundCompleted":
            return self._turn_foreground_completed(params)
        if method == "approval/requested":
            return self._approval_requested(params)
        if method == "approval/reviewing":
            return self._approval_reviewing(params)
        if method == "approval/updated":
            return self._approval_updated(params)
        if method == "approval/resolved":
            return self._approval_resolved(params)
        if method == "userInput/requested":
            return self._user_input_requested(params)
        if method == "userInput/settled":
            return self._user_input_settled(params)
        if method == "view/gap":
            return self._delivery_gap(params)
        if method == "session/modelRouteUnserved":
            return ModelRouteUnservedNotice(
                command_id=str(params.get("commandId", "")),
                installed_provider_id=str(params.get("installedProviderId", "")),
                model_id=str(params.get("modelId", "")),
                provider_id=(
                    None
                    if params.get("providerId") is None
                    else str(params.get("providerId"))
                ),
            )
        if method in SESSION_STATE_METHODS:
            return SessionStateFold(
                self._state_store.apply(method, params, params.get("viewCursor"))
            )
        if method in (
            "monitor/inboxItemAdmitted",
            "monitor/inboxItemDrained",
            "monitor/inboxItemVoided",
        ):
            return MonitorInboxNotice(method=method, params=params)
        return IgnoredUnrecognizedMethod(method)

    def turns(self) -> list[TurnEntry]:
        """Turns in first-observed order."""
        return [self._turn_snapshot(turn) for turn in self._turns.values()]

    def turn(self, turn_id: str) -> TurnEntry | None:
        """One turn's entry, or ``None`` if the fold never observed it."""
        held = self._turns.get(turn_id)
        return None if held is None else self._turn_snapshot(held)

    def pending_approvals(self) -> list[PendingApproval]:
        """Approvals awaiting a durable terminal, in first-observed order."""
        return [
            PendingApproval(
                approval_id=approval_id,
                requested=held.requested,
                latest_update=held.latest_update,
            )
            for approval_id, held in self._pending_approvals.items()
        ]

    def resolved_approvals(self) -> list[Params]:
        """The winning durable terminal per approval, in first-observed order."""
        return list(self._resolved_approvals.values())

    def pending_user_inputs(self) -> list[Params]:
        """Prompts awaiting a durable settlement, in first-observed order.

        The entries ARE the generated request params — the wire shape already
        carries ``userInputId``, so a wrapper would only duplicate it.
        """
        return list(self._pending_user_inputs.values())

    def settled_user_inputs(self) -> list[Params]:
        """The winning durable settlement per prompt, in first-observed order."""
        return list(self._settled_user_inputs.values())

    # ---- turn lifecycle -----------------------------------------------------

    def _turn_started(self, params: Params) -> FoldOutcome:
        # A turn the fold has already seen leave `running` never re-opens. A
        # redelivered `turn/started` after a terminal/retract/reclaim would
        # mint `{state: "running", terminal: ...}` — a shape TurnEntry's own
        # docs say cannot exist — and re-point `active_turn_id` at a turn no
        # completion will follow. `_turn_for` mints fresh entries as
        # `running`, so a first sighting (and a redelivery while genuinely
        # running) still folds.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        if turn.state != "running":
            return IgnoredStaleFrame("turn/started", turn_id)
        turn.command_id = params.get("commandId")
        turn.state = "running"
        self._active_turn_id = turn_id
        return TurnFold(turn_id, turn.state)

    def _turn_completed(self, params: Params) -> FoldOutcome:
        # A turn the fold never saw start still settles here: single-shot and
        # gap-filled turns arrive terminal-first.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        # ...but a RETRACTED or RECLAIMED turn stays that way. Replaying the
        # completion frame that preceded an accepted retract would flip the
        # entry back to `settled` and lose the retract fact entirely.
        if turn.state in ("retracted", "unqueued"):
            return IgnoredStaleFrame("turn/completed", turn_id)
        turn.state = "settled"
        turn.terminal = params.get("terminal")
        if params.get("error") is not None:
            turn.error = params["error"]
        # The retry hint is a "retrying in Ns" countdown, and it clears on the
        # turn's next event — which a completion is.
        turn.retry_scheduled = None
        # Same for the provider-backoff hint: a finished turn is not
        # waiting out a backoff.
        turn.model_retry_scheduled = None
        # Same for the attempt hint: a finished turn's model is not working.
        turn.model_attempt_started = None
        # Same for the foreground hint: a finished turn is not
        # background-waiting.
        turn.foreground_completed = None
        self._clear_active(turn_id)
        self._retire_pending_user_inputs_for(turn_id)
        return TurnFold(turn_id, turn.state)

    def _turn_retracted(self, params: Params) -> FoldOutcome:
        turn_id = str(params["turnId"])
        # A declined retract means the submission stood, so the fold keeps
        # the turn's prior state: a running turn stays running and its
        # turn/completed still settles it, and a settled turn stays settled.
        # The fold records the standing submission's commandId on a turn it
        # holds. A declined retract carries no lifecycle fact, so for a turn
        # the fold has not seen it creates no entry. Only an explicit
        # "declined" counts; an absent or unrecognized outcome reads as
        # accepted.
        if params.get("outcome") == "declined":
            held = self._turns.get(turn_id)
            if held is None:
                return IgnoredStaleFrame("turn/retracted", turn_id)
            held.command_id = params.get("commandId")
            return TurnFold(turn_id, held.state)
        turn = self._turn_for(turn_id)
        turn.command_id = params.get("commandId")
        # A retract is NOT a TurnTerminal; leaving `terminal` unset is the
        # whole point. On accepted, the retracted user message re-arrives via
        # `item/updated` with `retracted: true`, which the item half folds.
        turn.state = "retracted"
        self._clear_active(turn_id)
        self._retire_pending_user_inputs_for(turn_id)
        return TurnFold(turn_id, turn.state)

    def _turn_unqueued(self, params: Params) -> FoldOutcome:
        # The reclaim of a QUEUED submit: this turn was pre-minted at
        # admission and never launched, so no `turn/started` preceded it and
        # no `turn/completed` will follow. It therefore
        # never becomes the active turn and never carries a terminal.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        turn.command_id = params.get("commandId")
        turn.state = "unqueued"
        self._clear_active(turn_id)
        self._retire_pending_user_inputs_for(turn_id)
        return TurnFold(turn_id, turn.state)

    def _turn_retry_scheduled(self, params: Params) -> FoldOutcome:
        # Non-terminal by contract: it never resolves a turn-wait.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        # ...but it is still a turn frame, so it takes the same redelivery
        # guard as the other arms: a replayed page must not re-plant the hint
        # on a turn that already left `running`.
        if turn.state != "running":
            return IgnoredStaleFrame("turn/retryScheduled", turn_id)
        turn.retry_scheduled = params
        return TurnFold(turn_id, turn.state)

    def _turn_model_retry_scheduled(self, params: Params) -> FoldOutcome:
        # Non-terminal by contract: it never resolves a turn-wait.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        # ...but it is still a turn frame, so it takes the same redelivery
        # guard as the retry hint: a replayed page must not re-plant the
        # provider-backoff hint on a turn that already left `running`.
        if turn.state != "running":
            return IgnoredStaleFrame("turn/modelRetryScheduled", turn_id)
        turn.model_retry_scheduled = params
        return TurnFold(turn_id, turn.state)

    def _turn_model_attempt_started(self, params: Params) -> FoldOutcome:
        # Non-terminal by contract: it never resolves a turn-wait.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        # ...but it is still a turn frame, so it takes the same redelivery
        # guard as the retry hint: a replayed page must not re-plant the
        # attempt hint on a turn that already left `running`.
        if turn.state != "running":
            return IgnoredStaleFrame("turn/modelAttemptStarted", turn_id)
        turn.model_attempt_started = params
        return TurnFold(turn_id, turn.state)

    def _turn_foreground_completed(self, params: Params) -> FoldOutcome:
        # Non-terminal by contract: it never resolves a turn-wait.
        turn_id = str(params["turnId"])
        turn = self._turn_for(turn_id)
        # ...but it is still a turn frame, so it takes the same redelivery
        # guard as the retry hint: a replayed page must not re-plant the
        # background-wait hint on a turn that already left `running`.
        if turn.state != "running":
            return IgnoredStaleFrame("turn/foregroundCompleted", turn_id)
        turn.foreground_completed = params
        return TurnFold(turn_id, turn.state)

    def _turn_for(self, turn_id: str) -> _InternalTurn:
        held = self._turns.get(turn_id)
        if held is not None:
            return held
        fresh = _InternalTurn(turn_id=turn_id, state="running")
        self._turns[turn_id] = fresh
        return fresh

    def _clear_active(self, turn_id: str) -> None:
        if self._active_turn_id == turn_id:
            self._active_turn_id = None

    def _retire_pending_user_inputs_for(self, turn_id: str) -> None:
        # A prompt listed while its turn ran retires when that turn leaves
        # `running`: no answer can settle it afterwards, so keeping it
        # listed pends it forever (the reported started->requested->
        # completed order). Retiring records no settlement — the prompt
        # was never answered. Cost is the ending turn's own prompt count
        # via the by-turn index, never a scan over every pending prompt.
        for user_input_id in self._pending_user_input_ids_by_turn.pop(turn_id, set()):
            self._pending_user_inputs.pop(user_input_id, None)

    def _index_pending_user_input(self, user_input_id: str, params: Params) -> None:
        self._pending_user_input_ids_by_turn.setdefault(
            str(params.get("turnId", "")), set()
        ).add(user_input_id)

    def _unindex_pending_user_input(self, user_input_id: str) -> None:
        params = self._pending_user_inputs.get(user_input_id)
        if params is None:
            return
        turn_id = str(params.get("turnId", ""))
        ids = self._pending_user_input_ids_by_turn.get(turn_id)
        if ids is None:
            return
        ids.discard(user_input_id)
        if not ids:
            del self._pending_user_input_ids_by_turn[turn_id]

    @staticmethod
    def _turn_snapshot(turn: _InternalTurn) -> TurnEntry:
        return TurnEntry(
            turn_id=turn.turn_id,
            state=turn.state,
            command_id=turn.command_id,
            terminal=turn.terminal,
            error=turn.error,
            retry_scheduled=turn.retry_scheduled,
            model_retry_scheduled=turn.model_retry_scheduled,
            model_attempt_started=turn.model_attempt_started,
            foreground_completed=turn.foreground_completed,
        )

    # ---- the delivery-plane marker ------------------------------------------

    def _delivery_gap(self, params: Params) -> FoldOutcome:
        # A `next` already named while this hole is open is a stale repeat of
        # an earlier frame: taking it would move the target back, so a walk
        # would stop short and the fold report current over an unfilled hole.
        # It changes nothing, as in the Rust SDK's gap walk. Every field is
        # read first, so a frame missing one marks no target.
        next_cursor = str(params["next"])
        frame_after = str(params["after"])
        session_id = str(params["sessionId"])
        if next_cursor in self._gap_targets:
            return IgnoredStaleFrame(method="view/gap", id=next_cursor)
        self._gap_targets.add(next_cursor)
        # Coalesced on the FIRST `after`: a second overflow while the first
        # hole is still open extends the range rather than replacing it.
        # Replacing it would move the lower bound past events that were never
        # delivered, so a walk from the newer `after` would skip them
        # permanently — a silent hole manufactured by the very state that
        # exists to name one.
        first_after = self._pending_gap["after"] if self._pending_gap is not None else frame_after
        self._pending_gap = {
            "after": first_after,
            "next": next_cursor,
            "sessionId": session_id,
        }
        # The FRAME's own bounds, not the coalesced ones: this is a report of
        # what arrived. `pending_gap` is the outstanding hole.
        return DeliveryGap(after=frame_after, next=next_cursor)

    # ---- approvals and user input as fold inputs ----------------------------

    def _approval_requested(self, params: Params) -> FoldOutcome:
        approval_id = str(params["approvalId"])
        # A request for an approval that already has its durable terminal (a
        # redelivered or pre-join frame) never re-opens it: no second
        # resolution is coming, so the resurrected entry would pend forever
        #.
        if approval_id in self._resolved_approvals:
            return IgnoredStaleFrame("approval/requested", approval_id)
        # An opening a review retracted for good doesn't present the card
        # again, while this notification is what restores a provisional one
        # whose request overtook the review. Settled stays ahead of both
        # above, since a folded terminal has no second resolution coming.
        if not self._presentations.note_requested(
            approval_id, params.get("viewCursor"), "view"
        ):
            return IgnoredStaleFrame("approval/requested", approval_id)
        # A re-request REPLACES the entry, `latest_update` included: a
        # re-issued request already embodies the latest refresh,
        # so pairing the new request with the OLD update would show stale
        # stage/choices and a decide against them bounces -32053.
        self._pending_approvals[approval_id] = _InternalApproval(requested=params)
        return ApprovalPending(approval_id, params)

    def _approval_reviewing(self, params: Params) -> FoldOutcome:
        # The reviewer-held twin of `approval/requested`. It opens no entry
        # and withdraws one that's already there, since a review can start
        # after the card was presented and keeping it up would defeat the
        # presentation hold. Deleting the entry also makes the trailing
        # `reviewStarted` update stale, since an update never opens one — so
        # only this frame retracts, and a bare start update from an old
        # server leaves the card where it is. A settled approval has nothing
        # to withdraw, and the ledger rejects a repeat with no
        # restored opening behind it.
        approval_id = str(params["approvalId"])
        if approval_id in self._resolved_approvals or not (
            self._presentations.note_reviewing(approval_id, params.get("viewCursor"))
        ):
            return IgnoredStaleFrame("approval/reviewing", approval_id)
        self._pending_approvals.pop(approval_id, None)
        return ApprovalReviewingNotice(approval_id=approval_id)

    def _approval_updated(self, params: Params) -> FoldOutcome:
        # An update REFRESHES a pending view; it never opens one. An update
        # for an approval this fold never saw requested (a pre-join frame) is
        # dropped rather than synthesized into a request it cannot honestly
        # describe. A POST-RESOLVE update lands here too, because the resolve
        # deleted the entry; surfacing the failed-persistence report such a
        # frame can carry is the facade's, tracked by a tracked issue.
        approval_id = str(params["approvalId"])
        held = self._pending_approvals.get(approval_id)
        if held is None:
            return IgnoredStaleFrame("approval/updated", approval_id)
        held.latest_update = params
        return ApprovalPending(approval_id, held.requested)

    def _approval_resolved(self, params: Params) -> FoldOutcome:
        approval_id = str(params["approvalId"])
        self._pending_approvals.pop(approval_id, None)
        first_terminal = approval_id not in self._resolved_approvals
        # The FIRST durable terminal decision is the one that stands (per the
        # protocol spec); a later one is a losing racer's echo, never an overwrite.
        if first_terminal:
            self._resolved_approvals[approval_id] = params
        return ApprovalResolvedFold(approval_id, first_terminal)

    def _user_input_requested(self, params: Params) -> FoldOutcome:
        user_input_id = str(params["userInputId"])
        # Symmetric with `_approval_requested`: a settled prompt stays settled.
        if user_input_id in self._settled_user_inputs:
            return IgnoredStaleFrame("userInput/requested", user_input_id)
        # A prompt for a turn this fold has already seen leave `running` is
        # an orphan: no answer can settle it, so listing it would pend
        # forever. Guarded to KNOWN dead turns only — a prompt naming a
        # turn the fold has never seen (a fresh resume re-sending a
        # still-open question) still lists.
        turn = self._turns.get(str(params.get("turnId", "")))
        if turn is not None and turn.state != "running":
            return IgnoredStaleFrame("userInput/requested", user_input_id)
        self._unindex_pending_user_input(user_input_id)
        self._pending_user_inputs[user_input_id] = params
        self._index_pending_user_input(user_input_id, params)
        return UserInputPending(user_input_id)

    def _user_input_settled(self, params: Params) -> FoldOutcome:
        user_input_id = str(params["userInputId"])
        self._unindex_pending_user_input(user_input_id)
        self._pending_user_inputs.pop(user_input_id, None)
        first_settlement = user_input_id not in self._settled_user_inputs
        if first_settlement:
            self._settled_user_inputs[user_input_id] = params
        return UserInputSettledFold(user_input_id, first_settlement)
