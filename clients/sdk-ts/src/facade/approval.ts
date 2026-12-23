/**
 * The FR-019 approval round trip: inbound `approval/requested` or
 * `approval/request` → the consumer's handler → outbound `approval/decide`
 * (spec 14990 T031, FR-53910-1, tdd SS5.4).
 *
 * Split out of `session.ts` rather than added to it: the router owns a handler,
 * a per-stage latch, and a decision-shaping guard chain that have nothing to do
 * with folding a view, and `Session` was already the package's largest module.
 *
 * Two frames carry a request in: the `approval/requested` notification and the
 * enrolled `approval/request` server request (`RequestReceipt`), which the host
 * sends beside it and re-sends after a resume (tdd SS5.6). A client-owned
 * connection routes both here (ADR 42116 D18), and the per-stage latch decides
 * each stage once per presentation, whichever arrives first. A review can
 * take a presented card back and hand the same requirement back, sometimes
 * with the judge's reason (#144882), so the router shares the fold's
 * presentation ledger. The decision goes out as the `approval/decide`
 * command FR-019 names.
 */

import { commandDropped, commandWhileCurrent } from "../connection/connection.js";
import type { Connection } from "../connection/connection.js";
import type {
  ApprovalOpeningSource,
  ApprovalPresentations,
} from "../fold/approval-presentations.js";
import type { DeepReadonly } from "../fold/session-fold.js";

import type {
  ApprovalDecideParams,
  ApprovalRequestParams,
  ApprovalUpdatedParams,
} from "@muse-code/msp";

/** Errors (TS2344) when `T` is inhabited — i.e. when a member is unforwarded. */
type AssertNever<T extends never> = T;

/** The params this module builds; `Connection.command()` stamps the `commandId`. */
type DecideParams = Omit<ApprovalDecideParams, "commandId">;

/**
 * Every `DecideParams` member the guard chain below forwards. Composition alone
 * does not stop drift — the chain is hand-listed — so a regenerated member
 * fails the BUILD here until it is forwarded, exactly as `MuseClient`'s two
 * chains do.
 */
const DECIDE_FORWARDED = [
  "approvalId",
  "choiceId",
  "requirementId",
  "sessionId",
  "feedback",
] as const;
/** @internal */
export type _DecideIsExhaustive = AssertNever<
  Exclude<keyof DecideParams, (typeof DECIDE_FORWARDED)[number]>
>;

/**
 * The #36949 refreshed-request merge, hand-listed by SOURCE. Stage-scoped
 * members come from the `approval/updated` frame in hand; identity members
 * come from the fold's retained request (stable across the stages of one
 * approval). The `AssertNever` makes a regenerated member — REQUIRED or
 * OPTIONAL — a build error until someone says which side of the merge it
 * comes from: an optional addition (e.g. `subagentOrigin`, #36182) would
 * otherwise just vanish from the refreshed request, `tsc`-green.
 */
const REFRESH_FROM_UPDATE = [
  "availableChoices",
  "currentRequirementId",
  "sessionId",
  "sourceRange",
  "subagentOrigin",
  "subject",
  "viewCursor",
] as const;
const REFRESH_FROM_REQUEST = [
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
] as const;
/** @internal */
export type _RefreshIsExhaustive = AssertNever<
  Exclude<
    keyof ApprovalRequestParams,
    (typeof REFRESH_FROM_UPDATE)[number] | (typeof REFRESH_FROM_REQUEST)[number]
  >
>;

/**
 * What an approval handler answers with: a choice the SERVER offered, and
 * optional feedback. Composed from the generated decide params, so "the client
 * picks a `choiceId`" stays one fact rather than two that can drift.
 *
 * D-006 is select-never-create, and this TYPE cannot enforce it — `choiceId` is
 * a `string` on the wire — so the router checks the answer against the
 * request's own `availableChoices` before the frame is built.
 */
