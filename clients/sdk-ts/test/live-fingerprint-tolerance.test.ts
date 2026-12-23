/**
 * #155168: the fingerprint tiers and SS1.5.4/SS4.10 tolerance, through a
 * real subprocess.
 *
 * The older suites can't prove either half. `tolerance-corpus` hand-folds
 * committed transcripts into an `ItemStore` with its own `default: break`,
 * so the connection pump, the client's routing, the session fold and gap
 * recovery never run. `spawn-schema-epoch-tier` drives an in-memory
 * `spawnFn` and stops at `initialized`, so nothing shows whether session
 * traffic proceeds after a moved fingerprint. Here `MuseClient.spawn`
 * launches Node itself as the host, the host records every frame it
 * receives, and the session's own `events()` iterator is what the test
 * waits on — no sleeps. A hang fails its named arm only because every host
 * announces its pid and gets a `t.after` reaper before any assertion can
 * fail: Node's test timeout doesn't kill children, and a refusal
 * regression, a discarded handshake handle or a dropped `turn/completed`
 * would each otherwise leave one alive and pin the runner to CI's wall.
 */

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  EXPECTED_SCHEMA_COMPATIBILITY_EPOCH as EPOCH,
  EXPECTED_SCHEMA_FINGERPRINT as PIN,
  MuseClient,
  ProtocolError,
  SchemaCompatibilityError,
  classifyServedSchema,
  spawnMspConnection,
} from "../src/index.js";
import { PID_MARKER, announcedPidProbe, reap } from "./helpers/host-lifetime.js";

const OTHER = `sha256:${"c".repeat(64)}`;
const CLIENT = { clientInfo: { name: "sdk_test", version: "0.0.0" } };
const ARM = { timeout: 15_000 };

/**
 * The fake host. It serves the schema its mode names, answers
 * `session/start`, and on `skill/list` pushes one turn full of things this
 * SDK has never heard of before it replies. A `view/gap` sits in the middle,
 * and the `view/page` it triggers serves an unknown method of its own.
 */
