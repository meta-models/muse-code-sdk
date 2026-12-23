/**
 * #147516: a reserved `approval/request` can overtake the view frames that
 * opened it, so a release can arrive before its own `approval/reviewing`.
 *
 * Cursor equality alone can't tell that inverted release from a genuine
 * retraction, but the ordered view stream can once `approval/requested`
 * arrives. The ledger therefore retracts an opening that came only from the
 * server request provisionally: the card comes down and the generation bumps
 * either way, and the notification for that same cursor restores it. A
 * genuinely retracted card never gets that notification, because its
 * requested frame drained before the subscription existed.
 *
 * Every arm drives `Session.apply` in one explicit order and asserts what
 * reached the handler and the wire. The resume and reload integrations live
 * with their own suites, where their helpers are.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { Connection, Session } from "../src/index.js";
import type { ApprovalFailure } from "../src/index.js";
import {
  answer,
  answerError,
  FakeDuplex,
  sentFrame,
  sentParams,
  settleMicrotasks,
  waitForWrites,
} from "./helpers/fake-duplex.js";
import type {
  ApprovalChoice,
  ApprovalRequestParams,
  ApprovalUpdatedParams,
  SourceRange,
} from "@muse-code/msp";

const ARM_TIMEOUT = 10_000;
const SESSION = "s-1";
const REASON = "pipes a downloaded script into sh";
const SOURCE: SourceRange = {
  first: { recordIndex: 0, streamOffset: 0 },
  last: { recordIndex: 0, streamOffset: 0 },
  stream: { kind: "run", runId: "r-1" },
} as unknown as SourceRange;
const CHOICES: ApprovalChoice[] = [
  { choiceId: "allow_once", decision: "approved", label: "Allow once", scope: "once" },
  { acceptsFeedback: true, choiceId: "deny", decision: "denied", label: "Deny", scope: "once" },
];

function requested(overrides: Partial<ApprovalRequestParams> = {}): {
  readonly method: "approval/requested";
  readonly params: ApprovalRequestParams;
} {
  const approvalId = overrides.approvalId ?? "a-1";
  return {
    method: "approval/requested",
    params: {
      approvalId,
      availableChoices: CHOICES,
      currentRequirementId: { approvalId, sourceIndex: 0 },
      itemId: "i-1",
      judgeEscalated: false,
      protectedWrite: false,
      rawArgs: "{}",
      sessionId: SESSION,
      sourceRange: SOURCE,
      subject: { kind: "shell", command: "ls" },
      taskId: "task-1",
      toolCallId: "call-1",
      toolName: "shell",
      turnId: "turn-1",
      viewCursor: "v:1",
      ...overrides,
    },
  };
}

/** The judge's release: the same approval, handed back with its reason. */
function release(viewCursor: string, overrides: Partial<ApprovalRequestParams> = {}) {
  return requested({ judgeEscalated: true, reviewerReason: REASON, viewCursor, ...overrides });
}

function reviewing(overrides: Partial<ApprovalRequestParams>) {
  return { method: "approval/reviewing" as const, params: requested(overrides).params };
}

/** The server request carrying the same params as its notification twin. */
function serverRequest(frame: { readonly params: ApprovalRequestParams }) {
  return { method: "approval/request", params: frame.params };
}

function updated(kind: string, viewCursor: string, sourceIndex = 0) {
  return {
    method: "approval/updated" as const,
    params: {
      approvalId: "a-1",
      availableChoices: CHOICES,
      change:
        kind === "stageResolved"
          ? {
              choiceId: "allow_once",
              decision: "approved",
              kind,
              requirementId: { approvalId: "a-1", sourceIndex: 0 },
            }
          : { kind },
      currentRequirementId: { approvalId: "a-1", sourceIndex },
      sessionId: SESSION,
      sourceRange: SOURCE,
      subject: { kind: "shell", command: "ls" },
      viewCursor,
    } as unknown as ApprovalUpdatedParams,
  };
}

function resolved(viewCursor: string) {
  return {
    method: "approval/resolved",
    params: {
      approvalId: "a-1",
      decidedByCommandId: "mint-0",
      decision: "approved",
      itemId: "i-1",
      policyResult: { kind: "allowed" },
      resolvedBy: { kind: "client" },
      sessionId: SESSION,
      sourceRange: SOURCE,
      stageEvidence: [],
      turnId: "turn-1",
      viewCursor,
    },
  } as unknown as Parameters<Session<string>["apply"]>[0];
}

