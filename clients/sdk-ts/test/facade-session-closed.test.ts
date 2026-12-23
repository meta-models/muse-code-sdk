/**
 * #107860 (owner D332, tdd SS2.6.2): a turn still running when its session
 * closes has ended. The host sends no `turn/completed` for it — a session the
 * host fail-stopped because its journal writer failed closes with
 * `session/closed {reason: "journalError"}` and nothing more — so a wait that
 * settles only on the turn's own terminal hangs forever. The wait settles as
 * failed, naming the close's reason; a turn that already ended keeps its
 * outcome.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import type { SessionClosedParams, SourceRange, TurnCompletedParams, TurnStartedParams } from "@muse-code/msp";

import { Session } from "../src/index.js";
import type { ViewEvent } from "../src/index.js";

const SOURCE: SourceRange = {
  first: { id: "e-1", sequence: 1 },
  last: { id: "e-1", sequence: 1 },
  stream: { id: "str-1", kind: "session" },
};
const SESSION = "s-1";

function session(): Session {
  return new Session({ sessionId: SESSION, durability: { kind: "durable" } });
}

function turnStarted(turnId: string, viewCursor: string): ViewEvent {
  const params: TurnStartedParams = { commandId: turnId, sessionId: SESSION, sourceRange: SOURCE, turnId, viewCursor };
  return { method: "turn/started", params };
}

function turnCompleted(turnId: string, viewCursor: string): ViewEvent {
  const params: TurnCompletedParams = { sessionId: SESSION, sourceRange: SOURCE, terminal: "completed", turnId, viewCursor };
  return { method: "turn/completed", params };
}

function closed(reason: string, viewCursor: string | null): { method: "session/closed"; params: SessionClosedParams } {
  return { method: "session/closed", params: { reason, sessionId: SESSION, viewCursor } };
}

/** The close's typed failure, read by name and members so this file builds before the type exists. */
function isClosedFailure(error: unknown, reason: string): boolean {
  return (
    error instanceof Error &&
    error.name === "MuseSessionClosedError" &&
    (error as Error & { reason?: unknown }).reason === reason &&
    (error as Error & { sessionId?: unknown }).sessionId === SESSION &&
    error.message.includes("resume the session")
  );
}

test("#107860: a running turn settles failed when its session closes for a journal error", { timeout: 5_000 }, async () => {
  const s = session();
  const turn = s.turn("t-1");
  s.apply(turnStarted("t-1", "v:1"));
  // No turn/completed follows: the host ended the session instead.
  s.apply(closed("journalError", "v:1"));
  await assert.rejects(turn.completed, (error) => isClosedFailure(error, "journalError"));
});

test("#107860: a turn not started yet settles failed too, and an unknown reason is kept verbatim", { timeout: 5_000 }, async () => {
  const s = session();
  const turn = s.turn("t-queued");
  s.apply(closed("someFutureReason", null));
  await assert.rejects(turn.completed, (error) => isClosedFailure(error, "someFutureReason"));
});

test("#107860: a turn that ended before the close keeps its outcome", { timeout: 5_000 }, async () => {
  const s = session();
  const turn = s.turn("t-done");
  s.apply(turnStarted("t-done", "v:1"));
  s.apply(turnCompleted("t-done", "v:2"));
  s.apply(closed("idle", "v:2"));
  const outcome = await turn.completed;
  assert.equal(outcome.kind, "completed");
});

test("#107860 review: a fold extension registered for session/closed still fires on the close", { timeout: 5_000 }, async () => {
  const seen: unknown[] = [];
  const s = new Session({
    sessionId: SESSION,
    durability: { kind: "durable" },
    extensions: [{ method: "session/closed", apply: (params: unknown) => void seen.push(params) }],
  });
  const turn = s.turn("t-1");
  s.apply(turnStarted("t-1", "v:1"));
  const outcome = s.apply(closed("journalError", "v:1"));
  assert.deepEqual(outcome.fold, { kind: "extension", method: "session/closed" });
  assert.deepEqual(seen, [{ reason: "journalError", sessionId: SESSION, viewCursor: "v:1" }]);
  await assert.rejects(turn.completed, (error) => isClosedFailure(error, "journalError"));
});

test("#107860 review: a turn claimed after its session closed settles failed instead of waiting forever", { timeout: 5_000 }, async () => {
  const s = session();
  s.apply(closed("journalError", null));
  // The turn/start ack landed after the close (the journalError timing).
  const late = s.turn("t-late");
  await assert.rejects(late.completed, (error) => isClosedFailure(error, "journalError"));
});

test("#107860 review: a close with no string reason fails the open turn with reason \"unknown\"", { timeout: 5_000 }, async () => {
  const s = session();
  const turn = s.turn("t-1");
  s.apply(turnStarted("t-1", "v:1"));
  s.apply({ method: "session/closed", params: { sessionId: SESSION, viewCursor: null } });
  await assert.rejects(turn.completed, (error) => isClosedFailure(error, "unknown"));
});

test("#107860 review: a close rejects the turn's items() and deltas() after their buffered values", { timeout: 5_000 }, async () => {
  const s = session();
  const turn = s.turn("t-1");
  s.apply(turnStarted("t-1", "v:1"));
  const items = turn.items();
  const deltas = turn.deltas();
  s.apply({
    method: "item/started",
    params: {
      sessionId: SESSION,
      sourceRange: SOURCE,
      viewCursor: "v:2",
      item: { itemId: "i-1", kind: "agentMessage", revision: 1, sessionId: SESSION, status: "inProgress", turnId: "t-1" },
    },
  } as unknown as ViewEvent);
  s.apply({
    method: "item/delta",
    params: { sessionId: SESSION, sourceRange: SOURCE, viewCursor: "v:3", itemId: "i-1", delta: "he", field: "text" },
  } as unknown as ViewEvent);
  s.apply(closed("journalError", "v:3"));

  const item = await items.next();
  assert.equal(item.done, false, "the item folded before the close still comes out");
  await assert.rejects(items.next(), (error) => isClosedFailure(error, "journalError"));
  const delta = await deltas.next();
  assert.equal(delta.done, false, "the delta folded before the close still comes out");
  await assert.rejects(deltas.next(), (error) => isClosedFailure(error, "journalError"));
});
