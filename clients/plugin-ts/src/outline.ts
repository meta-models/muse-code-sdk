// The tree inspector of `muse-code-plugin dev --inspect`. It listens on the socket of the server that `dev` builds, to
// which the server's stdio connection sends its view messages (inspect.ts). It shows each tree as an outline and each
// view event on one line.

import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import readline from "node:readline";
import type { Duplex } from "node:stream";
import { inspectFolder, inspectSocket, privateFolder } from "./inspect.ts";

type Node = { type?: unknown; key?: unknown; label?: unknown; title?: unknown; text?: unknown; spans?: unknown; children?: unknown };
type Params = Record<string, unknown> & { tree?: { root?: Node } };
/** One line that the server's tap sends. */
type Kept = { to: string; message: { method?: string; params?: Params; result?: { _meta?: Record<string, unknown> } } };

/** A node's short text: its label, title or text, or the text of its spans. */
function words(node: Node): string | undefined {
  for (const value of [node.label, node.title, node.text]) if (typeof value === "string") return value;
  if (!Array.isArray(node.spans)) return undefined;
  return node.spans.map((span: { text?: unknown }) => (typeof span?.text === "string" ? span.text : "")).join("");
}

/** `lines` with a line for `node` at `depth`, its type, key and short text, and the lines of its children after it. */
function outline(node: Node, depth: number, lines: string[]): string[] {
  const text = words(node);
  const parts = [String(node.type), typeof node.key === "string" ? node.key : "", text === undefined ? "" : JSON.stringify(text)];
  lines.push(`${"  ".repeat(depth)}${parts.filter(Boolean).join(" ")}`);
  if (Array.isArray(node.children)) for (const child of node.children) outline(child as Node, depth + 1, lines);
  return lines;
}

/** One view message of the server, as `dev --inspect` shows it. */
export function shown({ message }: Kept): string {
  const { instance, version, key, kind, reason, columns, rows, tree } = message.params ?? {};
  const view = `view ${String(instance)}`;
  // A view tool's result holds the first tree as the schema's FirstTree: its version and the tree.
  const first = message.result?._meta?.["muse/tree"] as { tree?: { root?: Node } } | undefined;
  switch (message.method) {
    case "muse/tree":
      return outline(tree?.root ?? {}, 1, [`tree ${String(version)} of ${view}`]).join("\n");
    case "muse/notifications/views/element-used":
      return `element-used ${String(key)} ${String(kind)}, ${view}, tree ${String(version)}`;
    case "muse/notifications/views/closed":
      return `closed ${view}: ${String(reason)}`;
    case "muse/notifications/views/resized":
      return `resized ${view}: ${String(columns)} by ${String(rows)}`;
    case "muse/notifications/views/tree-refused":
      return `tree-refused ${view}, tree ${String(version)}: ${String(reason)}`;
    default:
      return first ? outline(first.tree?.root ?? {}, 1, ["the first tree of a view"]).join("\n") : JSON.stringify(message);
  }
}

/** A line that the server's tap sent, as `dev --inspect` shows it: the line itself when it isn't a view message. */
function shownLine(line: string): string {
  try {
    return shown(JSON.parse(line) as Kept);
  } catch {
    return line;
  }
}

/** The line that dev shows when a server's tap ends (FM-127160-5). */
const TAP_ENDED = "the server's tap ended: the server stopped, or dev read none of its bytes for 1 s. The next start of the server opens a new tap.";

/**
 * Shows with `print` each line that a server's tap sends on `connection`, a connection of `inspectServer`, and one line
 * when that tap ends. A test gives it a connection whose writes never end, so the test sees what waits in its write
 * buffer.
 */
export function showTap(connection: Duplex, print: (text: string) => void): void {
  let shown = false;
  connection.on("error", () => undefined);
  // FM-127160-5: a tap that ended sends nothing more, so dev says why it went quiet. A connection that showed no line,
  // such as the probe of another dev, ends with no line.
  connection.on("close", () => shown && print(TAP_ENDED));
  // FM-127160-5: one byte back for each part read shows the tap that the inspector reads. An old tap reads none of
  // them, so a byte waits for the last one to go.
  connection.on("data", () => connection.writableLength === 0 && connection.write("\n"));
  // A tap that ended before its byte back goes gives that write EPIPE. readline passes the connection's error to its
  // interface, which stops dev when it has no listener of its own. The connection closes, and dev goes on.
  readline
    .createInterface({ input: connection, crlfDelay: Infinity })
    .on("line", (line) => {
      shown = true;
      print(shownLine(line));
    })
    .on("error", () => undefined);
}

/** The inspector of `dev`. `close` stops it, and its socket goes. */
export interface ServerInspector {
  close(): Promise<void>;
}

/** Whether an inspector listens on `socket`. A socket that a killed one left refuses the connection. */
const listened = (socket: string) =>
  new Promise<boolean>((resolve) => {
    const probe = net.createConnection(socket, () => (probe.destroy(), resolve(true)));
    probe.on("error", () => resolve(false));
  });

/**
 * The longest socket path, in bytes, that the system binds whole. macOS and the BSDs keep 103 bytes and bind a longer
 * path under a cut name, where the server's tap finds no socket.
 */
const MOST_SOCKET_BYTES = process.platform === "linux" ? 108 : 103;

/**
 * Listens on the socket of the server in `file`, and shows with `print` each view message that the server sends there.
 * Makes this user's folder of sockets under `tmp`. Refuses a folder that another user may enter, a socket that another
 * `dev --inspect` listens on, a socket path longer than the system binds whole, and Windows. A socket that a killed one
 * left goes first.
 */
export async function inspectServer(file: string, print: (text: string) => void, tmp = os.tmpdir()): Promise<ServerInspector> {
  if (process.platform === "win32") throw new Error("--inspect doesn't run on Windows");
  const socket = inspectSocket(file, tmp);
  const bytes = Buffer.byteLength(socket);
  // The server finds the socket under its own TMPDIR, so dev and Muse Code need the same shorter one.
  if (bytes > MOST_SOCKET_BYTES) {
    throw new Error(`the inspector's socket ${socket} is ${bytes} bytes long, and this system binds at most ${MOST_SOCKET_BYTES}: start dev and Muse Code with a shorter TMPDIR`);
  }
  const folder = inspectFolder(tmp);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (!privateFolder(folder)) throw new Error(`${folder} isn't a folder that only you may enter: remove it, and dev makes it again`);
  if (await listened(socket)) throw new Error(`another muse-code-plugin dev --inspect shows ${file}`);
  fs.rmSync(socket, { force: true });
  const connections = new Set<net.Socket>();
  // The taps that dev itself ends when it closes show no line.
  let closing = false;
  const server = net.createServer((connection) => {
    connections.add(connection);
    connection.on("close", () => connections.delete(connection));
    showTap(connection, (text) => closing || print(text));
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  return {
    // Each server's connection stays open while it runs, so the inspector ends them; the socket goes with the listener.
    close: () =>
      new Promise<void>((resolve) => {
        closing = true;
        for (const connection of connections) connection.destroy();
        server.close(() => resolve());
      }),
  };
}
