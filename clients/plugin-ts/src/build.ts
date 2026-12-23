// `npx -p @muse-code/sdk muse-code-plugin build`, the build of a plugin: bundles the plugin's server, with every package it
// imports but Node's own modules, into one `dist/server.mjs` that `node` runs as it is. This module and cli.ts are the
// package's only files that import a package, esbuild, which the command needs and no plugin's runtime does. server.mjs
// stays unminified, so it names each module in a comment by its path from the plugin's folder. One outside it is named
// by where it sits: a `../` path, or on Windows, on another drive or a share, its own path.

import { build, type BuildOptions as EsbuildOptions, type BuildResult, context, formatMessages, type Message, type PartialMessage, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { inspectServer, type ServerInspector } from "./outline.ts";

/** The server's entry when neither `--entry` nor package.json's `"muse": { "server" }` names one. */
export const SERVER_ENTRY = "src/server.ts";

/** An error's system code, as Node names it (`ENOENT`), when it has one. */
const codeOf = (error: unknown): string | undefined => (error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined);

/** The codes of a disk's refusal to read a path, which fail the build with their cause. */
const REFUSALS = new Set(["EACCES", "EPERM"]);

/**
 * `file` as the disk has it: links resolved, as esbuild resolves them, and on Windows each name in its own letter case.
 * `file` itself when it doesn't exist, or when it does but its volume can't resolve it natively, as a RAM disk or a
 * virtual machine's shared folder can't. A refusal, a permission say, fails with its cause, as does any failure for a
 * path that isn't there.
 */
function onDisk(file: string): string {
  try {
    return fs.realpathSync.native(file);
  } catch (error) {
    const code = codeOf(error);
    if (code === "ENOENT" || code === "ENOTDIR" || (!REFUSALS.has(code ?? "") && fs.existsSync(file))) return file;
    throw error;
  }
}

/**
 * esbuild's bundle of a CommonJS package calls `require` for Node's own modules, which an ES module doesn't have: the
 * server makes one.
 */
const REQUIRE = 'import { createRequire as __museCreateRequire } from "node:module";\nconst require = __museCreateRequire(import.meta.url);';

/** A build that failed, with why: esbuild's messages, or what the plugin's folder lacks. */
export class PluginBuildError extends Error {
  override name = "PluginBuildError";
}

export interface BuildOptions {
  /** The plugin's folder. */
  dir: string;
  /** Where server.mjs goes: `<dir>/dist` unless named. A relative path starts at `dir`. */
  out?: string;
  /** The server's entry. A relative path starts at `dir`. */
  entry?: string;
  /** esbuild plugins that the server's bundle runs too. The tests map `@muse-code/sdk/plugin` to its sources with one. */
  plugins?: Plugin[];
}

type Failure = { errors: PartialMessage[]; warnings: PartialMessage[] };
const isFailure = (error: unknown): error is Failure => typeof error === "object" && error !== null && Array.isArray((error as { errors?: unknown }).errors);

/** What package.json's `"muse": { "server" }` names, if anything. */
function namedServer(dir: string): unknown {
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) return undefined;
  try {
    return (JSON.parse(fs.readFileSync(file, "utf8")) as { muse?: { server?: unknown } } | null)?.muse?.server;
  } catch (error) {
    throw new PluginBuildError(`${file} isn't JSON: ${(error as Error).message}`);
  }
}

/** The server's entry, an absolute path: `entry`, else package.json's `"muse": { "server" }`, else `src/server.ts`. */
function serverEntry(dir: string, entry: string | undefined): string {
  const named = entry ?? namedServer(dir);
  if (named !== undefined && (typeof named !== "string" || named === "")) throw new PluginBuildError(`${path.join(dir, "package.json")}: "muse": { "server" } must name a file`);
  const file = path.resolve(dir, (named as string | undefined) ?? SERVER_ENTRY);
  if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  throw new PluginBuildError(named === undefined ? `${dir} has no server: add ${SERVER_ENTRY}, or pass --entry <file>` : `The server's entry ${file} doesn't exist`);
}

