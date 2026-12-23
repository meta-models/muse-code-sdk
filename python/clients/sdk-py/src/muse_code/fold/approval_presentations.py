"""Which presentation of each approval this client has seen.

A review can take back a presented card and hand the same requirement back,
sometimes with the judge's reason, so an approval id plus a requirement no
longer names one question. The fold owns this ledger and the approval router
borrows it, because a re-sent ``approval/request`` skips the fold: a ledger
only one of them kept would miss the stale server request a retraction has
to reject.

Cursors are opaque, so they compare for equality and nothing else. Stream
order carries what equality can't: ``approval/request`` has no order of its
own and can overtake the reviewing frame that precedes its opening, so that
opening is retracted provisionally and the requested notification arriving
afterwards restores it. A replay settles the same way, because a repeat of
the reviewing cursor that withdrew a restored opening takes it back again.
Pages and resume suffixes take this one path alike, since nothing marks a
suffix as a page on its way in. Entries aren't dropped, since a repeat can
arrive at any point and the resolved-approval records beside this ledger
already live as long.

Port of the TypeScript SDK's ``approval-presentations.ts``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

ApprovalOpeningSource = Literal["view", "request"]
"""Where an opening came from: the ordered view stream, or the request alone."""


@dataclass(frozen=True)
class _Opening:
    source: ApprovalOpeningSource
    # The reviewing cursor a provisional restoration remembers, if any.
    restored_by: str | None = None


@dataclass
class _Presentation:
    # Bumped by each retraction, so work started for an older card can tell.
    generation: int = 0
    # Cursors that opened the current presentation, with their source.
    openings: dict[str, _Opening] = field(default_factory=dict)
    # Request-only openings a review withdrew, keyed to that review.
    provisional: dict[str, str] = field(default_factory=dict)
    # Openings a retraction took back for good. A fresh card doesn't un-retract them.
    retracted: set[str] = field(default_factory=set)
    # Reviewing cursors already applied, so a repeat can't kill a release.
    reviewing: set[str] = field(default_factory=set)


class ApprovalPresentations:
    """The presentation ledger one session's fold and router share."""

    def __init__(self) -> None:
        self._by_approval: dict[str, _Presentation] = {}

    def note_requested(
        self, approval_id: str, cursor: object, source: ApprovalOpeningSource
    ) -> bool:
        """Record an opening — ``approval/requested`` or
        ``approval/request``, never an update, which refreshes a card rather
        than presenting one. Returns whether the client may present it. A
        frame without a string cursor can't be proven stale, and the router
        already accepts one, so it passes unrecorded rather than tightening
        old-server behavior.

        Only the view notification restores a provisional opening, because a
        request repeat can't settle which side of the review its cursor sits
        on. A view sighting upgrades a request-only opening, and a request
        twin never downgrades one the stream already delivered."""
        if not isinstance(cursor, str):
            return True
        presentation = self._for(approval_id)
        if cursor in presentation.retracted:
            return False
        withdrawn_by = presentation.provisional.get(cursor)
        if withdrawn_by is not None:
            if source != "view":
                return False
            del presentation.provisional[cursor]
            presentation.openings[cursor] = _Opening("view", withdrawn_by)
            return True
        if source == "view" or cursor not in presentation.openings:
            standing = presentation.openings.get(cursor)
            presentation.openings[cursor] = _Opening(
                source, None if standing is None else standing.restored_by
            )
        return True

    def note_reviewing(self, approval_id: str, cursor: object) -> bool:
        """Record a reviewing frame, answering whether the caller should
        withdraw the card. A new sighting retracts the openings and bumps the
        generation even when nothing was open, so the live-held path needs no
        special case. The strength sits on each opening, since a second cycle
        can have a view-seen card and the next release's request-only opening
        live at once.

        A repeat usually changes nothing, because applying it again would
        take back whatever the judge released since. The one exception is an
        opening this cursor withdrew provisionally and a later notification
        restored: a replay serving that opening before its review isn't
        evidence the card was released, so the repeat takes it back
        provisionally again and the segment's own order decides where the
        card ends."""
        if not isinstance(cursor, str):
            return False
        presentation = self._for(approval_id)
        if cursor in presentation.reviewing:
            restored = [
                opening
                for opening, standing in presentation.openings.items()
                if standing.restored_by == cursor
            ]
            for opening in restored:
                del presentation.openings[opening]
                presentation.provisional[opening] = cursor
            if restored:
                presentation.generation += 1
            return bool(restored)
        presentation.reviewing.add(cursor)
        for opening, standing in presentation.openings.items():
            if standing.source == "view":
                presentation.retracted.add(opening)
            else:
                presentation.provisional[opening] = cursor
        presentation.openings.clear()
        presentation.generation += 1
        return True

    def generation(self, approval_id: str) -> int:
        """The current presentation's generation; unseen approvals are at zero."""
        held = self._by_approval.get(str(approval_id))
        return 0 if held is None else held.generation

    def _for(self, approval_id: str) -> _Presentation:
        # The fold stringifies the id it read, while the router passes the
        # frame's own value through, so the key is stringified here too.
        return self._by_approval.setdefault(str(approval_id), _Presentation())