function wired(): { readonly session: Session<string>; readonly transport: FakeDuplex } {
  const transport = new FakeDuplex();
  const minted: string[] = [];
  const connection = new Connection(transport, {
    mintCommandId: () => {
      const id = `mint-${minted.length}`;
      minted.push(id);
      return id;
    },
  });
  return {
    session: new Session<string>({ sessionId: SESSION, durability: { kind: "durable" }, connection }),
    transport,
  };
}

/**
 * A handler that parks every ask until the test answers it by index, so an
 * arm can hold one presentation open while the next frames fold.
 */
function gated(session: Session<string>): {
  readonly seen: ApprovalRequestParams[];
  readonly failures: ApprovalFailure[];
  readonly answerAsk: (index: number, choiceId: string) => void;
} {
  const seen: ApprovalRequestParams[] = [];
  const failures: ApprovalFailure[] = [];
  const gates: Array<(decision: { choiceId: string }) => void> = [];
  session.onApprovalError((failure) => failures.push(failure));
  session.onApproval((request) => {
    seen.push(request);
    return new Promise<{ choiceId: string }>((resolve) => gates.push(resolve));
  });
  return {
    seen,
    failures,
    answerAsk: (index, choiceId) => {
      const gate = gates[index];
      assert.ok(gate !== undefined, `ask ${index} is open`);
      gate({ choiceId });
    },
  };
}

function decideResult(commandId: string, terminal = true): Record<string, unknown> {
  return { approvalId: "a-1", commandId, status: "accepted", terminal };
}

test(
  "#147516: the requested notification restores a release the server request delivered first",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The live race in the wire's own order: the release's `approval/request`
    // at v:7 overtakes the backlog holding reviewing v:5, the completion v:6
    // and requested v:7. The dialog still comes down on the reviewing frame,
    // because at that moment the client can't yet tell this from a genuine
    // retraction, and an answer given in the window decides nothing.
    const { session, transport } = wired();
    const { seen, failures, answerAsk } = gated(session);

    const first = session.apply(serverRequest(release("v:7")));
    assert.equal(seen.length, 1, "the overtaking request asks first");
    assert.deepEqual(session.fold.pendingApprovals(), [], "a server request lists nothing");

    const review = reviewing({ viewCursor: "v:5" });
    assert.deepEqual(session.apply(review).fold, { kind: "approvalReviewing", approvalId: "a-1" });
    assert.deepEqual(session.apply(updated("reviewCompleted", "v:6")).fold, {
      kind: "ignoredStaleFrame",
      method: "approval/updated",
      id: "a-1",
    });
    // A request repeat can't restore its own opening: only the ordered
    // stream settles which side of the review this cursor sits on.
    session.apply(serverRequest(release("v:7")));
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the request repeat asks nothing in the window");

    answerAsk(0, "allow_once");
    await first.io;
    assert.equal(transport.writes.length, 0, "the window's answer sends nothing");

    const restored = session.apply(release("v:7"));
    assert.equal(restored.fold.kind, "approvalPending", "stream order restores the opening");
    assert.deepEqual(session.fold.pendingApprovals().map((a) => a.approvalId), ["a-1"]);
    assert.equal(seen.length, 2, "the restored card reaches the handler again");
    assert.equal(seen[1]?.viewCursor, "v:7");
    assert.equal(seen[1]?.reviewerReason, REASON);

    answerAsk(1, "deny");
    await waitForWrites(transport, 1);
    assert.equal(sentFrame(transport, 0)["method"], "approval/decide");
    assert.equal(sentParams(transport, 0)["choiceId"], "deny", "only the restored ask decides");
    answer(transport, 0, decideResult("mint-0"));
    await restored.io;
    assert.deepEqual(failures, [], "dropping the window's answer isn't a failure");
  },
);