const HOST = String.raw`
import { appendFileSync } from "node:fs";
process.stderr.write("${PID_MARKER}" + process.pid + "\n");
const [mode, log] = process.argv.slice(2);
const epoch = Number(process.env.EPOCH), other = "sha256:" + "c".repeat(64);
const schemas = {
  additive: { fingerprint: other, compatibilityEpoch: epoch, version: 99,
    experimentalFingerprint: "sha256:" + "e".repeat(64) },
  breaking: { fingerprint: other, compatibilityEpoch: epoch + 1, version: 99 },
  // An older host across the same declared advance. The epoch counts
  // advances, so it only moves up and epoch - 1 stays a real past epoch.
  older: { fingerprint: other, compatibilityEpoch: epoch - 1, version: 99 },
  absent: { fingerprint: other, version: 1 },
  malformed: { fingerprint: other, compatibilityEpoch: 1.5, version: 99 },
  equal: { fingerprint: process.env.PIN, compatibilityEpoch: epoch + 5, version: 99 },
};
const send = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
const S = "s-1", T = "t-1";
const SR = { first: { recordId: "r1", seq: 1 }, last: { recordId: "r1", seq: 1 },
  stream: { id: "run-1", kind: "vendor.audit" } };
const it = (itemId, kind, status, extra = {}) =>
  ({ itemId, kind, revision: 1, sessionId: S, status, turnId: T, ...extra });
const ev = (method, viewCursor, rest) =>
  ({ method, params: { sessionId: S, sourceRange: SR, viewCursor, ...rest } });
let buf = "";
process.stdin.on("data", (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line) continue;
    const f = JSON.parse(line);
    appendFileSync(log, f.method + "\n");
    if (f.method === "initialize") send({ id: f.id, result: {
      experimentalApi: false, grantedCapabilities: [], museHome: "/nonexistent",
      platformFamily: "unix", platformOs: "linux", schema: schemas[mode],
      serverInfo: { name: "fake", version: "999.0.0" }, sessionDurability: "durable",
      userAgent: "fake", futureMember: 1 } });
    else if (f.method === "session/start")
      send({ id: f.id, result: { session: { sessionId: S, status: "idle" }, viewCursor: "v:0" } });
    else if (f.method === "view/page") send({ id: f.id, result: { events: [
      ev("item/completed", "v:5", { item: it("i-gap", "hologramPreview", "completed",
        { fallbackText: "gap hologram", sceneGraph: { nodes: 3 } }) }),
      ev("session/unknownInGap", "v:6", { aura: "amber" }),
      ev("item/completed", "v:7", { item: it("i-3", "agentMessage", "completed", { text: "tail" }) }),
    ], nextCursor: "v:7" } });
    else if (f.method === "skill/list") {
      send({ ...ev("turn/started", "v:1", { commandId: "c-1", turnId: T }), futureTopLevel: { x: 1 } });
      send(ev("session/auraChanged", "v:2", { aura: "amber" }));
      send({ method: "host/aurora", params: { level: 3 } });
      send(ev("item/completed", "v:3", { item: it("i-1", "hologramPreview", "shimmering",
        { fallbackText: "Rendered a hologram", sceneGraph: { nodes: 3, palette: "amber" } }) }));
      send(ev("item/started", "v:4", { item: it("i-2", "agentMessage", "inProgress", { text: "" }) }));
      send(ev("item/delta", "v:4.1", { itemId: "i-2", delta: "hi ", field: "futureField" }));
      send(ev("item/delta", "v:4.2", { itemId: "i-2", delta: "there", field: "futureField" }));
      send({ method: "view/gap", params: { after: "v:4", next: "v:7", sessionId: S } });
      send(ev("item/completed", "v:7", { item: it("i-3", "agentMessage", "completed", { text: "tail" }) }));
      send(ev("session/somethingNew", "v:8", { x: 1 }));
      send(ev("turn/completed", "v:9", { terminal: "evaporated", turnId: T }));
      send({ id: f.id, result: { skills: [] } });
    } else if (f.id !== undefined) send({ id: f.id, result: {} });
  }
});
process.stdin.on("end", () => { appendFileSync(log, "<EOF>\n"); process.exit(0); });
`;

interface HostSpawn {
  readonly museBin: string;
  readonly args: string[];
  readonly env: NodeJS.ProcessEnv;
  readonly clientInfo: { readonly name: string; readonly version: string };
  readonly onStderr: (chunk: string) => void;
}

function hostFiles(t: TestContext, mode: string): { dir: string; log: string; spawn: HostSpawn } {
  const dir = mkdtempSync(join(tmpdir(), "sdk-ts-live-"));
  const file = join(dir, "host.mjs");
  const log = join(dir, "received.txt");
  writeFileSync(file, HOST);
  writeFileSync(log, "");
  const probe = announcedPidProbe();
  // Registered before the host exists, so no failure shape can skip it.
  t.after(async () => reap(await probe.pid.catch(() => undefined)));
  return {
    dir,
    log,
    spawn: {
      museBin: process.execPath,
      args: [file, mode, log],
      env: { ...process.env, EPOCH: String(EPOCH), PIN },
      onStderr: probe.onStderr,
      ...CLIENT,
    },
  };
}

const received = (log: string): string[] =>
  readFileSync(log, "utf8").split("\n").filter((l) => l.length > 0);