export type ApprovalDecisionInput = Readonly<Pick<ApprovalDecideParams, "choiceId" | "feedback">>;

/**
 * FR-019: the consumer's decision callback. May be sync or async.
 *
 * A review can take a presented card back and hand the same requirement
 * back (#144882), and a release whose request overtook its own reviewing
 * frame comes back at that same cursor once the stream catches up
 * (#147516), so this can be asked twice about one requirement either way.
 * A stage the host already acknowledged doesn't ask again. The
 * release can carry the judge's reason, but a failure, a timeout and some
 * other outcomes carry none. The second ask doesn't wait for the first
 * promise, and the SDK can't cancel that promise for you, so a handler that
 * shows a dialog should close the first one itself: the cue is the
 * `approvalReviewing` fold outcome for that approval, or a second ask naming
 * the same approval and requirement. An answer to the retracted card that
 * hadn't reached the transport is dropped rather than deciding the card
 * that replaced it, even when it was already queued behind another frame or
 * waiting to retry a refusal that admitted nothing.
 */
export type ApprovalHandler = (
  request: ApprovalRequestParams,
) => ApprovalDecisionInput | Promise<ApprovalDecisionInput>;

/**
 * Why one approval round trip did not complete.
 *
 * REPORTED, not thrown: the trip is driven from a notification, so a throw
 * would escape into the consumer's pump with nothing to catch it — the same
 * hazard `Session.apply` already refuses a malformed frame for. Each kind names
 * whose repair it is (the consumer's handler; the consumer's choice, for
 * `unofferedChoice` and `feedbackNotAccepted`; the host), because the repair
 * differs.
 */
export type ApprovalFailure =
  | {
      readonly kind: "unofferedChoice";
      readonly approvalId: string;
      readonly choiceId: string;
      readonly availableChoiceIds: readonly string[];
    }
  /**
   * The handler attached `feedback` to a choice whose `acceptsFeedback` is not
   * true. The host would refuse that decision, so it is not sent; the offered
   * reject (the `denied` choice, else the `abort` one) is sent next, so the
   * approval closes. With neither offered, nothing is sent and the approval
   * stays open; a failure to send the reject is reported as `submitFailed`.
   * Next time, answer without feedback, or pick one of `feedbackChoiceIds`, the
   * offered choices that accept it.
   */
  | {
      readonly kind: "feedbackNotAccepted";
      readonly approvalId: string;
      readonly choiceId: string;
      readonly feedbackChoiceIds: readonly string[];
    }
  | { readonly kind: "handlerThrew"; readonly approvalId: string; readonly error: unknown }
  | { readonly kind: "submitFailed"; readonly approvalId: string; readonly error: unknown };

/** Receives each `ApprovalFailure`; the failure's `kind` names what went wrong and whose repair it is. */
export type ApprovalFailureHandler = (failure: ApprovalFailure) => void;