test(
  "#147516: a genuine retraction stays retracted until the release's distinct cursor",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The control the fix must not break. A restored card often arrives only
    // as a re-issued request, and the reviewing frame after it is the judge
    // really taking it back. Its requested frame drained before the
    // subscription existed, so no notification ever restores v:1.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    const first = session.apply(serverRequest(requested()));
    assert.equal(seen.length, 1);
    assert.deepEqual(session.apply(reviewing({ viewCursor: "v:2" })).fold, {
      kind: "approvalReviewing",
      approvalId: "a-1",
    });
    session.apply(serverRequest(requested()));
    await settleMicrotasks();
    assert.equal(seen.length, 1, "a request repeat doesn't bring the card back");
    assert.deepEqual(session.fold.pendingApprovals(), [], "the card stays down through the review");

    const released = session.apply(release("v:3"));
    assert.equal(released.fold.kind, "approvalPending");
    assert.equal(seen.length, 2, "the distinct release asks again");
    assert.equal(seen[1]?.reviewerReason, REASON);
    answerAsk(1, "deny");
    await waitForWrites(transport, 1);
    assert.equal(sentParams(transport, 0)["choiceId"], "deny");
    answer(transport, 0, decideResult("mint-0"));
    await released.io;

    answerAsk(0, "allow_once");
    await first.io;
    await settleMicrotasks();
    assert.equal(transport.writes.length, 1, "the retracted handler sends nothing");
  },
);

test(
  "#147516: a second review retracts a restored opening for good and the next release only provisionally",
  { timeout: ARM_TIMEOUT },
  async () => {
    // Two cycles, with both kinds of opening live at once. When the second
    // reviewing frame lands, v:7 is view-seen and v:12 came only from a
    // server request, so the partition has to be per opening: v:7 must never
    // come back, and v:12 must.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(release("v:7")));
    session.apply(reviewing({ viewCursor: "v:5" }));
    session.apply(release("v:7"));
    assert.equal(seen.length, 2, "the first restore asks again");

    // The next release's request overtakes its review too. The stage latch
    // keeps it from asking beside the restored card, but the ledger still
    // has to remember where its opening came from.
    session.apply(serverRequest(release("v:12")));
    assert.equal(seen.length, 2, "one stage asks once per presentation");
    assert.deepEqual(session.apply(reviewing({ viewCursor: "v:10" })).fold, {
      kind: "approvalReviewing",
      approvalId: "a-1",
    });
    assert.deepEqual(session.fold.pendingApprovals(), []);
    assert.deepEqual(session.apply(release("v:7")).fold, {
      kind: "ignoredStaleFrame",
      method: "approval/requested",
      id: "a-1",
    });

    const restored = session.apply(release("v:12"));
    assert.equal(restored.fold.kind, "approvalPending", "the request-only opening restores");
    assert.equal(seen.length, 3);
    assert.equal(seen[2]?.viewCursor, "v:12");
    answerAsk(2, "deny");
    await waitForWrites(transport, 1);
    assert.equal(sentParams(transport, 0)["choiceId"], "deny");
    answer(transport, 0, decideResult("mint-0"));
    await restored.io;

    answerAsk(0, "allow_once");
    answerAsk(1, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 1, "neither earlier presentation decides");
  },
);

test(
  "#147516: a stage re-ask keeps the restored cursor and still gets its own decision",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The pending projection advances the requirement in place and keeps the
    // opening cursor, so the stage re-ask for stage 1 carries v:7 again. A
    // restore that left v:7 retracted would strand the second stage instead.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(release("v:7")));
    session.apply(reviewing({ viewCursor: "v:5" }));
    session.apply(release("v:7"));
    assert.equal(seen.length, 2);
    answerAsk(1, "allow_once");
    await waitForWrites(transport, 1);
    answer(transport, 0, decideResult("mint-0", false));
    await settleMicrotasks();

    const stageTwo = { currentRequirementId: { approvalId: "a-1", sourceIndex: 1 } };
    const reasked = session.apply(serverRequest(release("v:7", stageTwo)));
    assert.equal(seen.length, 3, "the re-ask at the same cursor asks about stage 1");
    assert.equal(seen[2]?.currentRequirementId.sourceIndex, 1);
    // The stage update carries the same stage through the notification
    // plane, and the latch keeps it from asking a second time.
    session.apply(updated("stageResolved", "v:8", 1));
    await settleMicrotasks();
    assert.equal(seen.length, 3);

    answerAsk(2, "deny");
    await waitForWrites(transport, 2);
    assert.deepEqual(sentParams(transport, 1)["requirementId"], { approvalId: "a-1", sourceIndex: 1 });
    assert.equal(sentParams(transport, 1)["choiceId"], "deny");
    answer(transport, 1, decideResult("mint-1"));
    await reasked.io;
    answerAsk(0, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 2);
  },
);