for (const [mode, tier] of [
  ["additive", "additive"],
  ["breaking", "declaredBreaking"],
  // Every other suite serves epoch + 1 only, so a classifier that read the
  // tier as "newer than the pin" would ship green. The contract says a
  // different epoch, and an SDK newer than its host is the plain case.
  ["older", "declaredBreaking"],
  ["absent", "additive"],
  ["malformed", "additive"],
] as const) {
  test(`${mode} fingerprint mismatch still starts a session by default`, ARM, async (t) => {
    // TypeScript is the opposite of Python here, which refuses by default.
    // The host's own record is the evidence: `initialized` went out and
    // session traffic followed it, whatever tier the mismatch was.
    const { dir, log, spawn } = hostFiles(t, mode);
    try {
      const client = await MuseClient.spawn(spawn);
      try {
        assert.equal(classifyServedSchema(client.initializeResult.schema)?.tier, tier);
        assert.equal(client.fingerprintWarning?.kind, "schemaFingerprintMismatch");
        assert.equal(client.fingerprintWarning?.tier, tier, "the caller receives the warning itself");
        assert.equal(client.fingerprintWarning?.served, OTHER);
        assert.ok((client.fingerprintWarning?.message ?? "").length > 0);
        await client.startSession({});
      } finally {
        await client.close();
      }
      assert.deepEqual(received(log), ["initialize", "initialized", "session/start", "<EOF>"]);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
}

test("refuseDeclaredBreakingSchema stops after initialize, and only for that tier", ARM, async (t) => {
  const breaking = hostFiles(t, "breaking");
  const additive = hostFiles(t, "additive");
  try {
    await assert.rejects(
      MuseClient.spawn({ ...breaking.spawn, refuseDeclaredBreakingSchema: true }),
      (error: unknown) => {
        assert.ok(error instanceof SchemaCompatibilityError, String(error));
        assert.equal(error.served, OTHER);
        assert.equal(error.servedEpoch, EPOCH + 1);
        return true;
      },
    );
    assert.deepEqual(received(breaking.log), ["initialize", "<EOF>"], "one frame, then the host was closed");

    const client = await MuseClient.spawn({ ...additive.spawn, refuseDeclaredBreakingSchema: true });
    try {
      await client.startSession({});
    } finally {
      await client.close();
    }
    assert.deepEqual(received(additive.log), ["initialize", "initialized", "session/start", "<EOF>"]);
  } finally {
    rmSync(breaking.dir, { force: true, recursive: true });
    rmSync(additive.dir, { force: true, recursive: true });
  }
});

test("refuseDeclaredBreakingSchema closes an older host and a malformed epoch", ARM, async (t) => {
  // The in-memory suite never serves an older epoch, and it closes the
  // malformed handshake by hand after the rejection. Through the facade
  // nobody holds that handle, so `<EOF>` is the part only a real child can
  // show: the SDK closed the host it spawned before the error arrived.
  const older = hostFiles(t, "older");
  const malformed = hostFiles(t, "malformed");
  try {
    await assert.rejects(
      MuseClient.spawn({ ...older.spawn, refuseDeclaredBreakingSchema: true }),
      (error: unknown) => {
        assert.ok(error instanceof SchemaCompatibilityError, String(error));
        assert.equal(error.served, OTHER);
        assert.equal(error.servedEpoch, EPOCH - 1);
        assert.equal(error.pinnedEpoch, EPOCH);
        return true;
      },
    );
    assert.deepEqual(received(older.log), ["initialize", "<EOF>"]);

    await assert.rejects(
      MuseClient.spawn({ ...malformed.spawn, refuseDeclaredBreakingSchema: true }),
      (error: unknown) => {
        assert.ok(error instanceof ProtocolError, String(error));
        assert.ok(!(error instanceof SchemaCompatibilityError), "a malformed member isn't a tier refusal");
        assert.ok(error.line?.includes("1.5"), "the refused frame rides on the error");
        return true;
      },
    );
    assert.deepEqual(received(malformed.log), ["initialize", "<EOF>"]);
  } finally {
    rmSync(older.dir, { force: true, recursive: true });
    rmSync(malformed.dir, { force: true, recursive: true });
  }
});

test("an equal fingerprint runs no epoch check, even with the refusal on", ARM, async (t) => {
  // The control the mismatches need: the fingerprint this SDK was built
  // against, at an epoch far past the pin. If the epoch were read first,
  // the refusal would close a host that's exactly the one we expect.
  const { dir, log, spawn } = hostFiles(t, "equal");
  try {
    const client = await MuseClient.spawn({ ...spawn, refuseDeclaredBreakingSchema: true });
    try {
      assert.equal(classifyServedSchema(client.initializeResult.schema), undefined);
      assert.equal(client.fingerprintWarning, undefined);
      await client.startSession({});
    } finally {
      await client.close();
    }
    assert.deepEqual(received(log), ["initialize", "initialized", "session/start", "<EOF>"]);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("the low-level connection carries the same warning", ARM, async (t) => {
  const { dir, spawn } = hostFiles(t, "breaking");
  try {
    const handshake = spawnMspConnection({
      command: spawn.museBin,
      args: spawn.args,
      env: spawn.env,
      onStderr: spawn.onStderr,
    });
    const spawned = await handshake.initialize(CLIENT).catch(async (error: unknown) => {
      await handshake.close().catch(() => undefined);
      throw error;
    });
    try {
      assert.equal(spawned.fingerprintWarning?.kind, "schemaFingerprintMismatch");
      assert.equal(spawned.fingerprintWarning?.tier, "declaredBreaking");
      assert.ok(spawned.fingerprintWarning?.message.includes("declared non-additive advance"));
    } finally {
      await spawned.close();
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("unknown kinds, methods and terminals survive routing, the fold and a gap", ARM, async (t) => {
  const { dir, log, spawn } = hostFiles(t, "breaking");
  try {
    const client = await MuseClient.spawn(spawn);
    const heard: string[] = [];
    const frames: Record<string, unknown>[] = [];
    const protocolErrors: string[] = [];
    client.onNotification((n) => { heard.push(n.method); frames.push(n as unknown as Record<string, unknown>); });
    client.onProtocolError((e) => protocolErrors.push(e.message));
    try {
      const session = await client.startSession({});
      const folded: string[] = [];
      const collect = (async () => {
        for await (const event of session.events()) {
          folded.push(`${event.frame.method}:${event.outcome.fold.kind}`);
          if (event.frame.method === "turn/completed") break;
        }
      })();
      collect.catch(() => {});
      await session.listSkills();
      await collect;

      assert.deepEqual(protocolErrors, []);
      assert.ok(heard.includes("host/aurora"), "a session-less unknown notification still reaches listeners");
      const started = frames.find((f) => f["method"] === "turn/started");
      assert.deepEqual(started?.["futureTopLevel"], { x: 1 }, "an unknown top-level frame member survives");
      const ranged = frames.filter((f) => (f["params"] as Record<string, unknown> | undefined)?.["sourceRange"] !== undefined);
      assert.ok(ranged.length > 0);
      for (const frame of ranged) {
        const range = (frame["params"] as Record<string, unknown>)["sourceRange"] as Record<string, unknown>;
        assert.equal((range["stream"] as Record<string, unknown>)["kind"], "vendor.audit");
      }
      assert.deepEqual(folded, [
        "turn/started:turn",
        "session/auraChanged:ignoredUnrecognizedMethod",
        "item/completed:item",
        "item/started:item",
        "item/delta:itemDelta",
        "item/delta:itemDelta",
        "view/gap:deliveryGap",
        "item/completed:item",
        "session/unknownInGap:ignoredUnrecognizedMethod",
        "item/completed:item",
        "session/somethingNew:ignoredUnrecognizedMethod",
        "turn/completed:turn",
      ]);

      const hologram = session.fold.items.get("i-1");
      assert.equal(hologram?.kind, "hologramPreview");
      assert.equal(hologram?.status, "shimmering", "an unknown status is kept, not coerced");
      assert.equal(hologram?.fallbackText, "Rendered a hologram");
      assert.deepEqual(
        (hologram as unknown as Record<string, unknown> | undefined)?.["sceneGraph"],
        { nodes: 3, palette: "amber" },
        "members this SDK doesn't know survive verbatim (SS4.10)",
      );
      assert.equal(session.fold.items.get("i-gap")?.fallbackText, "gap hologram");
      assert.equal(session.fold.items.accumulated("i-2", "futureField"), "hi there");
      assert.equal(session.fold.current, true, "the gap filled, unknown method inside it and all");
      assert.equal(session.fold.turns()[0]?.state, "settled", "an unknown terminal still settles the turn");
      assert.equal(session.fold.turns()[0]?.terminal, "evaporated");
    } finally {
      await client.close();
    }
    assert.deepEqual(received(log), [
      "initialize", "initialized", "session/start", "skill/list", "view/page", "<EOF>",
    ]);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
