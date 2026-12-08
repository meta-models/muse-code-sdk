/**
 * Recipe: stream a turn's answer into a UI.
 *
 * Runs against `muse-conformance serve-fixture` playing two committed golden
 * transcripts — `schema/msp/transcripts/text-run-single-turn` (the answer
 * alone) and `schema/msp/transcripts/reasoning-committed-stream` (the same
 * turn with the agent's reasoning streamed and settled before the answer) —
 * the canned stdio host, so this recipe is deterministic and needs no
 * credentials and no model.
 *
 * What it teaches (and what the docs page walks through):
 *  - `item/delta` frames are the LIVE text: append each one to what you have
 *    already drawn, keyed by `itemId`, and your UI fills in as the agent
 *    speaks.
 *  - `item/completed` is AUTHORITATIVE: its `item.text` is the whole answer.
 *    Replace what you accumulated with it rather than trusting your own
 *    concatenation — this recipe asserts the two agree, which is exactly the
 *    invariant a UI is relying on when it does the cheap thing.
 *  - the turn is over on `turn/completed`, not on the last delta. That frame
 *    carries the terminal and the usage a UI shows when the answer settles.
 *  - once the turn is over, show EVERY completed `agentMessage` with its
 *    `messagePhase` (`"commentary"` narration, `"finalAnswer"`); the last
 *    one is not "the answer": the phase labels a message, its position
 *    does not.
 *  - a `reasoning` item streams and settles by the same rules as the answer:
 *    it opens empty on `item/started` with no `messagePhase` (that member
 *    belongs to completed `agentMessage` items), its text deltas accumulate
 *    to exactly the text `item/completed` carries at revision 2, and it is
 *    not the answer — the answer still arrives as its own `agentMessage`.
 *
 * Fixture mechanics, so the code below reads honestly: serve-fixture matches
 * our frames structurally against the transcript's client lines and then
 * replays the recorded server lines byte-exactly. Our request ids unify, but
 * acks echo the RECORDED commandId — and `Connection.command` verifies that
 * echo — so each command below passes the transcript's commandId explicitly.
 * Values we learn from the wire (sessionId, turnId, itemId) are used as
 * received, exactly as a real client uses them.
 */

import { Host, equals, objectAt, requireHost, stringAt } from "../kit/host.js";
import { runJourney } from "../kit/segments.js";
import type { JourneyReport, Segment } from "../kit/segments.js";
import type { RecordedNotification } from "../kit/host.js";
import type { Recipe, RecipeHosts } from "../runner.js";

const HANDSHAKE_BUDGET_MS = 30_000;
const COMMAND_BUDGET_MS = 30_000;
const CLOSE_BUDGET_MS = 30_000;

/** The transcripts' own client-side values; see the module comment. */
const WORKSPACE_ROOT = "/home/me/src/proj";
const PROMPT = "Run the agent test suite and summarize failures";
const SESSION_START_COMMAND_ID = "0198f0ab-9999-7000-8000-0000000000c1";
const TURN_START_COMMAND_ID = "018f6a1e-9b3c-7c21-a54a-2f30bd3c9f10";

interface Context {
  readonly conformanceBin: string;
  readonly transcriptRoot: string;
  host?: Host;
  sessionId?: string;
  turnId?: string;
  itemId?: string;
  reasoningItemId?: string;
}

/**
 * The delta text for one item, in arrival order — the accumulation a UI does
 * as the frames land — plus how many frames went into it. `field` is checked
 * because a delta names WHICH member of the item it extends; appending a
 * non-text delta to a text buffer is the quiet way to corrupt the rendered
 * answer.
 *
 * `pieces` is reported here rather than recounted by the caller so the
 * streaming floor counts exactly the frames this consumed, by construction.
 * The two used to be separate copies of this predicate and had already
 * drifted once — the floor briefly counted non-text deltas, which would have
 * let a single-piece answer clear a floor of two (PR #25153 review).
 */
function accumulate(
  notifications: readonly RecordedNotification[],
  itemId: string,
): { readonly text: string; readonly pieces: number } {
  let text = "";
  let pieces = 0;
  for (const notification of notifications) {
    if (notification.method !== "item/delta") continue;
    if (notification.params["itemId"] !== itemId) continue;
    if (notification.params["field"] !== "text") continue;
    const delta = notification.params["delta"];
    if (typeof delta !== "string") {
      throw new Error(`an item/delta for ${itemId} carried a non-string delta: ${JSON.stringify(delta)}`);
    }
    text += delta;
    pieces += 1;
  }
  return { text, pieces };
}