test(
  "#147516: an approval closed during the window isn't asked about again",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The first handler can answer fast enough that its decide reaches the
    // host and closes the approval before the backlog drains. The fold
    // doesn't know the ack, so the restore re-lists the card the way a paged
    // release already does, but the router must not ask about it.
    const { session, transport } = wired();
    const seen: ApprovalRequestParams[] = [];
    session.onApproval((request) => {
      seen.push(request);
      return { choiceId: "deny" };
    });

    const first = session.apply(serverRequest(release("v:7")));
    await waitForWrites(transport, 1);
    answer(transport, 0, decideResult("mint-0")); // terminal: true
    await first.io;

    session.apply(reviewing({ viewCursor: "v:5" }));
    const restored = session.apply(release("v:7"));
    assert.equal(restored.fold.kind, "approvalPending", "the fold restores what it can't know closed");
    // Assert before awaiting its `io`, since a regression's decide pends.
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the closed approval doesn't ask again");
    assert.equal(transport.writes.length, 1);
    await restored.io;

    session.apply(resolved("v:8"));
    assert.deepEqual(session.fold.pendingApprovals(), []);
    assert.deepEqual(session.apply(release("v:7")).fold, {
      kind: "ignoredStaleFrame",
      method: "approval/requested",
      id: "a-1",
    });
  },
);

test(
  "#147516: a settlement before the notification keeps a provisional opening settled",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The provisional set sits behind the fold's resolved guard, not beside
    // it. Whatever order a hand-fed page uses, a settled approval has no
    // second resolution coming and must not pend again.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    const first = session.apply(serverRequest(release("v:7")));
    session.apply(reviewing({ viewCursor: "v:5" }));
    session.apply(resolved("v:8"));
    assert.deepEqual(session.apply(release("v:7")).fold, {
      kind: "ignoredStaleFrame",
      method: "approval/requested",
      id: "a-1",
    });
    session.apply(serverRequest(release("v:7")));
    await settleMicrotasks();
    assert.equal(seen.length, 1);
    assert.deepEqual(session.fold.pendingApprovals(), []);

    answerAsk(0, "allow_once");
    await first.io;
    assert.equal(transport.writes.length, 0);
  },
);

test(
  "#147516: a child approval restores on the parent with its origin intact",
  { timeout: ARM_TIMEOUT },
  async () => {
    // A child's frames project onto the parent's subscription with the
    // parent's session id and the child's cursor. The ledger compares
    // cursors only for equality and the queue stays in enqueue order, so the
    // child's stream settles the question the same way the parent's does.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);
    const origin = { childRunId: "run-9", childSessionId: "s-child", subagentId: "sub-1" };
    const child = (viewCursor: string) => release(viewCursor, { subagentOrigin: origin });

    session.apply(serverRequest(child("v:s-child:7")));
    assert.equal(seen.length, 1);
    session.apply(reviewing({ viewCursor: "v:s-child:5", subagentOrigin: origin }));
    const restored = session.apply(child("v:s-child:7"));
    assert.equal(restored.fold.kind, "approvalPending");
    assert.equal(seen.length, 2);
    assert.deepEqual(seen[1]?.subagentOrigin, origin);

    answerAsk(1, "deny");
    await waitForWrites(transport, 1);
    assert.equal(sentParams(transport, 0)["sessionId"], SESSION, "the parent decides it");
    answer(transport, 0, decideResult("mint-0"));
    await restored.io;
    answerAsk(0, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 1);
  },
);

