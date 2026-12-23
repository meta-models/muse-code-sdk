/** Negotiated partial results must retain their child-approval completeness. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { MspError, ProtocolError } from "../src/index.js";
import {
  FakeDuplex, answer, answerError, mechanicsConnection, settlement, waitForWrites,
} from "./helpers/fake-duplex.js";
import type { MechanicsConnection } from "./helpers/fake-duplex.js";

const methods = ["approval/listPending", "session/read", "session/resume"] as const;

async function initialize(
  connection: MechanicsConnection,
  transport: FakeDuplex,
  capabilities: Record<string, unknown>,
  result: Record<string, unknown>,
  index = 0,
): Promise<void> {
  const pending = connection.request("initialize", {
    clientInfo: { name: "child_approval_contract_test", version: "0.0.0" },
    capabilities,
  });
  await waitForWrites(transport, index + 1);
  answer(transport, index, result);
  assert.deepEqual(await settlement(pending), { state: "resolved", value: result });
}

const malformed: ReadonlyArray<readonly [string, unknown]> = [
  ["missing", undefined], ["null", null], ["object", {}], ["null child", [null]],
  ["empty child", [{}]], ["no subagent", [{ sessionId: "child" }]],
  ["no session", [{ subagentId: "worker" }]],
  ["numeric session", [{ sessionId: 4, subagentId: "worker" }]],
  ["null subagent", [{ sessionId: "child", subagentId: null }]],
];

for (const method of methods) {
  for (const [name, metadata] of malformed) {
    test(`${method}: negotiated completeness rejects ${name}`, async () => {
      const transport = new FakeDuplex();
      const connection = mechanicsConnection(transport);
      try {
        await initialize(connection, transport,
          { childApprovalCompleteness: true }, { childApprovalCompleteness: true });
        const pending = connection.request(method, { sessionId: "parent" });
        await waitForWrites(transport, 2);
        answer(transport, 1, metadata === undefined ? {} : { incompleteChildApprovals: metadata });
        const outcome = await settlement(pending);
        assert.equal(outcome.state, "rejected", "unknown child approvals must not become an empty set");
        assert.ok(outcome.value instanceof ProtocolError);
        assert.match(outcome.value.message, /incompleteChildApprovals/u);

        const independent = connection.request("session/list", {});
        await waitForWrites(transport, 3);
        answer(transport, 2, { sessions: [] });
        assert.deepEqual(await settlement(independent), { state: "resolved", value: { sessions: [] } });
      } finally {
        await connection.close();
      }
    });
  }

  for (const metadata of [[], [{
    sessionId: "019b3b77-3010-7000-8000-000000000001",
    subagentId: "worker",
    futureDescriptorField: { preserve: true },
  }]]) {
    test(`${method}: negotiated completeness preserves ${metadata.length ? "markers" : "empty array"}`, async () => {
      const transport = new FakeDuplex();
      const connection = mechanicsConnection(transport);
      try {
        await initialize(connection, transport,
          { childApprovalCompleteness: true }, { childApprovalCompleteness: true });
        const pending = connection.request(method, { sessionId: "parent" });
        await waitForWrites(transport, 2);
        const result = { incompleteChildApprovals: metadata, healthyData: ["parent", "sibling"] };
        answer(transport, 1, result);
        assert.deepEqual(await settlement(pending), { state: "resolved", value: result });
      } finally {
        await connection.close();
      }
    });
  }

  for (const [name, capabilities, echo] of [
    ["absent declaration", {}, {}],
    ["false declaration", { childApprovalCompleteness: false }, {}],
    ["old server", { childApprovalCompleteness: true }, {}],
    ["unsolicited echo", {}, { childApprovalCompleteness: true }],
    ["false request", { childApprovalCompleteness: false }, { childApprovalCompleteness: true }],
    ["null request", { childApprovalCompleteness: null }, { childApprovalCompleteness: true }],
    ["string request", { childApprovalCompleteness: "true" }, { childApprovalCompleteness: true }],
    ["false echo", { childApprovalCompleteness: true }, { childApprovalCompleteness: false }],
    ["null echo", { childApprovalCompleteness: true }, { childApprovalCompleteness: null }],
    ["string echo", { childApprovalCompleteness: true }, { childApprovalCompleteness: "true" }],
  ] as const) {
    test(`${method}: ${name} accepts a legacy result without markers`, async () => {
      const transport = new FakeDuplex();
      const connection = mechanicsConnection(transport);
      try {
        await initialize(connection, transport, capabilities, echo);
        const pending = connection.request(method, { sessionId: "parent" });
        await waitForWrites(transport, 2);
        const result = { healthyData: ["parent", "sibling"] };
        answer(transport, 1, result);
        assert.deepEqual(await settlement(pending), { state: "resolved", value: result });
      } finally {
        await connection.close();
      }
    });
  }

  for (const negotiated of [true, false]) {
    test(`${method}: retry fixes the first successful negotiation to ${negotiated}`, async () => {
      const transport = new FakeDuplex();
      const connection = mechanicsConnection(transport);
      try {
        const capabilities = { childApprovalCompleteness: true };
        const failed = connection.request("initialize", { capabilities });
        await waitForWrites(transport, 1);
        answerError(transport, 0, {
          code: -32602, message: "retry initialize", data: { kind: "invalidParams" },
        });
        const rejected = await settlement(failed);
        assert.equal(rejected.state, "rejected");
        assert.ok(rejected.value instanceof MspError);
        assert.equal(rejected.value.code, -32602);
        await initialize(connection, transport, capabilities,
          { childApprovalCompleteness: negotiated }, 1);
        await initialize(connection, transport, capabilities,
          negotiated ? {} : { childApprovalCompleteness: true }, 2);
        const pending = connection.request(method, { sessionId: "parent" });
        await waitForWrites(transport, 4);
        answer(transport, 3, {});
        const outcome = await settlement(pending);
        if (negotiated) {
          assert.equal(outcome.state, "rejected");
          assert.ok(outcome.value instanceof ProtocolError);
          assert.match(outcome.value.message, /incompleteChildApprovals/u);
        } else {
          assert.deepEqual(outcome, { state: "resolved", value: {} });
        }
      } finally {
        await connection.close();
      }
    });
  }
}
