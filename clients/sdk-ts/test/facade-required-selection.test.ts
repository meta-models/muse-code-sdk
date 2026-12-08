/**
 * TEST-42624-10 (A — the client arms; #52255): the required-selection arm of
 * the stable TypeScript SDK facade (amendment 42624 § Compatibility).
 *
 * A caller that sets `requirePermissionProfile` alongside `permissionProfile`
 * requires its selection: the client proves the committed selection equals
 * the requested id — from the start result's own `session.permissionState`,
 * else a `session/read` read-back — and throws `PermissionProfileNotApplied`
 * instead of proceeding on the host default. The refused session is dropped
 * (no orphan); the caller resumes via the error's `sessionId` or starts
 * again: no auto-close, no auto-set, never a silent default.
 *
 * Causal, never time-based: every wait is `waitForWrites` / `settleMicrotasks` /
 * `settlement`.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { Connection, MspError, MuseClient, PermissionProfileNotApplied } from "../src/index.js";
import type { MuseClientOptions } from "../src/index.js";
import {
  answer,
  answerError,
  FakeDuplex,
  frame,
  sentFrame,
  sentParams,
  settleMicrotasks,
  settlement,
  waitForWrites,
} from "./helpers/fake-duplex.js";

const DURABLE: MuseClientOptions = { durability: { kind: "durable" } };
const REQUIRED = ":unrestricted";
const OTHER = ":ask-me";

function startResult(
  sessionId: string,
  permissionState?: Record<string, unknown> | null,
): Record<string, unknown> {
  const session: Record<string, unknown> = { sessionId, status: "idle" };
  if (permissionState !== undefined) session["permissionState"] = permissionState;
  return { session, viewCursor: "cursor-0" };
}

function readResult(
  sessionId: string,
  permissionState?: Record<string, unknown> | null,
): Record<string, unknown> {
  const session: Record<string, unknown> = { sessionId, status: "idle" };
  if (permissionState !== undefined) session["permissionState"] = permissionState;
  return {
    history: { mode: "none", items: [] },
    pendingRequests: [],
    session,
    viewCursor: "cursor-1",
  };
}

function triple(profileId: string | null): Record<string, unknown> {
  return { profileId, reviewerAuthority: "autoReview", reviewerAttached: true };
}

function notApplied(
  requested: string,
  served: string | null,
  sessionId: string,
): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.ok(error instanceof PermissionProfileNotApplied, `expected PermissionProfileNotApplied, got ${error}`);
    assert.equal(error.requested, requested);
    assert.equal(error.served, served);
    assert.equal(error.sessionId, sessionId);
    return true;
  };
}

test("TEST-42624-10 (ts): a required start whose read-back serves a different profile throws and sends no turn", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  assert.equal(sentFrame(transport, 0)["method"], "session/start");
  assert.equal(sentParams(transport, 0)["permissionProfile"], REQUIRED);
  assert.ok(
    !("requirePermissionProfile" in sentParams(transport, 0)),
    "the require flag is client-local, never on the wire",
  );
  answer(transport, 0, startResult("s-1"));

  await waitForWrites(transport, 2);
  assert.equal(sentFrame(transport, 1)["method"], "session/read");
  assert.deepEqual(
    sentParams(transport, 1),
    { sessionId: "s-1" },
    "the read-back sends only the session id: SessionReadParams define no commandId, so it rides request()",
  );
  answer(transport, 1, readResult("s-1", triple(OTHER)));

  await assert.rejects(opening, notApplied(REQUIRED, OTHER, "s-1"));
  await settleMicrotasks();
  assert.equal(transport.writes.length, 2);

  // The session stays open and the client stays usable: a plain retry works.
  const retry = client.startSession({});
  await waitForWrites(transport, 3);
  answer(transport, 2, startResult("s-2"));
  const session = await retry;
  assert.equal(session.sessionId, "s-2");
});

test("TEST-42624-10 (ts): a required start whose read-back omits permissionState throws with served null", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1"));
  await waitForWrites(transport, 2);
  answer(transport, 1, readResult("s-1"));

  await assert.rejects(opening, notApplied(REQUIRED, null, "s-1"));
  await settleMicrotasks();
  assert.equal(transport.writes.length, 2);
});

test("TEST-42624-10 (ts): a required start whose read-back serves profileId null throws with served null", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1"));
  await waitForWrites(transport, 2);
  answer(transport, 1, readResult("s-1", triple(null)));

  await assert.rejects(opening, notApplied(REQUIRED, null, "s-1"));
  await settleMicrotasks();
  assert.equal(transport.writes.length, 2);
});

test("TEST-42624-10 (ts): requirePermissionProfile without permissionProfile is a usage error before anything is sent", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({ requirePermissionProfile: true });
  await settleMicrotasks();
  if (transport.writes.length > 0) {
    // Pre-fix behavior: it sent — answer so nothing dangles, then fail loudly.
    answer(transport, 0, startResult("s-1"));
    await opening;
    assert.fail("usage error must fire before anything is sent");
  }
  await assert.rejects(opening);
});

test("TEST-42624-10 (ts): without the flag the start is byte-identical — one frame, no read", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({ permissionProfile: REQUIRED });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1"));
  const session = await opening;
  assert.equal(session.sessionId, "s-1");
  await settleMicrotasks();
  assert.equal(transport.writes.length, 1);
});

test("TEST-42624-10 (ts): a start result already carrying the required profile proceeds with no read", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1", triple(REQUIRED)));
  const session = await opening;
  assert.equal(session.sessionId, "s-1");
  await settleMicrotasks();
  assert.equal(transport.writes.length, 1);
});

test("TEST-42624-10 (ts): a start result carrying a different profile throws with no read", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1", triple(OTHER)));

  await assert.rejects(opening, notApplied(REQUIRED, OTHER, "s-1"));
  await settleMicrotasks();
  assert.equal(transport.writes.length, 1);
});

test("TEST-42624-10 (ts): after the refusal the id stays resumable — resume via sessionId works", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1", triple(OTHER)));
  await assert.rejects(opening, notApplied(REQUIRED, OTHER, "s-1"));
  await settleMicrotasks();

  // The refused session was dropped (no orphan); the error's sessionId is the
  // caller's handle to resume (the drop itself is pinned on the Py twin; the
  // failed read-back arm at the end of this file shows how a TS drop reads
  // through a resume).
  const pending = client.resumeSession({ sessionId: "s-1" });
  await waitForWrites(transport, 2);
  assert.equal(sentFrame(transport, 1)["method"], "session/resume");
  assert.equal(sentParams(transport, 1)["sessionId"], "s-1");
  answer(transport, 1, {
    session: { sessionId: "s-1", status: "idle" },
    history: { mode: "none", items: [] },
    pendingRequests: [],
    viewCursor: "cursor-9",
  });
  const session = await pending;
  assert.equal(session.sessionId, "s-1");
  assert.equal(session.opening?.verb, "session/resume");
});

test("TEST-42624-10 (ts): a failed read-back propagates its wire error, writes no retry frame, and the client stays usable", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1"));

  await waitForWrites(transport, 2);
  assert.equal(sentFrame(transport, 1)["method"], "session/read");
  // The retryable pair is what a `command()` read-back would re-send after a
  // backoff, so this is the error whose retry frame would show.
  answerError(transport, 1, {
    code: -32001,
    message: "host overloaded",
    data: { kind: "overloaded" },
  });

  // Bounded: a read-back that went back through the retrying `command()`
  // would back off and wait on a third frame the fake never answers, so an
  // unbounded `await opening` would hang the job instead of failing here.
  const outcome = await settlement(opening);
  assert.equal(outcome.state, "rejected", `read-back must reject promptly, got ${outcome.state}`);
  assert.ok(outcome.value instanceof MspError, `expected MspError, got ${outcome.value}`);
  assert.equal(outcome.value.code, -32001);
  assert.equal(outcome.value.kind, "overloaded");
  await settleMicrotasks();
  assert.equal(transport.writes.length, 2, "a failed read-back is not retried: no third frame");
  // The refused session is dropped here too (no orphan): the next test pins
  // it through the public API.

  // The client stays usable: a plain retry by the caller works.
  const retry = client.startSession({});
  await waitForWrites(transport, 3);
  assert.equal(sentFrame(transport, 2)["method"], "session/start");
  answer(transport, 2, startResult("s-2"));
  const session = await retry;
  assert.equal(session.sessionId, "s-2");
});

test("TEST-42624-10 (ts): a failed read-back drops the session, so a resume of its id folds what the open reads", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.startSession({
    permissionProfile: REQUIRED,
    requirePermissionProfile: true,
  });
  await waitForWrites(transport, 1);
  answer(transport, 0, startResult("s-1"));
  await waitForWrites(transport, 2);
  answerError(transport, 1, {
    code: -32001,
    message: "host overloaded",
    data: { kind: "overloaded" },
  });
  const outcome = await settlement(opening);
  assert.equal(outcome.state, "rejected", `read-back must reject promptly, got ${outcome.state}`);
  await settleMicrotasks();

  // A frame for s-1 read while its resume is open is held for that open. A
  // session still tracked under s-1 would take it instead, and the resumed
  // session would never fold it.
  const resumed = client.resumeSession({ sessionId: "s-1" });
  await waitForWrites(transport, 3);
  assert.equal(sentFrame(transport, 2)["method"], "session/resume");
  transport.chunks.push(
    frame({
      jsonrpc: "2.0",
      method: "item/started",
      params: {
        sessionId: "s-1",
        sourceRange: {
          first: { id: "e-1", sequence: 1 },
          last: { id: "e-1", sequence: 1 },
          stream: { id: "str-1", kind: "session" },
        },
        viewCursor: "cursor-2",
        item: {
          itemId: "i-1",
          kind: "agentMessage",
          revision: 1,
          sessionId: "s-1",
          status: "inProgress",
          turnId: "t-1",
        },
      },
    }),
  );
  answer(transport, 2, {
    session: { sessionId: "s-1", status: "idle" },
    history: { mode: "none", items: [] },
    pendingRequests: [],
    viewCursor: "cursor-2",
  });
  const session = await resumed;
  assert.ok(
    session.fold.items.get("i-1") !== undefined,
    "the frame read during the resume folds into the resumed session, not a dropped one",
  );
});