test(
  "#147516: a gap fill restores a request that landed before the marker",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The request overtook the queue before it collapsed, so the opening is
    // request-only when the page splices reviewing, the completion and
    // requested back into fold order. The buffered live twin and the buffered
    // request repeat must not ask a third time between them. This doesn't
    // cover a collapse that drops the reviewing frame itself, which no
    // ledger can see; protecting that frame in the queue is its own fix.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(release("v:7")));
    assert.equal(seen.length, 1);
    const gap = session.apply({ method: "view/gap", params: { after: "v:1", next: "v:7", sessionId: SESSION } });
    await waitForWrites(transport, 1);
    assert.equal(sentFrame(transport, 0)["method"], "view/page");
    assert.equal(session.apply(release("v:7")).fold.kind, "bufferedDuringGap");
    assert.equal(session.apply(serverRequest(release("v:7"))).fold.kind, "bufferedDuringGap");

    answer(transport, 0, {
      events: [reviewing({ viewCursor: "v:5" }), updated("reviewCompleted", "v:6"), release("v:7")],
      nextCursor: "v:7",
    });
    await settleMicrotasks();
    assert.deepEqual(session.fold.pendingApprovals().map((a) => a.approvalId), ["a-1"], "the page restores it");
    assert.equal(seen.length, 2, "the restored card asks once, twins included");
    assert.equal(session.fold.current, true);

    answerAsk(1, "deny");
    await waitForWrites(transport, 2);
    assert.equal(sentFrame(transport, 1)["method"], "approval/decide");
    assert.equal(sentParams(transport, 1)["choiceId"], "deny");
    answer(transport, 1, decideResult("mint-0"));
    await gap.io;
    answerAsk(0, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 2, "the first presentation still sends nothing");
  },
);

test(
  "#147516: a replayed opening under genuine review comes back down on the reviewing repeat",
  { timeout: ARM_TIMEOUT },
  async () => {
    // A page or a replay isn't the live stream's evidence. This card was
    // re-issued request-only and the judge really holds it, and then a
    // second resume of the same session from an older cursor replays the
    // requested frame at v:2 before the reviewing frame at v:5 that this
    // ledger already saw. The SDKs can't mark that suffix as a page on its
    // way in, so the ledger settles it in stream order instead: the repeat
    // of the reviewing cursor that withdrew a restored opening takes it
    // back, and an answer to the flicker decides nothing.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(requested({ viewCursor: "v:2" })));
    assert.equal(seen.length, 1);
    const review = reviewing({ viewCursor: "v:5" });
    session.apply(review);
    assert.deepEqual(session.fold.pendingApprovals(), []);

    // The replay, in view order: opening first, review second.
    session.apply(requested({ viewCursor: "v:2" }));
    assert.deepEqual(session.apply(review).fold, { kind: "approvalReviewing", approvalId: "a-1" });
    assert.deepEqual(session.fold.pendingApprovals(), [], "the card stays down through the review");
    for (let index = 0; index < seen.length; index += 1) answerAsk(index, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 0, "no answer to a held card decides it");

    const released = session.apply(release("v:8"));
    assert.equal(released.fold.kind, "approvalPending", "the distinct release still presents");
    answerAsk(seen.length - 1, "deny");
    await waitForWrites(transport, 1);
    assert.equal(sentParams(transport, 0)["choiceId"], "deny");
    answer(transport, 0, decideResult("mint-0"));
    await released.io;
  },
);

test(
  "#147516: a replay of an inverted release ends with the card presented",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The other side of the repeat rule. A replay that serves a genuinely
    // inverted release in view order shows the reviewing frame first and
    // the requested frame second, so whatever the repeat took down, the
    // opening behind it in the same segment restores. A repeat that made
    // the opening permanent would strand the card here instead.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(release("v:7")));
    const review = reviewing({ viewCursor: "v:5" });
    session.apply(review);
    session.apply(release("v:7"));
    assert.equal(seen.length, 2, "the live restore asks again");

    session.apply(review);
    const replayed = session.apply(release("v:7"));
    assert.equal(replayed.fold.kind, "approvalPending");
    assert.deepEqual(session.fold.pendingApprovals().map((a) => a.approvalId), ["a-1"]);
    assert.ok(seen.length >= 2);
    answerAsk(seen.length - 1, "deny");
    await waitForWrites(transport, 1);
    assert.equal(sentParams(transport, 0)["choiceId"], "deny", "the last presentation decides");
    answer(transport, 0, decideResult("mint-0"));
    await replayed.io;
    assert.equal(transport.writes.length, 1);
  },
);

