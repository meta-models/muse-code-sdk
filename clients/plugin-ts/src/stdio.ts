// The connection of a plugin's own process: the app starts the server with
// the command in the plugin's `mcp.json` and talks MCP on its stdin and stdout, one JSON-RPC message per line.

import { StringDecoder } from "node:string_decoder";
import type { Transport } from "./index.ts";
import { serverInspector } from "./inspect.ts";

/**
 * This process's stdin and stdout as the plugin's MCP connection. Muse Code stops the server when it closes stdin and
 * sends SIGTERM at the same time, then SIGKILL 2 s later: the first of the two closes the connection, once. With the
 * process's own stdin, a SIGTERM ends the process when the stop work settles, as Node's default ends it. On Windows,
 * Muse Code sends neither: it asks with `muse/plugin/shutdown`, which `serve` answers once the stop work settles, then
 * ends the server's process tree. So the connection doesn't close there. When `stdio()` starts and a process already
 * listens on this server's inspector socket, in a folder that only this user may enter, each view message also goes to
 * that process until either side ends (not on Windows). `muse-code-plugin dev --inspect` listens there.
 */
export function stdio(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Transport {
  const inspect = serverInspector();
  return {
    send: (message) => {
      inspect?.("app", message);
      void output.write(`${message}\n`);
    },
    // Lines are read only once someone listens, so none arrives before the server can take it. A message ends only at
    // LF, as MCP's stdio framing says: from Node 24 on, readline also ends a line at U+2028 and U+2029, which JSON keeps
    // raw inside a string. A CR before the LF goes, and the input's end ends a last line, as readline did.
    onMessage: (heard) => {
      const listener = inspect ? (line: string) => (inspect("server", line), heard(line)) : heard;
      const decoder = new StringDecoder("utf8");
      // The parts of the line that has no end yet. The search for LF reads only the new text, so a long line that
      // arrives in many chunks costs its length, not its length times the count of the chunks.
      let parts: string[] = [];
      const take = (text: string) => {
        let start = 0;
        for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n", start)) {
          parts.push(text.slice(start, end));
          listener(withoutCr(parts.join("")));
          parts = [];
          start = end + 1;
        }
        if (start < text.length) parts.push(text.slice(start));
      };
      input.on("data", (chunk: Buffer | string) => take(typeof chunk === "string" ? chunk : decoder.write(chunk)));
      input.once("end", () => {
        take(decoder.end());
        const rest = parts.join("");
        parts = [];
        if (rest) listener(withoutCr(rest));
      });
    },
    onClose: (listener) => {
      const own = input === process.stdin;
      let closing: Promise<void> | undefined;
      // The stop work's error goes to stderr, which Muse Code keeps in the plugin's diagnostics.
      const close = () =>
        (closing ??= Promise.resolve()
          .then(listener)
          .then(
            () => {},
            (error: unknown) => {
              console.error(error);
              if (own) process.exitCode = 1;
            },
          ));
      input.once("end", () => void close());
      if (!own) return;
      // A listener stops Node's default end at SIGTERM, so the process ends itself once the stop work settles.
      let signalled = false;
      const terminate = () => {
        if (signalled) return;
        signalled = true;
        void close().then(() => {
          process.off("SIGTERM", terminate);
          process.kill(process.pid, "SIGTERM");
        });
      };
      process.on("SIGTERM", terminate);
    },
  };
}

const withoutCr = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);
