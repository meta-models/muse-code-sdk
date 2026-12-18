"""Which presentation of each approval this client has seen.

A review can take back a presented card and hand the same requirement back,
sometimes with the judge's reason, so an approval id plus a requirement no
longer names one question. The fold owns this ledger and the approval router
borrows it, because a re-sent ``approval/request`` skips the fold: a ledger
only one of them kept would miss the stale server request a retraction has
to reject.

Cursors are opaque, so they compare for equality and nothing else. That
rejects a frame the client already saw; it can't reject a stale opening the
client never saw, which would need a generation on the wire. Entries aren't
dropped, since a repeat can arrive at any point and the resolved-approval
records beside this ledger already live as long.

Port of the TypeScript SDK's ``approval-presentations.ts``.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class _Presentation:
    # Bumped by each retraction, so work started for an older card can tell.
    generation: int = 0
    # Cursors that opened the current presentation.
    openings: set[str] = field(default_factory=set)
    # Openings a retraction took back. A fresh card doesn't un-retract them.
    retracted: set[str] = field(default_factory=set)
    # Reviewing cursors already applied, so a repeat can't kill a release.
    reviewing: set[str] = field(default_factory=set)


class ApprovalPresentations:
    """The presentation ledger one session's fold and router share."""

    def __init__(self) -> None:
        self._by_approval: dict[str, _Presentation] = {}

    def note_requested(self, approval_id: str, cursor: object) -> bool:
        """Record an opening — ``approval/requested`` or
        ``approval/request``, never an update, which refreshes a card rather
        than presenting one. Returns whether the client may present it. A
        frame without a string cursor can't be proven stale, and the router
        already accepts one, so it passes unrecorded rather than tightening
        old-server behavior."""
        if not isinstance(cursor, str):
            return True
        presentation = self._for(approval_id)
        if cursor in presentation.retracted:
            return False
        presentation.openings.add(cursor)
        return True

    def note_reviewing(self, approval_id: str, cursor: object) -> bool:
        """Record a reviewing frame, answering whether the sighting is new —
        the caller's cue to withdraw the card. A repeat changes nothing,
        because applying it again would take back whatever the judge
        released since, and a frame without a string cursor can't be told
        from its own repeat. A new sighting retracts the openings and bumps
        the generation even when nothing was open, so the live-held path
        needs no special case."""
        if not isinstance(cursor, str):
            return False
        presentation = self._for(approval_id)
        if cursor in presentation.reviewing:
            return False
        presentation.reviewing.add(cursor)
        presentation.retracted.update(presentation.openings)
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
