// Each resume that replaces the model fallback policy gets its own command id.
// A `session/resume` whose `config` carries `modelFallback` is a command of
// its own: `resumeSession` and `Session.reload` mint a fresh UUIDv7 command id
// for every such resume, through the production minter. A retry of one
// command keeps its id: `Connection.command`'s own retry is covered by the
// "nothing-admitted retry reuses commandId" test in connection.test.ts, and
// the facade never re-sends a resume itself.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Connection, MuseClient } from "../src/index.js";
import type { MuseClientOptions, ResumeSessionOptions } from "../src/index.js";
import { FakeDuplex, frame, waitForWrites } from "./helpers/fake-duplex.js";

const DURABLE: MuseClientOptions = { durability: { kind: "durable" } };
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type SessionConfig = NonNullable<ResumeSessionOptions["config"]>;

/** An experimental member: the stable `SessionConfig` does not type it. */
function replacement(models: Record<string, string>): SessionConfig {
  const entries = Object.fromEntries(Object.entries(models).map(([from, to]) => [from, { modelId: to }]));
  return { modelFallback: { models: entries } } as unknown as SessionConfig;
}

function resumeResult(sessionId: string, viewCursor: string): Record<string, unknown> {
  return {
    session: { sessionId, status: "idle" },
    history: { mode: "none", items: [], noneReason: "cursorSuffix" },
    pendingRequests: [],
    viewCursor,
  };
}

/** Answers the `index`th outgoing request (0-based) and returns it. */
async function answer(
  transport: FakeDuplex,
  index: number,
  result: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  await waitForWrites(transport, index + 1);
  const sent = JSON.parse(transport.writes[index] as string) as Record<string, unknown>;
  transport.chunks.push(frame({ jsonrpc: "2.0", id: sent["id"], result }));
  return sent;
}

function commandIdOf(sent: Record<string, unknown>): string {
  const commandId = (sent["params"] as Record<string, unknown>)["commandId"];
  assert.equal(typeof commandId, "string");
  return commandId as string;
}

test("two resumeSession policy replacements carry fresh UUIDv7 command ids", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const first = client.resumeSession({ sessionId: "s-1", config: replacement({ "claude-opus-5": "claude-opus-4-8" }) });
  const sentFirst = await answer(transport, 0, resumeResult("s-1", "v:1"));
  await first;
  const second = client.resumeSession({ sessionId: "s-1", config: replacement({}) });
  const sentSecond = await answer(transport, 1, resumeResult("s-1", "v:2"));
  await second;

  const ids = [commandIdOf(sentFirst), commandIdOf(sentSecond)];
  assert.notEqual(ids[0], ids[1], "each resume replacement mints its own id");
  for (const id of ids) assert.match(id, UUID_V7);
  assert.deepEqual((sentFirst["params"] as Record<string, unknown>)["config"], {
    modelFallback: { models: { "claude-opus-5": { modelId: "claude-opus-4-8" } } },
  });
});

test("two Session.reload policy replacements carry fresh UUIDv7 command ids", async () => {
  const transport = new FakeDuplex();
  const client = new MuseClient(new Connection(transport), DURABLE);

  const opening = client.resumeSession({ sessionId: "s-1" });
  await answer(transport, 0, resumeResult("s-1", "v:1"));
  const session = await opening;

  const first = session.reload({ config: replacement({ "claude-opus-5": "claude-opus-4-8" }) });
  const sentFirst = await answer(transport, 1, resumeResult("s-1", "v:2"));
  await first;
  const second = session.reload({ config: replacement({}) });
  const sentSecond = await answer(transport, 2, resumeResult("s-1", "v:3"));
  await second;

  const ids = [commandIdOf(sentFirst), commandIdOf(sentSecond)];
  assert.equal(sentFirst["method"], "session/resume");
  assert.notEqual(ids[0], ids[1], "each reload replacement mints its own id");
  for (const id of ids) assert.match(id, UUID_V7);
});