/** One arm of the recipe: the same turn, with or without its reasoning streamed first. */
interface StreamArm {
  /** Segment-id prefix, so the report names which arm a line belongs to. */
  readonly idPrefix: string;
  /** The transcript directory name under the corpus root. */
  readonly scenario: string;
  /** True on the arm whose turn streams a reasoning item before the answer. */
  readonly withReasoning: boolean;
}

function streamSegments(arm: StreamArm): ReadonlyArray<Segment<Context>> {
  return [
    {
      id: `${arm.idPrefix}spawn-fixture`,
      title: `Spawn the canned host playing the ${arm.scenario} transcript`,
      async run(context) {
        // Reclaim before overwriting the slot, and reset everything this
        // arm learns from its own wire HERE, not in `drain`: a drain that
        // throws after its close assertions would otherwise leave stale ids
        // for the next arm (the approve-or-deny recipe's spawn keeps the
        // same discipline).
        await context.host?.abandon(CLOSE_BUDGET_MS);
        context.host = undefined;
        context.sessionId = undefined;
        context.turnId = undefined;
        context.itemId = undefined;
        context.reasoningItemId = undefined;
        context.host = await Host.spawn(
          {
            command: context.conformanceBin,
            args: ["serve-fixture", "--transcript", `${context.transcriptRoot}/${arm.scenario}`],
            env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin" },
            clientInfo: { name: "conformance", version: "0.0.0" },
          },
          HANDSHAKE_BUDGET_MS,
        );
      },
    },
    {
      id: `${arm.idPrefix}session`,
      title: "Start the session the turn will run in",
      async run(context) {
        const host = requireHost(context);
        const result = await host.msp.connection.command(
          "session/start",
          { workspaceRoot: WORKSPACE_ROOT },
          { maxAttempts: 1, commandId: SESSION_START_COMMAND_ID },
        );
        const session = objectAt(result, "session", "session/start result");
        equals(session["status"], "idle", "a fresh session's status");
        context.sessionId = stringAt(session, "sessionId", "session/start session");
        // The recorded client discovers the model catalog right at session
        // acquisition (the T041 posture the reference ACP adapter ships) — one
        // read-only `model/list`, taught in depth by the
        // list-models-and-switch-mid-session recipe.
        await host.msp.connection.request("model/list", { sessionId: context.sessionId });
      },
    },
    {
      id: `${arm.idPrefix}turn-start`,
      title: "Send the prompt and take the turn id off the ack",
      async run(context) {
        const host = requireHost(context);
        const sessionId = context.sessionId;
        if (sessionId === undefined) throw new Error("`session` did not finish");
        const ack = await host.msp.connection.command(
          "turn/start",
          { sessionId, input: [{ type: "text", text: PROMPT }] },
          { maxAttempts: 1, commandId: TURN_START_COMMAND_ID },
        );
        equals(ack["status"], "accepted", "turn/start ack status");
        equals(ack["disposition"], "started", "turn/start ack disposition");
        equals(ack["startedNewTurn"], true, "turn/start ack startedNewTurn");
        context.turnId = stringAt(ack, "turnId", "turn/start ack");
        await host.waitFor(
          "the turn/started notification",
          COMMAND_BUDGET_MS,
          (notification) =>
            notification.method === "turn/started" && notification.params["sessionId"] === sessionId,
        );
      },
    },
    ...(arm.withReasoning
      ? [
          {
            id: "reasoning-item-begins",
            title: "Catch the reasoning opening, empty, before any thought text arrives",
            async run(context: Context) {
              const host = requireHost(context);
              const turnId = context.turnId;
              if (turnId === undefined) throw new Error("`turn-start` did not finish");
              // A UI that shows reasoning creates its placeholder HERE — on
              // item/started — so the first delta has somewhere to land. The
              // opening frame carries the itemId every later delta is keyed
              // by, and it carries NO messagePhase: that member labels
              // completed agentMessage items, and a reasoning item is not one.
              const started = await host.waitFor(
                "the reasoning item/started notification",
                COMMAND_BUDGET_MS,
                (notification) =>
                  notification.method === "item/started" &&
                  (notification.params["item"] as Record<string, unknown> | undefined)?.["kind"] ===
                    "reasoning",
              );
              const item = objectAt(started.params, "item", "item/started params");
              equals(item["turnId"], turnId, "the reasoning item's turn id");
              equals(item["status"], "inProgress", "the reasoning item's status while it streams");
              equals(item["text"], "", "the reasoning item's text before any delta");
              equals(item["revision"], 1, "the reasoning item's revision while it streams");
              if ("messagePhase" in item) {
                throw new Error("a reasoning item must not carry messagePhase: it labels agentMessage items");
              }
              context.reasoningItemId = stringAt(item, "itemId", "item/started item");
            },
          },
          {
            id: "reasoning-item-settles",
            title: "Accumulate the reasoning deltas, then let item/completed have the last word",
            async run(context: Context) {
              const host = requireHost(context);
              const reasoningItemId = context.reasoningItemId;
              if (reasoningItemId === undefined) {
                throw new Error("`reasoning-item-begins` did not finish");
              }
              const completed = await host.waitFor(
                "the reasoning item's item/completed notification",
                COMMAND_BUDGET_MS,
                (notification) =>
                  notification.method === "item/completed" &&
                  (notification.params["item"] as Record<string, unknown> | undefined)?.["itemId"] ===
                    reasoningItemId,
              );
              const item = objectAt(completed.params, "item", "item/completed params");
              equals(item["status"], "completed", "the finished reasoning item's status");
              equals(item["revision"], 2, "the finished reasoning item's revision");
              const authoritative = stringAt(item, "text", "item/completed item");
              // The same streaming assertion as the answer: what arrived in
              // pieces reassembles to exactly what the authoritative frame
              // carries.
              const streamed = accumulate(host.notifications(), reasoningItemId);
              equals(
                streamed.text,
                authoritative,
                "the accumulated reasoning deltas vs the authoritative text",
              );
              // ...and it genuinely STREAMED: one delta carrying the whole
              // thought would satisfy the equality above while proving
              // nothing about the incremental path.
              if (streamed.pieces < 2) {
                throw new Error(
                  `the reasoning arrived in ${String(streamed.pieces)} delta(s); this arm needs a genuinely incremental stream`,
                );
              }
            },
          },
        ]
      : []),
    {
      id: `${arm.idPrefix}answer-begins`,
      title: "Catch the agent's message opening, empty, before any text arrives",
      async run(context) {
        const host = requireHost(context);
        const turnId = context.turnId;
        if (turnId === undefined) throw new Error("`turn-start` did not finish");
        // A UI creates its message bubble HERE — on item/started — so the very
        // first delta has somewhere to land. The opening frame carries the
        // itemId every later delta is keyed by.
        const started = await host.waitFor(
          "the agentMessage item/started notification",
          COMMAND_BUDGET_MS,
          (notification) =>
            notification.method === "item/started" &&
            (notification.params["item"] as Record<string, unknown> | undefined)?.["kind"] ===
              "agentMessage",
        );
        const item = objectAt(started.params, "item", "item/started params");
        equals(item["turnId"], turnId, "the agent message's turn id");
        equals(item["status"], "inProgress", "the agent message's status while it streams");
        equals(item["text"], "", "the agent message's text before any delta");
        context.itemId = stringAt(item, "itemId", "item/started item");
      },
    },
    {
      id: `${arm.idPrefix}stream-and-settle`,
      title: "Accumulate the deltas, then let item/completed have the last word",
      async run(context) {
        const host = requireHost(context);
        const itemId = context.itemId;
        if (itemId === undefined) throw new Error("`answer-begins` did not finish");
        const completed = await host.waitFor(
          "the agent message's item/completed notification",
          COMMAND_BUDGET_MS,
          (notification) =>
            notification.method === "item/completed" &&
            (notification.params["item"] as Record<string, unknown> | undefined)?.["itemId"] ===
              itemId,
        );
        const item = objectAt(completed.params, "item", "item/completed params");
        equals(item["status"], "completed", "the finished agent message's status");
        const authoritative = stringAt(item, "text", "item/completed item");

        // The streaming assertion, and the reason a UI may draw deltas at all:
        // what arrived in pieces reassembles to exactly what the authoritative
        // frame carries. If these ever disagree, a UI that trusts its own
        // concatenation is showing the user something the host never said.
        const streamed = accumulate(host.notifications(), itemId);
        equals(streamed.text, authoritative, "the accumulated deltas vs the authoritative text");

        // ...and it genuinely STREAMED: one delta carrying the whole answer
        // would satisfy the equality above while proving nothing about the
        // incremental path this recipe exists to teach.
        // The count comes from the accumulation itself, so it counts exactly
        // the frames that were summed and cannot drift from them.
        if (streamed.pieces < 2) {
          throw new Error(
            `the answer arrived in ${String(streamed.pieces)} delta(s); this recipe needs a genuinely incremental stream`,
          );
        }
      },
    },
    {
      id: `${arm.idPrefix}turn-terminal`,
      title: "Wait for the turn's own terminal, not the last delta",
      async run(context) {
        const host = requireHost(context);
        const turnId = context.turnId;
        if (turnId === undefined) throw new Error("`turn-start` did not finish");
        const completed = await host.waitFor(
          "the turn/completed notification",
          COMMAND_BUDGET_MS,
          (notification) =>
            notification.method === "turn/completed" && notification.params["turnId"] === turnId,
        );
        equals(completed.params["terminal"], "completed", "the turn's terminal");
        // The settle frame is also where a UI reads what the turn cost.
        const usage = objectAt(completed.params, "usage", "turn/completed params");
        if (typeof usage["inputTokens"] !== "number" || typeof usage["outputTokens"] !== "number") {
          throw new Error(`turn/completed usage lacks numeric token counts: ${JSON.stringify(usage)}`);
        }
        if (typeof usage["reasoningTokens"] !== "number") {
          throw new Error(
            `turn/completed usage lacks a numeric reasoningTokens count: ${JSON.stringify(usage)}`,
          );
        }
      },
    },
    {
      id: `${arm.idPrefix}every-message`,
      title: "Show every completed agent message with its phase, now the turn is over",
      async run(context) {
        const host = requireHost(context);
        const turnId = context.turnId;
        if (turnId === undefined) throw new Error("`turn-start` did not finish");
        // Only after turn/completed is the set of agent messages whole. A turn
        // may narrate before and between tool calls (`messagePhase:
        // "commentary"`) and then answer (`"finalAnswer"`); a UI shows each
        // one as it arrived, labelled by its phase, and never treats the LAST
        // agentMessage as "the answer": the phase labels a message, its
        // position does not. This transcript was recorded before the member
        // existed, so its phase is absent, which reads as a final answer.
        const completed = host
          .notifications()
          .filter((notification) => notification.method === "item/completed")
          .map((notification) => notification.params["item"] as Record<string, unknown> | undefined)
          .filter(
            (item): item is Record<string, unknown> =>
              item !== undefined && item["kind"] === "agentMessage" && item["status"] === "completed",
          );
        // The recorded answer predates the member, so it carries no
        // `messagePhase` at all: the absent member is what this recipe proves
        // reads as a final answer. Check that once, on the recording, before
        // the mapping below (a current host labels every finished message, so
        // copied code keeps the mapping and drops this recording check).
        if (completed.some((item) => "messagePhase" in item)) {
          throw new Error("the recorded transcript's answer must not carry messagePhase: it is the old-host example");
        }
        const messages = completed.map((item) => ({
          itemId: stringAt(item, "itemId", "item/completed item"),
          text: stringAt(item, "text", "item/completed item"),
          messagePhase: item["messagePhase"] === "commentary" ? "commentary" : "finalAnswer",
        }));
        if (messages.length === 0) throw new Error("the turn served no completed agentMessage");
        if (!messages.some((message) => message.itemId === context.itemId)) {
          throw new Error("the streamed message is missing from the turn's completed messages");
        }
        // `messagePhase` is an open enum: a phase this client does not know
        // still decodes, and a UI labels it as it would a final answer.
        const phases = messages.map((message) => message.messagePhase);
        equals(phases.join(","), "finalAnswer", "the recorded transcript's single (absent) phase");
      },
    },
    {
      id: `${arm.idPrefix}drain`,
      title: "Close stdin and let the fixture host exit cleanly",
      async run(context) {
        const host = requireHost(context);
        const exit = await host.close(CLOSE_BUDGET_MS);
        equals(exit.code, 0, "the fixture host's exit code after stdin EOF");
        context.host = undefined;
      },
    },
  ];
}

const SEGMENTS: ReadonlyArray<Segment<Context>> = [
  ...streamSegments({ idPrefix: "", scenario: "text-run-single-turn", withReasoning: false }),
  ...streamSegments({
    idPrefix: "reasoning-",
    scenario: "reasoning-committed-stream",
    withReasoning: true,
  }),
];

export const streamATurn: Recipe = {
  id: "stream-a-turn",
  title: "Stream a turn's answer into a UI",
  docsPage: "developer-docs/src/content/docs/cookbook/stream-a-turns-answer.mdx",
  needs: ["conformanceBin"],
  async run(hosts: RecipeHosts): Promise<JourneyReport> {
    const conformanceBin = hosts.conformanceBin;
    if (conformanceBin === undefined) throw new Error("conformanceBin is required");
    const context: Context = {
      conformanceBin,
      transcriptRoot: hosts.transcriptRoot,
    };
    return await runJourney(SEGMENTS, context, async (owned) => {
      await owned.host?.abandon(CLOSE_BUDGET_MS);
    });
  },
};
