/**
 * Which presentation of each approval this client has seen (#144882).
 *
 * A review can take back a presented card and hand the same requirement
 * back, sometimes with the judge's reason, so an approval id plus a
 * requirement no longer names one question. The fold owns this ledger and
 * the approval router borrows it, because a re-sent `approval/request`
 * skips the fold: a ledger only one of them kept would miss the stale
 * server request a retraction has to reject.
 *
 * Cursors are opaque, so they compare for equality and nothing else. That
 * rejects a frame the client already saw; it can't reject a stale opening
 * the client never saw, which would need a generation on the wire. Entries
 * aren't dropped, since a repeat can arrive at any point and the
 * resolved-approval records beside this ledger already live as long.
 */

interface Presentation {
  /** Bumped by each retraction, so work started for an older card can tell. */
  generation: number;
  /** Cursors that opened the current presentation. */
  openings: Set<string>;
  /** Openings a retraction took back. A fresh card doesn't un-retract them. */
  retracted: Set<string>;
  /** Reviewing cursors already applied, so a repeat can't kill a release. */
  reviewing: Set<string>;
}

export class ApprovalPresentations {
  readonly #byApproval = new Map<string, Presentation>();

  /**
   * Record an opening — `approval/requested` or `approval/request`, never
   * an update, which refreshes a card rather than presenting one. Returns
   * whether the client may present it. A frame without a string cursor
   * can't be proven stale, and the router already accepts one, so it passes
   * unrecorded rather than tightening old-server behavior.
   */
  noteRequested(approvalId: string, cursor: unknown): boolean {
    if (typeof cursor !== "string") return true;
    const presentation = this.#for(approvalId);
    if (presentation.retracted.has(cursor)) return false;
    presentation.openings.add(cursor);
    return true;
  }

  /**
   * Record a reviewing frame, answering whether the sighting is new — the
   * caller's cue to withdraw the card. A repeat changes nothing, because
   * applying it again would take back whatever the judge released since,
   * and a frame without a string cursor can't be told from its own repeat.
   * A new sighting retracts the openings and bumps the generation even
   * when nothing was open, so the live-held path needs no special case.
   */
  noteReviewing(approvalId: string, cursor: unknown): boolean {
    if (typeof cursor !== "string") return false;
    const presentation = this.#for(approvalId);
    if (presentation.reviewing.has(cursor)) return false;
    presentation.reviewing.add(cursor);
    for (const opening of presentation.openings) presentation.retracted.add(opening);
    presentation.openings.clear();
    presentation.generation += 1;
    return true;
  }

  /** The current presentation's generation; unseen approvals are at zero. */
  generation(approvalId: string): number {
    return this.#byApproval.get(approvalId)?.generation ?? 0;
  }

  #for(approvalId: string): Presentation {
    let presentation = this.#byApproval.get(approvalId);
    if (presentation === undefined) {
      presentation = {
        generation: 0,
        openings: new Set(),
        retracted: new Set(),
        reviewing: new Set(),
      };
      this.#byApproval.set(approvalId, presentation);
    }
    return presentation;
  }
}