/** What a build wrote, and esbuild's warnings about the server as esbuild prints them, or "". */
export interface Built {
  files: string[];
  warnings: string;
}

/** esbuild's options for a plugin's bundle, which give back the bundle and its metafile. */
type Bundle = EsbuildOptions & { write: false; metafile: true };

/** The esbuild options of the plugin in `options.dir`'s bundle, and the server.mjs that it writes. */
function bundle(options: BuildOptions): { config: Bundle; file: string } {
  const given = path.resolve(options.dir);
  if (!fs.statSync(given, { throwIfNoEntry: false })?.isDirectory()) throw new PluginBuildError(`${given} isn't a folder`);
  // The folder as the disk has it, which esbuild works from, so a link to it builds as the folder does. --out
  // stays where the folder as named puts it.
  const dir = onDisk(given);
  const out = path.resolve(given, options.out ?? "dist");
  const entry = serverEntry(dir, options.entry);
  const file = path.join(out, "server.mjs");
  const config: Bundle = { entryPoints: [entry], bundle: true, write: false, metafile: true, outfile: file, absWorkingDir: dir, format: "esm", platform: "node", target: "node22", banner: { js: REQUIRE }, plugins: options.plugins ?? [], logLevel: "silent" };
  return { config, file };
}

/** esbuild's errors, as it prints them. */
const failure = async (errors: PartialMessage[]) => new PluginBuildError((await formatMessages(errors as Message[], { kind: "error", color: false })).join("").trimEnd());