test(
  "#147516: a stage acknowledged before the restoration isn't asked about again",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The decide response advances past ordinary backlog too, so a handler
    // can answer the first stage successfully while the reviewing frame is
    // still queued. The stage latch includes the generation and the bump
    // walks past it, which is why this needs its own record: the fold entry
    // comes back, the settled stage doesn't, and the next stage still asks.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    const first = session.apply(serverRequest(release("v:7")));
    answerAsk(0, "allow_once");
    await waitForWrites(transport, 1);
    answer(transport, 0, decideResult("mint-0", false));
    await first.io;

    session.apply(reviewing({ viewCursor: "v:5" }));
    const restored = session.apply(release("v:7"));
    assert.equal(restored.fold.kind, "approvalPending", "the fold entry comes back");
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the acknowledged stage isn't asked about again");

    session.apply(updated("stageResolved", "v:8", 1));
    await settleMicrotasks();
    assert.equal(seen.length, 2, "the next stage still gets its decision");
    assert.equal(seen[1]?.currentRequirementId.sourceIndex, 1);
    answerAsk(1, "deny");
    await waitForWrites(transport, 2);
    answer(transport, 1, decideResult("mint-1"));
    await restored.io;
  },
);

test(
  "#147516: an acknowledgement landing after the retraction still settles its stage",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The same race with the ack later: the decide is already on the wire
    // when the reviewing frame lands, and the restoring notification beats
    // the response back. The restored claim has to wait for that ack the way
    // a stage update already does, or it would ask about a stage the host
    // is in the middle of accepting.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    const first = session.apply(serverRequest(release("v:7")));
    answerAsk(0, "allow_once");
    await waitForWrites(transport, 1);
    session.apply(reviewing({ viewCursor: "v:5" }));
    const restored = session.apply(release("v:7"));
    assert.equal(restored.fold.kind, "approvalPending");
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the restored claim waits for the decide on the wire");

    answer(transport, 0, decideResult("mint-0", false));
    await first.io;
    await restored.io;
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the acknowledged stage stays settled");

    session.apply(updated("stageResolved", "v:8", 1));
    await settleMicrotasks();
    assert.equal(seen.length, 2, "the next stage still asks");
    answerAsk(1, "deny");
    await waitForWrites(transport, 2);
    answer(transport, 1, decideResult("mint-1"));
  },
);

test(
  "#147516: a replay stopping between the reviewing repeat and the opening leaves the card down",
  { timeout: ARM_TIMEOUT },
  async () => {
    // The replay guard's other cut-off direction, pinned rather than
    // implied. A segment that serves the reviewing repeat and then stops —
    // a disconnect, or a collapse whose fill hasn't run — leaves an inverted
    // release down until its opening arrives again.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(release("v:7")));
    const review = reviewing({ viewCursor: "v:5" });
    session.apply(review);
    session.apply(release("v:7"));
    assert.equal(seen.length, 2, "replaying an inverted release asks again under a bumped generation");

    assert.deepEqual(session.apply(review).fold, { kind: "approvalReviewing", approvalId: "a-1" });
    assert.deepEqual(session.fold.pendingApprovals(), [], "the cut-off segment leaves the card down");
    for (let index = 0; index < seen.length; index += 1) answerAsk(index, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 0, "neither earlier answer decides it");

    const again = session.apply(release("v:7"));
    assert.equal(again.fold.kind, "approvalPending", "the opening arriving again restores it");
    answerAsk(seen.length - 1, "deny");
    await waitForWrites(transport, 1);
    answer(transport, 0, decideResult("mint-0"));
    await again.io;
  },
);

test(
  "#147516: a replay stopping between the opening and the review leaves a held card presented",
  { timeout: ARM_TIMEOUT },
  async () => {
    // And the first cut-off direction in its own arm: the segment serves a
    // genuinely held card's opening and stops before the review, so the card
    // stands presented until that review arrives. Nothing in the ledger can
    // know the segment ended, which is why the residual is stated.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);

    session.apply(serverRequest(requested({ viewCursor: "v:2" })));
    const review = reviewing({ viewCursor: "v:5" });
    session.apply(review);
    session.apply(requested({ viewCursor: "v:2" }));
    assert.deepEqual(
      session.fold.pendingApprovals().map((a) => a.approvalId),
      ["a-1"],
      "the cut-off segment leaves the held card presented",
    );
    assert.equal(seen.length, 2);

    session.apply(review);
    assert.deepEqual(session.fold.pendingApprovals(), [], "the review arriving takes it back");
    for (let index = 0; index < seen.length; index += 1) answerAsk(index, "allow_once");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 0);
  },
);