export class ApprovalRouter {
  readonly #sessionId: string;
  readonly #connection: Connection | undefined;
  /** The fold's ledger, shared because `approval/request` skips the fold. */
  readonly #presentations: ApprovalPresentations;
  #handler: ApprovalHandler | undefined;
  #onFailure: ApprovalFailureHandler | undefined;
  /**
   * Approval STAGES already decided, keyed by `approvalId` + `requirementId`
   * + presentation generation.
   *
   * Not `approvalId` alone: `requirementId` is SS5.4's multi-stage race guard,
   * so a stage-2 request must get its own decision or the approval pends
   * forever. Not per-request either: a redelivered `approval/requested` for the
   * SAME stage must author no second decide, or a two-stage approval races
   * itself. The generation lets a release ask again at the requirement a
   * retraction took back (#144882); clearing the latch on the retraction
   * instead would lose the record that keeps a redelivery from asking twice.
   * The key is kept on FAILURE too, so "ask the consumer once per stage per
   * presentation" holds absolutely.
   */
  readonly #decidedStages = new Set<string>();
  /**
   * Approvals whose `approval/decide` ACK came back `terminal: true`: the host
   * closed the whole approval on that decision (a rule that also satisfied the
   * remaining stages), so no later stage can need this consumer. Kept beside
   * the stage latch because the runtime records only the RESOLVED stage
   * (#37538), letting the view fold emit one trailing `stageResolved` update
   * with a frontier the host already closed, right before `approval/resolved`.
   * {@link #stillCurrent} checks it for every presentation, since a gap fill
   * can fold a reviewing/release pair after the ack lands, and a live release
   * can claim a handler while the decide that closes it is still on the wire
   * (#144882).
   */
  readonly #terminalApprovals = new Set<string>();
  /**
   * Stages whose decide the host acknowledged, keyed without the generation.
   * The decide response advances past ordinary backlog too, so a handler can
   * answer the first stage successfully while the reviewing frame is still
   * queued, and the generation bump would walk past the latch above and ask
   * about a settled stage again (#147516). Only an acknowledgement records
   * one: a failure or a dropped decide leaves the stage presentable.
   */
  readonly #acknowledgedStages = new Set<string>();
  /**
   * The most recently sent decide each approval has on the wire, settled when
   * its ack lands or the decide fails. A trailing `stageResolved` update read
   * in the SAME chunk as a `terminal: true` ack is routed before
   * {@link #decide} resumes from that ack, so {@link updated} waits for it
   * instead of re-asking. Scoped to the round trip: an open handler or a
   * decide that never started blocks nobody.
   */
  readonly #inFlight = new Map<string, Promise<void>>();
  /** The same waits by stage, since an opening only waits for its own stage. */
  readonly #inFlightStages = new Map<string, Promise<void>>();

  constructor(
    sessionId: string,
    connection: Connection | undefined,
    presentations: ApprovalPresentations,
  ) {
    this.#sessionId = sessionId;
    this.#connection = connection;
    this.#presentations = presentations;
  }

  /**
   * Register the decision callback (FR-019).
   *
   * REPLACES any previous handler rather than adding to a list: two handlers
   * would race to decide one approval and only one decision can win, so the
   * loser's would be silently discarded.
   */
  onApproval(handler: ApprovalHandler): void {
    this.#handler = handler;
  }

  /** Observe round trips that did not complete. See {@link ApprovalFailure}. */
  onApprovalError(handler: ApprovalFailureHandler): void {
    this.#onFailure = handler;
  }

  /**
   * An `approval/requested` the fold kept pending, or a routed `approval/request`
   * (FR-53910-1). Returns the decision round trip to await, or `undefined` when
   * this client authors nothing for it.
   *
   * No handler at all is the supported default posture, NOT a degraded one
   * (D-008): the client runs under the server's own default-deny, and this SDK
   * parks nothing — no queued decision, no synthesized denial, no local hold.
   */
  requested(
    params: ApprovalRequestParams,
    source: ApprovalOpeningSource,
  ): Promise<void> | undefined {
    // Recorded before the handler check and the stage latch, because an
    // opening nobody answers still has to be one a retraction can take back,
    // and a second release that overtakes while a dialog stands needs its
    // opening on the ledger too (#147516). The fold may already have recorded
    // a notification, which the ledger takes twice harmlessly; a stale or
    // still-provisional server request stops here.
    const noted = this.#presentations.noteRequested(params.approvalId, params.viewCursor, source);
    if (!noted) return undefined;
    const generation = this.#presentations.generation(params.approvalId);
    // An opening claim waits for a decide already on the wire, the way a
    // stage update does: the ack may settle the very stage it would ask
    // about, restored or distinct. The wait starts when the decide is sent,
    // so it never makes a second ask wait for an open dialog.
    const acked = this.#inFlightStages.get(ApprovalRouter.#stageKey(params));
    if (acked !== undefined) return this.#afterAck(acked, params, generation);
    return this.#claim(params, generation);
  }