/** Writes server.mjs from a build that esbuild finished. A reader of the file sees the old or the new one whole. */
async function written(result: BuildResult<Bundle>, file: string): Promise<Built> {
  // server.mjs is one JavaScript file, so a server's CSS would go nowhere, or into server.mjs from a CSS entry. CSS
  // imported with a type, as text or bytes, is a value in server.mjs.
  const css = Object.entries(result.metafile.inputs).filter(([input, { with: attributes }]) => input.endsWith(".css") && !attributes?.type).map(([input]) => input);
  if (css.length) throw new PluginBuildError(`${css.join(", ")}: server.mjs holds no CSS, so a server can't import it. Import the CSS with { type: "text" } or { type: "bytes" } for its value.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, result.outputFiles[0].text);
  fs.renameSync(part, file);
  return { files: [file], warnings: (await formatMessages(result.warnings, { kind: "warning", color: false })).join("").trimEnd() };
}

/** Builds the plugin in `options.dir`. Writes nothing when the build fails. */
export async function buildPlugin(options: BuildOptions): Promise<Built> {
  const { config, file } = bundle(options);
  let result;
  try {
    result = await build(config);
  } catch (error) {
    if (!isFailure(error)) throw error;
    throw await failure(error.errors);
  }
  return written(result, file);
}

/** One build of `dev`: what it wrote, or why it failed. */
export type DevBuild = { built: Built } | { failed: PluginBuildError };

/** The builds of `dev`. */
export interface PluginWatch {
  /** Builds now, as a change of a file that the last build read does while esbuild watches. */
  rebuild(): Promise<void>;
  /** Starts esbuild's watch, which builds again after each change of a file that the last build read. */
  watch(): Promise<void>;
  /** Stops the watch. */
  dispose(): Promise<void>;
}

/**
 * Builds the plugin in `options.dir`, and calls `onBuild` after this build and each later one whose outcome differs
 * from the last one. A build that bundles the same server writes nothing, so a reader of server.mjs sees no change.
 */
export async function watchPlugin(options: BuildOptions, onBuild: (build: DevBuild) => void): Promise<PluginWatch> {
  const { config, file } = bundle(options);
  let last: string | undefined;
  const report: Plugin = {
    name: "muse-code-plugin-dev",
    setup(b) {
      b.onEnd(async (result) => {
        // The bundle's options ask esbuild for its output and its metafile.
        const bundled = result as BuildResult<Bundle>;
        const outcome = result.errors.length ? JSON.stringify(result.errors) : bundled.outputFiles[0].text;
        if (outcome === last) return;
        last = outcome;
        try {
          if (result.errors.length) throw await failure(result.errors);
          onBuild({ built: await written(bundled, file) });
        } catch (error) {
          onBuild({ failed: error instanceof PluginBuildError ? error : new PluginBuildError(String((error as Error)?.message ?? error)) });
        }
      });
    },
  };
  const ctx = await context({ ...config, plugins: [...(config.plugins ?? []), report] });
  // `onEnd` reports a failed build, so its rejection here says nothing more.
  const rebuild = () => ctx.rebuild().then(() => undefined, (error: unknown) => { if (!isFailure(error)) throw error; });
  await rebuild();
  return { rebuild, watch: () => ctx.watch(), dispose: () => ctx.dispose() };
}

/** The name of the command, which starts each line that it prints to stderr. */
const COMMAND = "muse-code-plugin";

/** The oldest major version of Node.js that the plugin tools run on, as the README says. */
export const NODE_MAJOR = 22;

/** How long `dev` waits for esbuild to end its watch after Ctrl-C, in ms. */
const DISPOSE_WAIT_MS = 2_000;

/** How long `dev` keeps running after Ctrl-C at least, in ms, so npm's second SIGINT finds its listener. */
const SECOND_SIGNAL_MS = 250;

/** Settles when `work` settles, or after `ms` at the latest. */
async function settled(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)));
  try {
    await Promise.race([work.catch(() => {}), bound]);
  } finally {
    clearTimeout(timer);
  }
}

export const USAGE = `Usage: npx -p @muse-code/sdk ${COMMAND} build [dir] [--entry <file>] [--out <dir>]
       npx -p @muse-code/sdk ${COMMAND} dev [dir] [--entry <file>] [--out <dir>] [--inspect]

Bundles the Muse Code plugin in dir, the current folder by default, into one file, <dir>/dist/server.mjs: its server
with every package it imports. dev builds it the same way, then again after each change of a file that the server
imports, until Ctrl-C. It prints each build's file or its errors, and goes on.

  --entry <file>  The server's entry, instead of package.json's "muse": { "server": "<file>" } or ${SERVER_ENTRY}.
  --out <dir>     Writes server.mjs into this folder instead of <dir>/dist.
  --inspect       dev shows each tree that the server sends and each view event, for a server that Muse Code starts
                  after the first build. Not on Windows.
  -h, --help      Prints this help.

Paths on the command line start at the current folder; paths in package.json start at dir.

esbuild's warnings go to stderr, and the build still writes server.mjs. server.mjs holds no CSS, so a server that
imports CSS fails, unless it imports the CSS with { type: "text" } or { type: "bytes" }. server.mjs names every module
in a comment by its path from dir. One outside dir is named by where it sits: a ../ path, or on Windows, on another
drive or a share, its own path.

Exits with 0 when it wrote server.mjs, 1 when the build failed, and 2 for a wrong command line. dev exits with 0 at
Ctrl-C.
`;

export interface CliIo {
  cwd?: string;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  /** esbuild plugins for the tests: see `BuildOptions.plugins`. */
  plugins?: Plugin[];
  /** Stops `dev` when it settles, in place of Ctrl-C or SIGTERM. */
  stop?: Promise<void>;
  /** The temporary folder, which holds the socket of `dev --inspect`: `os.tmpdir()` unless named. */
  tmp?: string;
  /** The version and the path of the Node.js that runs the command: this process's own unless named. */
  node?: { version: string; path: string };
}

/** Runs the package's command with `argv`, the arguments after its name, and returns the exit code. */
export async function cli(argv: string[], io: CliIo = {}): Promise<number> {
  const cwd = io.cwd ?? process.cwd();
  const stdout = io.stdout ?? ((text: string) => void process.stdout.write(text));
  const stderr = io.stderr ?? ((text: string) => void process.stderr.write(text));
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { entry: { type: "string", multiple: true }, out: { type: "string" }, inspect: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    });
  } catch (error) {
    stderr(`${COMMAND}: ${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = args;
  if (values.help) {
    stdout(USAGE);
    return 0;
  }
  const [command, dir, ...extra] = positionals;
  const misuse = command === undefined ? "name a command" : command !== "build" && command !== "dev" ? `there is no command ${command}` : extra.length ? `${command} takes one folder, not ${positionals.length - 1}` : (values.entry?.length ?? 0) > 1 ? "pass --entry once" : values.inspect && command === "build" ? "only dev takes --inspect" : "";
  if (misuse) {
    stderr(`${COMMAND}: ${misuse}\n\n${USAGE}`);
    return 2;
  }
  // Under a Node.js older than esbuild's package for the platform supports, npm skips that package, an optional
  // dependency, and esbuild then fails with an error about optional dependencies. So the command checks Node.js first.
  const node = io.node ?? { version: process.versions.node, path: process.execPath };
  if (Number.parseInt(node.version, 10) < NODE_MAJOR) {
    stderr(`${COMMAND} ${command}: the plugin tools need Node.js ${NODE_MAJOR} or later, and ${node.path} is Node.js ${node.version}\n`);
    return 1;
  }
  const options = {
    dir: path.resolve(cwd, dir ?? "."),
    out: values.out === undefined ? undefined : path.resolve(cwd, values.out),
    entry: values.entry?.[0] === undefined ? undefined : path.resolve(cwd, values.entry[0]),
    plugins: io.plugins,
  };
  const report = (built: Built) => {
    // A warning fails nothing: esbuild built the server as it would have without one.
    if (built.warnings) stderr(`${COMMAND} ${command}: ${built.warnings}\n`);
    for (const file of built.files) stdout(`${path.relative(cwd, file) || file}\n`);
  };
  try {
    if (command === "build") {
      report(await buildPlugin(options));
      return 0;
    }
    // A terminal's Ctrl-C signals its whole process group: `dev`, esbuild's service process and, through `npx`, npm,
    // which then sends `dev` a second SIGINT a few ms later. With no listener, as also while the process exits, Node's
    // default would end `dev` with code 130. So the listeners stay, and `dev` exits no sooner than SECOND_SIGNAL_MS
    // after the first signal. The same Ctrl-C can end esbuild's service, and then its answer to the dispose never comes,
    // so the wait for it has a bound.
    const stop = io.stop ?? new Promise<void>((resolve) => void process.on("SIGINT", () => resolve()).on("SIGTERM", () => resolve()));
    // The inspector listens after the first build that wrote server.mjs, whose real path names its socket. The builds
    // go on without it when it can't listen.
    let inspect: Promise<ServerInspector | undefined> | undefined;
    const inspected = async (file: string): Promise<ServerInspector | undefined> => {
      try {
        const inspector = await inspectServer(file, (text) => stdout(`${text}\n`), io.tmp);
        stderr(`${COMMAND} dev: the inspector waits for Muse Code to start ${path.relative(cwd, file) || file}\n`);
        return inspector;
      } catch (error) {
        stderr(`${COMMAND} dev --inspect: ${(error as Error).message}\n`);
        return undefined;
      }
    };
    const watch = await watchPlugin(options, (build) => {
      if (!("built" in build)) return stderr(`${COMMAND} dev: ${build.failed.message}\n`);
      report(build.built);
      if (values.inspect) inspect ??= inspected(build.built.files[0]);
    });
    await watch.watch();
    stderr(`${COMMAND} dev: watching ${path.relative(cwd, options.dir) || "."}; Ctrl-C stops\n`);
    await stop;
    await Promise.all([settled(watch.dispose(), DISPOSE_WAIT_MS), new Promise((resolve) => setTimeout(resolve, SECOND_SIGNAL_MS))]);
    await (await inspect)?.close();
    return 0;
  } catch (error) {
    stderr(`${COMMAND} ${command}: ${error instanceof PluginBuildError ? error.message : String((error as Error)?.stack ?? error)}\n`);
    return 1;
  }
}