test(
  "#147516: a failed decide leaves the restored stage presentable",
  { timeout: ARM_TIMEOUT },
  async () => {
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);
    const first = session.apply(serverRequest(release("v:7")));
    answerAsk(0, "allow_once");
    await waitForWrites(transport, 1);
    session.apply(reviewing({ viewCursor: "v:5" }));
    const restored = session.apply(release("v:7"));
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the restored claim waits for the wire");
    answerError(transport, 0, { code: -32053, message: "stale requirementId", data: { kind: "invalidParams" } });
    await first.io;
    await settleMicrotasks();
    assert.equal(seen.length, 2, "a failed decide doesn't settle the stage");
    answerAsk(1, "deny");
    await waitForWrites(transport, 2);
    assert.equal(sentParams(transport, 1)["choiceId"], "deny");
    answer(transport, 1, decideResult("mint-1"));
    await restored.io;
  },
);

test(
  "#147516: a distinct release also waits for a decide on the wire",
  { timeout: ARM_TIMEOUT },
  async () => {
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);
    const first = session.apply(serverRequest(requested({ viewCursor: "v:2" })));
    answerAsk(0, "allow_once");
    await waitForWrites(transport, 1);
    session.apply(reviewing({ viewCursor: "v:5" }));
    const released = session.apply(release("v:8"));
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the distinct release waits too");
    answer(transport, 0, decideResult("mint-0", false));
    await first.io;
    await released.io;
    await settleMicrotasks();
    assert.equal(seen.length, 1, "the acknowledged stage doesn't ask again");
    assert.equal(transport.writes.length, 1);
  },
);

for (const order of ["request first", "notification first"] as const) {
  test(
    `#147516: both twins before a review make the opening view-seen (${order})`,
    { timeout: ARM_TIMEOUT },
    async () => {
      // The ordinary live path: whichever twin lands first, the stream has
      // delivered the opening, so the review retracts it for good and a
      // replayed notification reads stale.
      const { session } = wired();
      const { seen } = gated(session);
      const opening = requested({ viewCursor: "v:2" });
      if (order === "request first") {
        session.apply(serverRequest(opening));
        session.apply(opening);
      } else {
        session.apply(opening);
        session.apply(serverRequest(opening));
      }
      await settleMicrotasks();
      assert.equal(seen.length, 1);
      session.apply(reviewing({ viewCursor: "v:5" }));
      assert.deepEqual(session.apply(opening).fold, {
        kind: "ignoredStaleFrame",
        method: "approval/requested",
        id: "a-1",
      });
      await settleMicrotasks();
      assert.equal(seen.length, 1, "a held card doesn't flicker back on replay");
    },
  );
}

test(
  "#147516: a handler already open when a terminal ack lands sends no decide",
  { timeout: ARM_TIMEOUT },
  async () => {
    // A different stage doesn't wait for stage 0's decide, so its handler can
    // still be open when a terminal ack closes the whole approval. The
    // recheck after the handler is what keeps that answer off the wire.
    const { session, transport } = wired();
    const { seen, answerAsk } = gated(session);
    const first = session.apply(requested());
    answerAsk(0, "allow_once");
    await waitForWrites(transport, 1);
    session.apply(reviewing({ viewCursor: "v:2" }));
    const released = session.apply(
      release("v:3", { currentRequirementId: { approvalId: "a-1", sourceIndex: 1 } }),
    );
    await settleMicrotasks();
    assert.equal(seen.length, 2, "the next stage claims right away");
    answer(transport, 0, decideResult("mint-0"));
    await first.io;
    answerAsk(1, "deny");
    await settleMicrotasks();
    assert.equal(transport.writes.length, 1, "the closed approval gets no second decide");
    await released.io;
  },
);