  /**
   * Claim one stage of one presentation for the handler. Separate from
   * {@link requested} because a stage update carries its own cursor, and
   * recording that as an opening would be a lie about what presented the card.
   *
   * The liveness check lives here, not in callers, so a claim delayed past
   * our own ack fails on its own when a retraction or a `terminal: true` ack
   * landed in between (#144882). The same-stage latch used to cover a later
   * request by accident, but a new generation walks past it, and asking
   * about a closed approval could only bounce -32051.
   */
  #claim(params: ApprovalRequestParams, generation: number): Promise<void> | undefined {
    if (!this.#stillCurrent(params.approvalId, generation)) return undefined;
    const handler = this.#handler;
    if (handler === undefined) return undefined;
    if (this.#acknowledgedStages.has(ApprovalRouter.#stageKey(params))) return undefined;
    const stage = ApprovalRouter.#stageKey(params, generation);
    if (this.#decidedStages.has(stage)) return undefined;
    // Latched BEFORE the first await: a redelivery folded on the very next
    // frame must find the stage already claimed, and an `await` boundary here
    // would let both pass the check.
    this.#decidedStages.add(stage);
    return this.#decide(params, handler, generation);
  }

  /**
   * An `approval/updated` folded onto a STILL-PENDING approval (#36949).
   *
   * A multi-stage approval advances `currentRequirementId` through this frame
   * ALONE on the notification plane — the SS5.6 item-3 re-issue on stage
   * advance is the `approval/request` server request, which reaches this
   * router only through `Session.apply` (a `MuseClient`-owned connection
   * delivers it; a bare `Connection` answers it `-32601`) — so waiting for a
   * re-issued `approval/requested` notification leaves the new stage undecided
   * and the turn pending forever.
   *
   * The update alone carries none of the request-shape members the handler is
   * typed on, but the fold retains the original request and every identity
   * member is stable across the stages of ONE approval, so the merged request
   * below is honest (`REFRESH_FROM_*` above pins the split). Claiming it
   * reuses the per-stage latch, so an update whose requirement was already
   * decided — and any later re-issued request for the stage this update
   * decided — authors nothing.
   */
  updated(
    requested: DeepReadonly<ApprovalRequestParams>,
    params: ApprovalUpdatedParams,
  ): Promise<void> | undefined {
    // `alreadyTerminal` says the host holds a durable terminal whose resolve
    // frame has not landed yet; a decision against it can only bounce -32051,
    // so asking the consumer for one would be a pointless question.
    if (params.change.kind === "alreadyTerminal") return undefined;
    const refreshed: ApprovalRequestParams = {
      approvalId: requested.approvalId,
      availableChoices: params.availableChoices,
      currentRequirementId: params.currentRequirementId,
      itemId: requested.itemId,
      judgeEscalated: requested.judgeEscalated,
      protectedWrite: requested.protectedWrite,
      rawArgs: requested.rawArgs,
      sessionId: params.sessionId,
      sourceRange: params.sourceRange,
      subject: params.subject,
      taskId: requested.taskId,
      toolCallId: requested.toolCallId,
      toolName: requested.toolName,
      turnId: requested.turnId,
      viewCursor: params.viewCursor,
    };
    // Omitted rather than nulled, like `feedback` above: absent on the
    // parent's own approvals by contract (#36182 `skip_serializing_if`).
    if (params.subagentOrigin !== undefined) refreshed.subagentOrigin = params.subagentOrigin;
    // A Computer Use card's facts belong to the call, so they stay with the
    // retained request across stages; omitted when absent.
    if (requested.cuaCardFacts !== undefined) {
      refreshed.cuaCardFacts = requested.cuaCardFacts as ApprovalRequestParams["cuaCardFacts"];
    }
    // The escalation reason belongs to the call, so it stays with the
    // retained request across stages; omitted when absent.
    if (requested.reviewerReason !== undefined) {
      refreshed.reviewerReason = requested.reviewerReason as ApprovalRequestParams["reviewerReason"];
    }
    // Captured now, while the fold still holds this presentation: the wait
    // below can span a retraction, and the stage the judge has since taken
    // isn't this client's to present.
    const generation = this.#presentations.generation(requested.approvalId);
    const acked = this.#inFlight.get(requested.approvalId);
    if (acked !== undefined) return this.#afterAck(acked, refreshed, generation);
    return this.#claim(refreshed, generation);
  }

  /** {@link updated}'s same-chunk arm: decide only once our own ack is in. */
  async #afterAck(
    acked: Promise<void>,
    refreshed: ApprovalRequestParams,
    generation: number,
  ): Promise<void> {
    await acked;
    await this.#claim(refreshed, generation);
  }

  /**
   * Whether work started for a presentation may still act on it: no
   * retraction has taken it back, and our own `terminal: true` ack hasn't
   * closed the whole approval. Both can land while a claim waits or a
   * handler is open, so every recheck asks both questions.
   */
  #stillCurrent(approvalId: string, generation: number): boolean {
    return (
      this.#presentations.generation(approvalId) === generation &&
      !this.#terminalApprovals.has(approvalId)
    );
  }

