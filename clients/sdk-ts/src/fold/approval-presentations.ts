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
 * Cursors are opaque, so they compare for equality and nothing else. Stream
 * order carries what equality can't (#147516): `approval/request` has no
 * order of its own and can overtake the reviewing frame that precedes its
 * opening, so that opening is retracted provisionally and the requested
 * notification arriving afterwards restores it. A replay settles the same
 * way, because a repeat of the reviewing cursor that withdrew a restored
 * opening takes it back again. Pages and resume suffixes take this one path
 * alike, since nothing marks a suffix as a page on its way in. Entries
 * aren't dropped, since a repeat can arrive at any point and the
 * resolved-approval records beside this ledger already live as long.
 */

/** Where an opening came from: the ordered view stream, or the request alone. */
export type ApprovalOpeningSource = "view" | "request";

interface Opening {
  readonly source: ApprovalOpeningSource;
  /** The reviewing cursor a provisional restoration remembers, if any. */
  readonly restoredBy?: string;
}

interface Presentation {
  /** Bumped by each retraction, so work started for an older card can tell. */
  generation: number;
  /** Cursors that opened the current presentation, with their source. */
  openings: Map<string, Opening>;
  /** Request-only openings a review withdrew, keyed to that review. */
  provisional: Map<string, string>;
  /** Openings a retraction took back for good. A fresh card doesn't un-retract them. */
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
   *
   * Only the view notification restores a provisional opening, because a
   * request repeat can't settle which side of the review its cursor sits
   * on. A view sighting upgrades a request-only opening, and a request twin
   * never downgrades one the stream already delivered.
   */
  noteRequested(
    approvalId: string,
    cursor: unknown,
    source: ApprovalOpeningSource,
  ): boolean {
    if (typeof cursor !== "string") return true;
    const presentation = this.#for(approvalId);
    if (presentation.retracted.has(cursor)) return false;
    const withdrawnBy = presentation.provisional.get(cursor);
    if (withdrawnBy !== undefined) {
      if (source !== "view") return false;
      presentation.provisional.delete(cursor);
      presentation.openings.set(cursor, { source: "view", restoredBy: withdrawnBy });
      return true;
    }
    if (source === "view" || !presentation.openings.has(cursor)) {
      const standing = presentation.openings.get(cursor);
      presentation.openings.set(cursor, { ...standing, source });
    }
    return true;
  }

  /**
   * Record a reviewing frame, answering whether the caller should withdraw
   * the card. A new sighting retracts the openings and bumps the generation
   * even when nothing was open, so the live-held path needs no special case.
   * The strength sits on each opening, since a second cycle can have a
   * view-seen card and the next release's request-only opening live at once.
   *
   * A repeat usually changes nothing, because applying it again would take
   * back whatever the judge released since. The one exception is an opening
   * this cursor withdrew provisionally and a later notification restored:
   * a replay serving that opening before its review isn't evidence the card
   * was released, so the repeat takes it back provisionally again and the
   * segment's own order decides where the card ends.
   */
  noteReviewing(approvalId: string, cursor: unknown): boolean {
    if (typeof cursor !== "string") return false;
    const presentation = this.#for(approvalId);
    if (presentation.reviewing.has(cursor)) {
      let withdrew = false;
      for (const [opening, standing] of presentation.openings) {
        if (standing.restoredBy !== cursor) continue;
        presentation.openings.delete(opening);
        presentation.provisional.set(opening, cursor);
        withdrew = true;
      }
      if (withdrew) presentation.generation += 1;
      return withdrew;
    }
    presentation.reviewing.add(cursor);
    for (const [opening, standing] of presentation.openings) {
      if (standing.source === "view") presentation.retracted.add(opening);
      else presentation.provisional.set(opening, cursor);
    }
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
        openings: new Map(),
        provisional: new Map(),
        retracted: new Set(),
        reviewing: new Set(),
      };
      this.#byApproval.set(approvalId, presentation);
    }
    return presentation;
  }
}
