// The tree inspector's tap. A tree inspector for a server listens on a socket in a folder that only this user may
// enter, and `muse-code-plugin dev --inspect` starts one (row P11 of #127160). While one listens,
// the server's stdio connection sends each view message that it sends or gets to the socket: the trees, a view's
// first tree in a call's result, and the view events. Nothing stays on disk, and a server whose socket has no
// listener sends nothing.

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { Duplex } from "node:stream";
import type { PluginNotifications, PluginPushes } from "./manifest.generated.ts";

/** The methods of the view messages that the inspector gets. */
const VIEW_METHODS: readonly string[] = [
  "muse/tree",
  "muse/notifications/views/element-used",
  "muse/notifications/views/closed",
  "muse/notifications/views/resized",
  "muse/notifications/views/tree-refused",
] satisfies (keyof PluginNotifications | keyof PluginPushes)[];

/** This user's folder of inspector sockets under `tmp`. */
export const inspectFolder = (tmp = os.tmpdir()): string => path.join(tmp, `muse-code-plugin-dev-${process.getuid?.() ?? 0}`);

/** The socket of the inspector of the server in `file`, named by the file's real path. */
export function inspectSocket(file: string, tmp = os.tmpdir()): string {
  const key = crypto.createHash("sha256").update(fs.realpathSync(file)).digest("hex").slice(0, 16);
  return path.join(inspectFolder(tmp), `${key}.sock`);
}

/** Whether `folder` is a folder, not a link, of this user, which no other user may enter or change. */
export function privateFolder(folder: string): boolean {
  const stat = fs.lstatSync(folder, { throwIfNoEntry: false });
  return stat !== undefined && stat.isDirectory() && stat.uid === process.getuid?.() && (stat.mode & 0o077) === 0;
}

/** `line`, a JSON-RPC message, when it is a view message, else undefined. */
function viewMessage(line: string): unknown {
  if (!VIEW_METHODS.some((method) => line.includes(method))) return undefined;
  let message: { method?: unknown; result?: { _meta?: Record<string, unknown> } };
  try {
    message = JSON.parse(line) as typeof message;
  } catch {
    return undefined;
  }
  return VIEW_METHODS.includes(message?.method as string) || message?.result?._meta?.["muse/tree"] !== undefined ? message : undefined;
}

/** What the inspector gets of a message that goes `to` the app or the server. */
export type Tap = (to: "app" | "server", line: string) => void;

/** FM-127160-5: while more than this many bytes wait unread in the tap, it skips view messages. */
const MOST_WAITING = 1024 * 1024;
/**
 * The tap writes at most this many bytes at a time. Once the system's buffer is full, it takes a write only when the
 * inspector reads, so each look sees whether the inspector read since the last one, also within a long message.
 */
const SLICE = 16 * 1024;
/** FM-127160-5: the tap looks this often whether the inspector read any waiting byte. */
const LOOK_MS = 250;
/** FM-127160-5: the tap ends after this many looks in a row with bytes waiting and none read, 1 s. */
const STALLED_LOOKS = 1000 / LOOK_MS;

/**
 * The tap that sends the view messages to the inspector that listens on `socket`, one JSON line each:
 * `{ "to": "app" | "server", "message": … }`. Undefined without a socket in a private folder, and on Windows. `ended`
 * runs when the connection ends: the inspector stopped, or no inspector listens on a socket that a killed one left, or
 * the inspector read none of the waiting bytes for 1 s. While more than 1 MiB waits unread, the tap skips view
 * messages, so a slow inspector costs the server at most that memory plus one view message (FM-127160-5).
 */
export function inspector(socket: string, ended?: () => void): Tap | undefined {
  if (process.platform === "win32" || !privateFolder(path.dirname(socket))) return undefined;
  if (!fs.lstatSync(socket, { throwIfNoEntry: false })?.isSocket()) return undefined;
  const connection = net.createConnection(socket);
  // The inspector never keeps the server's process alive, and its end ends nothing but the tap.
  connection.unref();
  return tapOn(connection, ended);
}

/**
 * The tap of `inspector` on its `connection` to the inspector. A test gives it a connection whose writes end and whose
 * bytes come back only when the test says, so the test sees what each look of the tap finds.
 */
export function tapOn(connection: Duplex, ended?: () => void): Tap {
  let open = true;
  // A refused or broken connection ends only the tap: `close` follows each `error`.
  connection.on("error", () => undefined);
  // The messages that wait, how much of the first one the system took, and the bytes of all of them.
  const waiting: Buffer[] = [];
  let sent = 0;
  let held = 0;
  // Whether a write waits for the system, and whether the inspector moved since the last look: a write started from
  // idle or ended, or the inspector sent a byte back for a read (`dev --inspect` does). A start from idle counts, so
  // only whole intervals of a stall count.
  let writing = false;
  let moved = false;
  let stalled = 0;
  const writeNext = () => {
    const first = waiting[0];
    writing = open && first !== undefined;
    if (!open || first === undefined) return;
    const slice = first.subarray(sent, sent + SLICE);
    connection.write(slice, (error) => {
      // A failed write is followed by `close`.
      if (error) return;
      moved = true;
      sent += slice.length;
      if (sent === first.length) {
        waiting.shift();
        held -= first.length;
        sent = 0;
      }
      writeNext();
    });
  };
  const look = setInterval(() => {
    stalled = writing && !moved ? stalled + 1 : 0;
    moved = false;
    if (stalled >= STALLED_LOOKS) connection.destroy();
  }, LOOK_MS);
  look.unref();
  // Linux wakes the writer of a full unix socket only after the inspector read most of its buffer, so a slow read ends
  // no write for a long time. The byte back shows each read.
  connection.on("data", () => (moved = true));
  connection.on("close", () => {
    open = false;
    clearInterval(look);
    waiting.length = 0;
    ended?.();
  });
  return (to, line) => {
    const message = open && held <= MOST_WAITING ? viewMessage(line) : undefined;
    if (message === undefined) return;
    const bytes = Buffer.from(`${JSON.stringify({ to, message })}\n`);
    waiting.push(bytes);
    held += bytes.length;
    if (!writing) {
      moved = true;
      writeNext();
    }
  };
}

/** The tap of this process's server, the file that node runs, or undefined when no inspector listens for it. */
export function serverInspector(): Tap | undefined {
  const file = process.argv[1];
  try {
    return file ? inspector(inspectSocket(file)) : undefined;
  } catch {
    return undefined;
  }
}