  static #stageKey(params: ApprovalRequestParams, generation?: number): string {
    const requirement = params.currentRequirementId;
    const stage = `${params.approvalId} ${requirement.approvalId}:${String(requirement.sourceIndex)}`;
    return generation === undefined ? stage : `${stage}:${String(generation)}`;
  }

  async #decide(
    params: ApprovalRequestParams,
    handler: ApprovalHandler,
    generation: number,
  ): Promise<void> {
    const connection = this.#connection;
    // Checked BEFORE the handler runs: asking a consumer to decide and then
    // dropping the answer is worse than not asking, and on a fold-only session
    // that is all this could do.
    if (connection === undefined) {
      // A plain `Error`: constructing fold-only and then registering a decide
      // handler is API misuse, not the foreign-frame STATE
      // `MuseForeignSessionError` names — a typed class here would send an
      // embedder's routing-bug branch chasing a session mismatch that never
      // happened.
      this.#report({
        approvalId: params.approvalId,
        error: new Error(
          "approval/decide needs a connection; this Session was constructed fold-only",
        ),
        kind: "submitFailed",
      });
      return;
    }

    let decision: ApprovalDecisionInput;
    try {
      decision = await handler(params);
    } catch (error) {
      // A handler a retraction or our own terminal ack overtook reports
      // nothing, the same as one that answered: its question is gone.
      if (!this.#stillCurrent(params.approvalId, generation)) return;
      this.#report({ approvalId: params.approvalId, error, kind: "handlerThrew" });
      return;
    }
    // Checked as soon as the handler settles, before the choice is validated.
    // An answer to a retracted card mustn't decide the card the judge hands
    // back at the same requirement, and an answer claimed before our own
    // `terminal: true` ack landed mustn't decide an approval this client
    // knows the host closed. This check alone can't carry that promise to
    // the wire, though, so the connection asks the same question again when
    // its write tail reaches the frame.
    if (!this.#stillCurrent(params.approvalId, generation)) return;

    const availableChoiceIds = params.availableChoices.map((choice) => choice.choiceId);
    const chosen = params.availableChoices.find((choice) => choice.choiceId === decision.choiceId);
    if (chosen === undefined) {
      // D-006 select-never-create, enforced on THIS side of the transport. An
      // invented choice bounces -32052 a round trip later, by which time the
      // stage may have advanced — so the diagnosis a consumer would actually
      // see is a stale-requirement error about a frame it should never have
      // sent.
      this.#report({
        approvalId: params.approvalId,
        availableChoiceIds,
        choiceId: decision.choiceId,
        kind: "unofferedChoice",
      });
      return;
    }
    if (decision.feedback != null && chosen.acceptsFeedback !== true) {
      // The host refuses feedback on any other choice (-32052) and keeps its
      // approval open, so refuse it here and answer with the offered reject
      // instead, the choice the Rust SDK sends too: the approval closes and
      // the host's turn goes on. With neither a `denied` nor an `abort`
      // choice, nothing is sent.
      this.#report({
        approvalId: params.approvalId,
        choiceId: decision.choiceId,
        feedbackChoiceIds: params.availableChoices
          .filter((choice) => choice.acceptsFeedback === true)
          .map((choice) => choice.choiceId),
        kind: "feedbackNotAccepted",
      });
      const reject =
        params.availableChoices.find((choice) => choice.decision === "denied") ??
        params.availableChoices.find((choice) => choice.decision === "abort");
      if (reject === undefined) return;
      decision = { choiceId: reject.choiceId };
    }

    const decideParams: DecideParams = {
      approvalId: params.approvalId,
      choiceId: decision.choiceId,
      // Echoed from the request, never remembered: SS5.4 makes a stale value a
      // -32053, and the request in hand is the only current statement of it.
      requirementId: params.currentRequirementId,
      sessionId: this.#sessionId,
    };
    // Loose guard, and omitted rather than nulled (SS1.2): `feedback` is valid
    // only on choices with `acceptsFeedback`, so an explicit null forwarded by
    // a plain-JS caller would be rejected by the host.
    if (decision.feedback != null) decideParams.feedback = decision.feedback;

    // The wait covers only this round trip: an update for this approval read
    // before the ack lands waits for it (see `#inFlight`).
    const approvalId = params.approvalId;
    let settle!: () => void;
    const acked = new Promise<void>((resolve) => {
      settle = resolve;
    });
    this.#inFlight.set(approvalId, acked);
    const stage = ApprovalRouter.#stageKey(params);
    this.#inFlightStages.set(stage, acked);
    try {
      // No explicit `commandId`: unlike `sendUserTurn`, nothing here needs the
      // id before the ack, so the connection mints and stamps it — and its own
      // SS3.1.1 retry then reuses that id for free. The currency predicate
      // rides into the write tail, because this decide can queue behind a
      // slow frame, or wait out a nothing-admitted backoff and then queue,
      // while a retraction or our own terminal ack lands. Only a frame the
      // tail already handed to the transport keeps its receipt handling,
      // since the host may hold that one.
      const ack = await connection[commandWhileCurrent]("approval/decide", decideParams, () =>
        this.#stillCurrent(approvalId, generation),
      );
      // A dropped decide isn't a failure to report: its question is gone,
      // exactly as when the handler itself was overtaken.
      if (ack !== commandDropped) this.#acknowledgedStages.add(ApprovalRouter.#stageKey(params));
      if (ack !== commandDropped && ack.terminal === true) {
        // A `terminal: true` ack closed the WHOLE approval; remember it so
        // the trailing stale-frontier update #37538 permits cannot re-prompt.
        this.#terminalApprovals.add(approvalId);
      }
    } catch (error) {
      this.#report({ approvalId, error, kind: "submitFailed" });
    } finally {
      settle();
      if (this.#inFlight.get(approvalId) === acked) this.#inFlight.delete(approvalId);
      if (this.#inFlightStages.get(stage) === acked) this.#inFlightStages.delete(stage);
    }
  }

  #report(failure: ApprovalFailure): void {
    try {
      this.#onFailure?.(failure);
    } catch {
      // The consumer's failure OBSERVER threw. Swallowed, deliberately: a
      // rejection escaping here rides `SessionApplyOutcome.io`, whose contract
      // is "IT NEVER REJECTS" — and since most consumers never await `io`, it
      // would surface as an unhandled rejection that kills the embedder, the
      // exact failure that contract exists to prevent. The failure itself was
      // already handed to the observer; there is no one left to tell.
    }
  }
}
