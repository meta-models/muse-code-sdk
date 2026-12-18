/**
 * #144882: the routed-reply seams (`commandReplyRouted`, `requestWithFrame`).
 * A caller that folds frames itself needs each call's final reply where the
 * wire put it, before any later line of the chunk, and it must never see a
 * reply the connection is about to retry or refuse.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  commandReplyRouted,
  Connection,
  MspError,
  ProtocolError,
  requestWithFrame,
} from "../src/index.js";
import type { RoutedReply } from "../src/index.js";
import { FakeDuplex, frame, waitForWrites } from "./helpers/fake-duplex.js";

function sent(transport: FakeDuplex, index: number): Record<string, unknown> {
  return JSON.parse(transport.writes[index] as string) as Record<string, unknown>;
}

function commandIdOf(transport: FakeDuplex, index: number): string {
  return (sent(transport, index)["params"] as Record<string, unknown>)["commandId"] as string;
}

const later = frame({ jsonrpc: "2.0", method: "example/later", params: {} });
const backpressured = (id: unknown) =>
  frame({
    jsonrpc: "2.0",
    id,
    error: { code: -32031, message: "full", data: { kind: "backpressured", capacity: 4 } },
  });

test("a command's result routes before a later line of the same chunk", async () => {
  const transport = new FakeDuplex();
  const connection = new Connection(transport);
  const order: string[] = [];
  connection.onNotification(() => order.push("notification"));
  const pending = connection[commandReplyRouted]("example/command", {}, (reply) => {
    order.push("result" in reply ? `routed:${String(reply.result["value"])}` : "routed:error");
  });
  await waitForWrites(transport, 1);

  transport.chunks.push(
    frame({
      jsonrpc: "2.0",
      id: sent(transport, 0)["id"],
      result: { commandId: commandIdOf(transport, 0), value: "ack" },
    }) + later,
  );

  assert.deepEqual(await pending, { commandId: commandIdOf(transport, 0), value: "ack" });
  assert.deepEqual(order, ["routed:ack", "notification"]);
  await connection.close();
});

test("a plain request's error routes in wire position too", async () => {
  const transport = new FakeDuplex();
  const connection = new Connection(transport);
  const order: string[] = [];
  connection.onNotification(() => order.push("notification"));
  const pending = connection[requestWithFrame]("example/request", {}, (reply) => {
    order.push("error" in reply ? `routed:${reply.error.code}` : "routed:result");
  });
  const rejected = assert.rejects(
    pending,
    (error: unknown) => error instanceof MspError && error.code === -32010,
  );
  await waitForWrites(transport, 1);

  transport.chunks.push(
    frame({
      jsonrpc: "2.0",
      id: sent(transport, 0)["id"],
      error: { code: -32010, message: "no", data: { kind: "example" } },
    }) + later,
  );

  await rejected;
  assert.deepEqual(order, ["routed:-32010", "notification"]);
  await connection.close();
});

test("only the final reply routes when attempts run out", async () => {
  const transport = new FakeDuplex();
  const connection = new Connection(transport);
  const routed: RoutedReply[] = [];
  const pending = connection[commandReplyRouted](
    "example/command",
    {},
    (reply) => routed.push(reply),
    { maxAttempts: 2, retryDelay: async () => {} },
  );
  const rejected = assert.rejects(
    pending,
    (error: unknown) => error instanceof MspError && error.code === -32031,
  );
  await waitForWrites(transport, 1);

  transport.chunks.push(backpressured(sent(transport, 0)["id"]));
  await waitForWrites(transport, 2);
  assert.equal(routed.length, 0, "a refusal that admitted nothing isn't the command's answer");
  transport.chunks.push(backpressured(sent(transport, 1)["id"]));

  await rejected;
  assert.equal(routed.length, 1, "the final error routes exactly once");
  const [reply] = routed;
  assert.ok(reply !== undefined && "error" in reply && reply.error.code === -32031);
  await connection.close();
});

test("a retry's success is the only reply that routes", async () => {
  const transport = new FakeDuplex();
  const connection = new Connection(transport);
  const routed: RoutedReply[] = [];
  const pending = connection[commandReplyRouted](
    "example/command",
    {},
    (reply) => routed.push(reply),
    { maxAttempts: 2, retryDelay: async () => {} },
  );
  await waitForWrites(transport, 1);

  transport.chunks.push(backpressured(sent(transport, 0)["id"]));
  await waitForWrites(transport, 2);
  transport.chunks.push(
    frame({
      jsonrpc: "2.0",
      id: sent(transport, 1)["id"],
      result: { commandId: commandIdOf(transport, 1), value: "ack" },
    }),
  );

  assert.deepEqual(await pending, { commandId: commandIdOf(transport, 1), value: "ack" });
  assert.equal(routed.length, 1);
  assert.ok("result" in (routed[0] as RoutedReply));
  await connection.close();
});

test("an ack the connection refuses never routes", async () => {
  const transport = new FakeDuplex();
  const connection = new Connection(transport);
  const routed: RoutedReply[] = [];
  const mismatched = connection[commandReplyRouted]("example/command", {}, (reply) =>
    routed.push(reply),
  );
  const mismatchedRejected = assert.rejects(mismatched, ProtocolError);
  await waitForWrites(transport, 1);
  transport.chunks.push(
    frame({ jsonrpc: "2.0", id: sent(transport, 0)["id"], result: { commandId: "someone-else" } }),
  );
  await mismatchedRejected;
  assert.equal(routed.length, 0, "a mismatched echo isn't a usable reply");

  // The replay half of the same check, concurrently: both calls are in
  // flight under one commandId and both acks land in one chunk, so the
  // second can only fail if the first recorded its ack where it routed,
  // before any continuation ran.
  const options = { commandId: "cmd-replay" };
  const collect = (reply: RoutedReply) => routed.push(reply);
  const first = connection[commandReplyRouted]("example/command", {}, collect, options);
  const replay = connection[commandReplyRouted]("example/command", {}, collect, options);
  const replayRejected = assert.rejects(replay, ProtocolError);
  await waitForWrites(transport, 3);
  transport.chunks.push(
    frame({
      jsonrpc: "2.0",
      id: sent(transport, 1)["id"],
      result: { commandId: "cmd-replay", value: 1 },
    }) +
      frame({
        jsonrpc: "2.0",
        id: sent(transport, 2)["id"],
        result: { commandId: "cmd-replay", value: 2 },
      }),
  );
  await first;
  await replayRejected;
  assert.equal(routed.length, 1, "only the accepted ack routed");
  await connection.close();
});

test("a callback that throws still settles its caller", async () => {
  const transport = new FakeDuplex();
  const connection = new Connection(transport);
  const protocolErrors: ProtocolError[] = [];
  connection.onProtocolError((error) => protocolErrors.push(error));
  const boom = new Error("the fold fell over");
  const pending = connection[commandReplyRouted]("example/command", {}, () => {
    throw boom;
  });
  await waitForWrites(transport, 1);

  transport.chunks.push(
    frame({
      jsonrpc: "2.0",
      id: sent(transport, 0)["id"],
      result: { commandId: commandIdOf(transport, 0) },
    }),
  );

  assert.deepEqual(await pending, { commandId: commandIdOf(transport, 0) });
  assert.equal(protocolErrors.length, 1);
  assert.equal(protocolErrors[0]?.cause, boom);

  // The connection goes on, and a protocol violation routes nothing.
  const routed: RoutedReply[] = [];
  const violated = connection[requestWithFrame]("example/request", {}, (reply) => routed.push(reply));
  const violatedRejected = assert.rejects(violated, ProtocolError);
  await waitForWrites(transport, 2);
  transport.chunks.push(frame({ jsonrpc: "2.0", id: sent(transport, 1)["id"], result: "not an object" }));
  await violatedRejected;
  assert.equal(routed.length, 0);
  await connection.close();
});
