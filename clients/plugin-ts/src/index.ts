// @muse-code/sdk/plugin, the plugin API v1 SDK: a plugin's MCP server as `definePlugin` makes it,
// with its commands, a call's signal and forms, the `muse/plugin` extension's facts, settings, pushes, notifications
// and actions, the status items, the terminal app's views, the model call, the data layer, the hooks, the service call,
// a view's text for a snapshot test (`paintView`, paint.ts), and the public types. It imports nothing outside this
// folder. `npm run build` builds it into dist/ for the package.
// stdio.ts connects a plugin's own process, and errors.ts holds the errors that the server answers. A view's state
// belongs to the server, which sends it to every open instance in both apps: patch.ts makes its patches.

export type * from "./manifest.generated.ts";
import type { Action, Caller, CallThread, CommandRun, SlashArguments, HookAnswers, HookEvent, HookInputs, DataProject, DataResource, DataToolCall, DataTurn, Machine, ModelComplete, ModelCompletion, PluginsCall, PluginsCallAnswer, ServiceCall, ServiceCallReason, Project, ProjectFilter, QuestionReply, SessionEvent, SessionFeedEnd, SessionMark, SessionRecord, SessionsSend, SessionsStart, SettingValue, StatusUpdate, Surface, ThreadNotFound, ThreadStarted, ToolCallFilter, Tree, TurnFilter, ElementUsed, ReplyToolResult, ReplyView, TreeRefused, ViewClosed, ViewOpen, ViewResized, WhenValue } from "./manifest.generated.ts";
import { InvalidParams, ProtocolError, ServiceCallError } from "./errors.ts";
import { EarlyPushes } from "./early-pushes.ts";
import { applyPatch, diff, type PatchOp } from "./patch.ts";
import { treeProblem } from "./tree-limits.ts";
export { InvalidParams, ProtocolError, ServiceCallError };
export type { PatchOp };
export { paintView } from "./paint.ts";
export type { PaintOptions } from "./paint.ts";

/** A JSON value. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/**
 * `T` as JSON can hold it, for a view's state type, which may be an `interface` with no index signature: a part that JSON
 * can't carry, a Date, a Map, a Set, a function, a bigint or a symbol, is `never`, so a state with one fails to compile
 * where it is set instead of reaching the pages as something else.
 */
export type JsonShape<T> = T extends string | number | boolean | null | undefined ? T
  : T extends bigint | symbol | Date | ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | ((...args: never[]) => unknown) ? never
  : T extends readonly (infer U)[] ? readonly JsonShape<U>[]
  : { [K in keyof T]: JsonShape<T[K]> };

/** Something the plugin can undo, like a registration. A second `dispose` does nothing. */
export interface Disposable {
  dispose(): void;
}

/**
 * The plugin's one MCP connection, a JSON-RPC message per text: a built-in's channel, or `stdio()` for a plugin's own
 * process.
 */
export interface Transport {
  send(message: string): void;
  onMessage(listener: (message: string) => void): void;
  /** The app closed the connection. The listener's promise holds the end until the plugin's stop work settles. */
  onClose(listener: () => void | Promise<void>): void;
}

/** A tool as MCP's `tools/list` gives it. The server decides its schemas, annotations and `_meta`. */
export interface Tool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: { type: "object"; [keyword: string]: unknown };
  outputSchema?: { type: "object"; [keyword: string]: unknown };
  annotations?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
  [field: string]: unknown;
}

/** A tool call's answer: MCP's `CallToolResult`. */
export interface ToolResult {
  content: { type: string; [field: string]: unknown }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
  [field: string]: unknown;
}

/** One progress note. MCP asks that `progress` go up with each note; with `total` above 0, the app shows a percent. */
export interface Progress {
  progress: number;
  total?: number;
  /** Words for a person: the app shows them beside the percent. */
  message?: string;
}

/**
 * A toast in the app's window, with the `toasts` capability. Its first line is the plugin's name. It shows for 30 s, and
 * a plugin has at most one on screen and at most 5 in any 60 s.
 */
export interface Toast {
  /** At most 1,024 characters. */
  text: string;
  /** `info` when it is absent. */
  tone?: "info" | "error";
  /** The `id` of one of the manifest's `contributes.toastGroups`. */
  group?: string;
  actions?: [ToastAction];
  /**
   * `true` also posts the toast as an OS notification while Muse Code isn't in front, unless the person turned that off
   * on the plugin's card or turned Muse Code's notifications off. It still counts as one toast.
   */
  os?: boolean;
}

/** A toast's button: picking it runs one of the plugin's commands as a call that the person started. */
export interface ToastAction {
  /** At most 64 characters. */
  label: string;
  /** The `id` of one of the manifest's `contributes.commands`. */
  command: string;
  /** What the command gets as `_meta["muse/command"].args`: at most 1,024 characters as JSON. */
  args?: { [key: string]: Json };
}

/** How far a progress item of the plugin's own is. With `total` above 0, the app shows the percent. */
export interface ProgressReport {
  progress?: number;
  total?: number;
  /** Words for a person, after the percent. */
  message?: string;
}

/** A progress item's start. With `onCancel`, the person may cancel the item on the plugin's Settings card. */
export interface ProgressBegin extends ProgressReport {
  /** Runs once when the person cancels the item. The item shows until the plugin ends it. */
  onCancel?(): void;
}

/**
 * A form as MCP's `elicitation/create` sends it: what it asks, and its fields as a flat object schema. Each field is
 * one of MCP's primitive schemas: text, a number, a switch or a choice. The app refuses a form with a field it can't
 * show.
 */
export interface Form {
  message: string;
  requestedSchema: { type: "object"; properties: Record<string, Record<string, unknown>>; required?: string[]; [keyword: string]: unknown };
}

/** A field's value in a form's answer: text, a number, a switch's state, or a multiple choice's values. */
export type FormValue = string | number | boolean | string[];

/**
 * The person's answer to a form, as MCP's `ElicitResult`: `accept` with each field's value, or `decline`. It is
 * `cancel` when they closed the form, or when the call ended before they answered.
 */
export type FormAnswer = { action: "accept"; content: Record<string, FormValue> } | { action: "decline" } | { action: "cancel" };

/** The call that a tool handler answers. */
export interface ToolCall {
  /**
   * Reports progress while the call runs, as MCP's `notifications/progress` on the call's token: the app shows it on the
   * plugin's own surfaces. It does nothing when the caller asked for no progress, or once the call has answered or its
   * signal aborted.
   */
  progress(note: Progress): void;
  /**
   * Aborts when the app cancels the call, or the connection closes. Then `call.progress` sends nothing, and after the
   * app's cancel the SDK sends no answer. Pass it to the call's own work, as in `fetch(url, { signal: call.signal })`, to
   * stop work that nobody waits for.
   */
  readonly signal: AbortSignal;
  /**
   * Asks the person to fill in a form, as MCP's `elicitation/create`, and resolves with their answer. The handler waits
   * for it and doesn't run again. When the call ends first, the app takes the form off, and the answer is `cancel`. It
   * rejects with a `ProtocolError`: the app's error, or -32601 when the app's `initialize` declared no forms.
   */
  ask(form: Form): Promise<FormAnswer>;
  /**
   * The project folder that the call comes from, with the `workspace.projects` capability: a model's call, its thread's
   * folder on this computer; a call from a view beside a thread, that thread's folder, also on a connected machine as
   * an `ssh://` URI. A plugin whose manifest sets `connectedMachines` to `false` gets no folder of a connected machine.
   * None for a call from anywhere else.
   */
  readonly project?: Project;
  /**
   * Who made the call, from its call context, `_meta["muse/call"]`, which the app sends on each call: `model`, `view`
   * or `host`. None without a context, or for a caller that the SDK doesn't know.
   */
  readonly caller?: Caller;
  /** The call's thread, by the plugin's own ID, from its call context. None when the call has no thread. */
  readonly thread?: CallThread;
  /**
   * Whether the call's result may carry an action, from its call context. When it is `false`, a result with an action
   * fails the call with the error `notPersonCaused` (-31802), because the app would drop the action.
   */
  readonly actions?: boolean;
}

export type ToolHandler = (args: Record<string, unknown>, call: ToolCall) => ToolResult | Promise<ToolResult>;

/** A command's answer: a tool result whose `content` may be left out, as a command that only acts has none. */
export type CommandResult = Partial<ToolResult>;

/**
 * Runs a command a person ran: `command` is the call's `_meta["muse/command"]`, how they ran it and
 * what it runs on. The result may carry one action in `_meta["muse/actions"]`, as a person's call may.
 */
export type CommandHandler = (command: CommandRun, call: ToolCall) => CommandResult | void | Promise<CommandResult | void>;

/**
 * Runs a `/` command that a person ran in the composer: `args.text` is what they typed after its name. The text blocks
 * of the result go into their draft, which only they send, and the result may carry one action in
 * `_meta["muse/actions"]`, as a command's may.
 */
export type SlashCommandHandler = (args: SlashArguments, call: ToolCall) => CommandResult | void | Promise<CommandResult | void>;

/**
 * Answers a hook at its event: `input` is the call's arguments, what the event gives, and the answer goes back in the
 * result's `structuredContent`. The app waits for the hook's `timeoutMs` at most, and takes a late, failed or wrong answer
 * as `continue`.
 */
export type HookHandler<E extends HookEvent> = (input: NonNullable<HookInputs[E]>, call: ToolCall) => NonNullable<HookAnswers[E]> | Promise<NonNullable<HookAnswers[E]>>;

/**
 * What `tui` gets beside the state: the app it draws for. In the terminal app (TUI), the open view's instance and size
 * too; Muse Code gets one tree for each state version, which every open instance shares.
 */
export type RenderContext = { surface: "desktop" } | (Pick<ViewOpen, "instance" | "columns" | "rows" | "geometry"> & { surface: "tui" });

/** An element event: from the TUI, with its open view's instance, or from Muse Code's page, with none. */
export type ViewEvent = ElementUsed | Omit<ElementUsed, "instance">;

/** A view that the server serves in both apps. It needs `tui`. */
export interface ViewDefinition<S = Json> {
  /** The view's tool: the manifest's `views[].tool`. The SDK lists it as a tool that only the app may call. */
  tool: string;
  /** The view's first state, which the server alone changes: null when it is absent. At most 256 KiB as JSON. */
  state?: S;
  /**
   * Makes the view's tree from the state, or null for none. Its `root` is one element, so a `Fragment` there throws.
   * Muse Code draws the tree with a page of its own. Muse Code's band, above its composer, draws a `tui.band` view's
   * tree where `host.supports("views.band@1")` is true. The name is the Muse terminal app's (TUI's), which draws only
   * trees.
   */
  tui(state: S, context: RenderContext): Tree | null;
  /** Runs when the TUI closes one of the view's open views, with why. A close that the plugin sends does not run it. */
  onClose?(closed: ViewClosed): void;
  /**
   * Runs one time after each close of one of the view's open views in the TUI, with its instance: after `onClose` for a
   * close that the TUI reports, and after the registration's `close`. The registration's `dispose` runs it for no view.
   */
  afterClose?(instance: string): void;
  /** Runs when an element's handler throws or rejects, after the SDK writes the error to stderr. The view keeps its tree. */
  onError?(error: unknown, event: ViewEvent): void;
}

/** The server's state of one view. A change goes to every open instance in both apps. */
export interface ViewStateHolder<S = Json> {
  /** The state now. A change made in place to it reaches the pages only when `set` takes it. */
  get(): S;
  /**
   * Makes `value` the state; the SDK sends what changed since the last `set` or `patch`, a change made in place to the
   * value of `get()` included. A value equal to the state, in any order of its keys, sends nothing.
   */
  set(value: S & JsonShape<S>): void;
  /**
   * Changes the state as the last `set` or `patch` left it with RFC 6902 `add`, `remove` and `replace` steps, which the
   * SDK sends as they are. No steps send nothing.
   */
  patch(ops: readonly PatchOp[]): void;
}

/**
 * Not a part of the API, and a later version can change it. Muse Code's own page build, which is not in this
 * package, gives a view object a `desktop` property that holds the view's page as one HTML file, and the server
 * serves that page. This package builds no page, and its types do not name the property.
 */
type PageHook = { desktop?: { html?: unknown } };

/** A view's registration. Its `dispose` leaves the tool listed, as a disposed tool's does, and forgets the open views. */
export interface ViewRegistration<S = Json> extends Disposable {
  readonly state: ViewStateHolder<S>;
  /** Renders each open TUI view again, or only `instance`, and sends its tree with the next version. */
  update(instance?: string): void;
  /** Closes the open TUI view `instance`. */
  close(instance: string): void;
}

/** The call that a `reply` view's row shows in the TUI: its arguments, then its result once it ended. */
export interface ReplyCall {
  /** The model's arguments to the view's tool. */
  arguments: Record<string, unknown>;
  /** The call's result, as MCP's `CallToolResult` holds it; absent while the call runs. */
  result?: Omit<ReplyToolResult, "_meta">;
}

/**
 * A `reply` view in the terminal app (TUI), with the proposals `views.tui@1` and `views.reply@1`: the TUI shows its tree in
 * the row of each call of the view's tool, a model tool that the plugin registers with `host.tools.register`. Muse Code
 * shows a `reply` view as its tool's page instead.
 */
export interface ReplyDefinition {
  /**
   * Makes the row's tree from the call, or null for none: when the call starts to run, and again when it ends. The SDK
   * marks the tree after the result `final`, the row's last. With no tree after the result, from null or a throw, the
   * row ends with the TUI's usual body for the call, and not with the tree before it. The row takes no keys, so its
   * elements' handlers never run.
   */
  tui(call: ReplyCall, context: Extract<RenderContext, { surface: "tui" }>): Tree | null;
  /**
   * Runs when `tui` throws, after the SDK writes the error to stderr. The SDK sends no tree for that draw, as for null.
   */
  onError?(error: unknown): void;
}

/** A resource as MCP's `resources/list` gives it, like a view's `ui://` page. */
export interface Resource {
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  _meta?: Record<string, unknown>;
  [field: string]: unknown;
}

/** What a resource holds now: text, or bytes as base64 in `blob`. The SDK adds the resource's `uri` and `mimeType`. */
export type ResourceContents = ({ text: string } | { blob: string }) & { _meta?: Record<string, unknown> };

export type ResourceReader = () => ResourceContents | Promise<ResourceContents>;

/** Each setting's value, by its key in `contributes.settings`. */
export type SettingValues = Readonly<Record<string, SettingValue>>;

/** One page of a data resource's records, newest first, and the cursor of the next page: null after the last one. */
export interface DataRecords<R> {
  records: R[];
  nextCursor: string | null;
}

/**
 * A change of a subscription's records: the records that changed, newest first, each one whole; or a reset, after which
 * the plugin reads again, because more changed than one push holds or the person changed the picked projects.
 */
export type DataChange<R> = { records: R[]; reset?: undefined } | { records: []; reset: true };

/**
 * A push of `host.sessions.subscribe`: the whole list of the sessions that run on this computer, or null and the TUI's
 * words after a read of its session registry that failed while it kept no list.
 */
export type SessionListChange = { sessions: SessionRecord[]; error?: undefined } | { sessions: null; error: string };

/**
 * A push of `host.sessions.follow`: the session's events, oldest first, with `reset` on the first push of a history that
 * the TUI reads again; or its last push, with `ended` and why the feed ended.
 */
export type SessionEventsPush = { events: SessionEvent[]; reset?: true; ended?: undefined } | { events: []; ended: true; reason?: SessionFeedEnd };

/** One resource of the data layer: its records, read a page at a time, and their changes. */
export interface DataSource<R, F> {
  /**
   * One page of the records that `filter` matches, at most `limit` (1 to 200, 50 when absent), after `cursor`, the
   * `nextCursor` of the page before for the same filter.
   */
  list(filter?: F, page?: { cursor?: string; limit?: number }): Promise<DataRecords<R>>;
  /** Runs `listener` at each change of the records that `filter` matches, until the dispose. */
  subscribe(filter: F, listener: (change: DataChange<R>) => void): Disposable;
}

/**
 * What `activate` gets: the plugin's registrations, the list of what to undo when the server stops, and what the app
 * tells the plugin. The app's facts come with its `initialize`, which comes after `activate` settles, so `activate`
 * reads empty values; a listener that it adds hears the start values when they come.
 */
export interface PluginHost {
  /** What the plugin registered or opened: the SDK disposes each one, in this order, after `deactivate` settles. */
  readonly subscriptions: Disposable[];
  readonly tools: {
    /**
     * Lists `tool` in `tools/list`, and answers its `tools/call` with `handler`. No live registration may hold its name.
     * After a dispose, the tool stays listed until the server exits, and a call to it gets a result with `isError: true`.
     */
    register(tool: Tool, handler: ToolHandler): Disposable;
  };
  readonly resources: {
    /** Lists `resource` in `resources/list`, and answers its `resources/read` with `read`. Its URI must be new. */
    register(resource: Resource, read: ResourceReader): Disposable;
  };
  readonly commands: {
    /**
     * Answers the command `id` that the manifest's `contributes.commands` names, with `handler`: it lists `id` as a tool
     * that only the app may call, so no model runs it. A call without `_meta["muse/command"]` answers -32602, so a view
     * runs the command only right after the person pressed in it, and only a view that an action showed (`views.show`,
     * trigger `button`). No live tool may hold the name. After a dispose, the command's tool stays listed, as a disposed
     * tool does.
     */
    register(id: string, handler: CommandHandler): Disposable;
  };
  readonly slashCommands: {
    /**
     * Answers the `/` command whose tool `id` the manifest's `composer.slashCommands` names, with `handler`: it lists
     * `id` as a tool that only the app may call, with the one argument `text`, so no model runs it. A call whose `text`
     * isn't a string answers -32602. No live tool may hold the name. The manifest lists `composer.slashCommands@1`.
     */
    register(id: string, handler: SlashCommandHandler): Disposable;
  };
  readonly hooks: {
    /**
     * Answers the hook tool `tool` that the manifest's `contributes.hooks` names for `event`, with `handler`: it lists
     * `tool` as a tool that only the app may call, so no model runs it. A call without `_meta["muse/hook"]` for `event`,
     * or whose input `event` can't have, answers -32602, and the handler doesn't run. No other live tool may hold the
     * name, but one tool may answer several events, a registration each; a second registration of one event throws. The
     * manifest lists the event's capability and `hooks@1`, and starts the plugin at launch.
     */
    register<E extends HookEvent>(tool: string, event: E, handler: HookHandler<E>): Disposable;
  };
  /**
   * Resolves once the app listens to the plugin's toasts and progress: the app's `initialize` offered the `muse/plugin`
   * extension, the SDK echoed it, and the app then sent MCP's `notifications/initialized`. It resolves once, and never
   * when the app offers no extension. `activate` runs before the app's `initialize`, so send from `host.ready.then(...)`.
   * Don't await it in `activate`: the server answers no request until `activate` settles, so the plugin would never start.
   * For a plugin that starts on first use, Muse Code starts the server once after Allow to check its tools, and then
   * stops it. `ready` resolves in that run too, but the app shows none of its toasts and progress.
   */
  readonly ready: Promise<void>;
  /** The app's toasts. Before `ready` resolves, `show` sends nothing, and the toast is lost. */
  readonly toasts: {
    show(toast: Toast): void;
  };
  /**
   * Progress of the plugin's own, by an ID that it picks, on the plugin's own surfaces: its views' titles, its rows in
   * the Plugins menus and its Settings card. A plugin has at most 16 items at a time. Before `ready` resolves, these
   * send nothing, and the note is lost.
   */
  readonly progress: {
    /** Starts item `id`, or starts it again. */
    begin(id: string, note?: ProgressBegin): void;
    /** Changes item `id`: the note replaces its words and numbers. */
    report(id: string, note: ProgressReport): void;
    end(id: string): void;
  };
  /**
   * The badge on the plugin's own rows: its rows in the Plugins menus and its pinned item in the sidebar. It shows while
   * the server runs. Before `ready` resolves, `set` sends nothing, and the count is lost.
   */
  readonly badge: {
    /** Shows `count`, a whole number from 0, as the badge; 0 removes it. A row shows up to 99, then "99+". */
    set(count: number): void;
  };
  /**
   * The plugin's own `when` keys, `plugin.<id>.<key>` in its clauses. While the server doesn't run, each key has its
   * `whenDefaults` value. Before `ready` resolves, `set` sends nothing, and the keys are lost.
   */
  readonly when: {
    /**
     * Gives each key in `keys` its value; `null` gives a key back its `whenDefaults` value. A key's name is 1 to 64
     * letters, digits, `_` or `-`, starting with a letter. A plugin has at most 64 keys, its defaults included.
     */
    set(keys: { [key: string]: WhenValue | null }): void;
  };
  /**
   * The plugin's short status lines, with the `status` capability and the proposal `status@1`, by the `id` of one of the
   * manifest's `contributes.statusItems`: the Muse terminal app (TUI) shows them in its status bar, and Muse Code in a
   * row under the composer. Only some builds of each app serve them: `supports("status@1")` says whether this one does.
   * Before `ready` resolves, these send nothing, and the text is lost.
   */
  readonly status: {
    /** Shows `text` after the item's title. An empty `text` clears the item. Each app shows its first 48 characters. */
    set(id: string, status: Omit<StatusUpdate, "id">): void;
    clear(id: string): void;
  };
  /** The app's facts. Each is null until the app's `initialize`, and when the app doesn't offer the extension. */
  readonly env: {
    /** The language that the app shows, as a BCP 47 tag such as `en` or `pt-BR`. */
    readonly locale: string | null;
  };
  /**
   * The project folders open on this computer, with the `workspace.projects` capability. The app pushes the whole list
   * right after its `notifications/initialized`, after `ready` resolves, and again after each change.
   */
  readonly workspace: {
    /** The whole list now; empty until the first push, and without the capability. */
    readonly projects: readonly Project[];
    /** Runs `listener` with the whole list at each push, the first one included. */
    onProjectsChanged(listener: (projects: readonly Project[]) => void): Disposable;
  };
  /**
   * This computer and the machines that the app reaches over SSH, with the `machines.read` capability. The app pushes the
   * whole list right after its `notifications/initialized`, after `ready` resolves, and again after each change.
   */
  readonly machines: {
    /** The whole list now; empty until the first push, and without the capability. */
    readonly list: readonly Machine[];
    /** Runs `listener` with the whole list at each push, the first one included. */
    onChanged(listener: (machines: readonly Machine[]) => void): Disposable;
  };
  /**
   * The threads that the plugin starts, with the `sessions.start` capability, and the sessions that the TUI lists, with
   * the `sessions.read` capability.
   */
  readonly sessions: {
    /**
     * Runs `listener` each time a `host.actions.startThread` with `options.ref` started its thread, with the `ref` and
     * the plugin's own ID for the thread, which `host.actions.openThread` takes and a command's `thread.id` names. The app
     * tells only the run that sent the action. Keep the ID yourself, for example in your data folder.
     */
    onThreadStarted(listener: (started: ThreadStarted) => void): Disposable;
    /**
     * Runs `listener` each time a `host.actions.openThread` named a thread that Muse Code can't find, for example one
     * that the person deleted, with your own ID for it. Muse Code opened nothing and told the person so. Forget the ID,
     * so the person's next call can start a new thread. The app tells only the run that sent the action.
     */
    onThreadNotFound(listener: (missing: ThreadNotFound) => void): Disposable;
    /**
     * Changes how the thread `thread`, your own ID from `host.sessions.onThreadStarted` or a command's `thread.id`, shows
     * in the person's thread list, with the `sessions.mark` capability and the proposal `sessions.mark@1`: its label,
     * its group, its pin, and whether it is archived. `null` removes a label or a group, and a mark that you don't name
     * stays as it is. It needs no call of the person's. Muse Code changes only a thread that your plugin started, never
     * a mark that the person set or changed there, and reads at most 60 marks in any 60 s. Only some builds serve it:
     * `supports("sessions.mark@1")` says whether this one does. Sends nothing for an empty `marks`.
     */
    mark(thread: string, marks: Omit<SessionMark, "thread">): void;
    /**
     * The Muse sessions that run on this computer, the TUI's own session and its side chats among them, with the
     * `sessions.read` capability (Stable, so no proposal is needed), which only the Muse terminal app (TUI) serves:
     * `supports("sessions.read@1")` says whether this one does. It waits for `ready` before it sends. If the app does
     * not serve it, it rejects with -32601 and sends nothing. A list that the app refuses rejects with a
     * `ProtocolError` that holds the app's code, message and data, such as -32603 when the TUI can't read its session
     * registry.
     */
    list(): Promise<SessionRecord[]>;
    /**
     * Follows that list, with the same capability: runs `listener` with the whole list as soon as the TUI
     * has it, and again when a session starts or ends, when a listed fact other than `lastActivityAt` changes, or when
     * the TUI's own session changes, until the dispose. After a read that failed while the TUI keeps no list, the
     * listener gets null and the TUI's words. It waits for `ready` before it sends. A subscription that the app refuses,
     * or doesn't serve, writes one line to stderr and tells its listener nothing.
     */
    subscribe(listener: (change: SessionListChange) => void): Disposable;
    /**
     * Follows the session `session`, an ID that `list()` or `subscribe()` gives, with the same capability:
     * runs `listener` with each push of its events until the dispose. The first pushes give each dialog that waits, then
     * the history from the session's newest compaction, and end with a `state` event. Live events follow. A push with
     * `reset` starts that history again. The last push has `ended` and why, such as `unknown` for an ID that no running
     * session has, and the listener hears nothing after it. It waits for `ready` before it sends. A follow that the app
     * refuses, or doesn't serve, writes one line to stderr and tells its listener nothing.
     */
    follow(session: string, listener: (push: SessionEventsPush) => void): Disposable;
    /**
     * Sends `text` to the session `session` as a message, with the `sessions.control` capability (Stable, so no
     * proposal is needed), which only the TUI serves: `supports("sessions.control@1")` says whether this one does. The
     * session's transcript shows it as from the plugin, and its model gets only the text. While a turn runs, `ifBusy`
     * `queue`, the default, runs it after that turn, and `steer` gives it to the running turn. It waits for `ready`
     * before it sends. If the app does not serve it, it rejects with -32601 and sends nothing. A call that the app
     * refuses rejects with a `ProtocolError` that holds the app's code, message and data, such as `sessionRefused`
     * (-31810) with the reason `own` for the TUI's own session or a side chat of it, or `rateLimited` (-31804) past 60
     * messages and answers in 60 s.
     */
    send(session: string, text: string, options?: Pick<SessionsSend, "ifBusy">): Promise<void>;
    /**
     * Answers the questions of the dialog `dialog` that waits in the session `session`, with the same capability, and
     * waits and rejects as `send` does. The first answer wins, and a later one rejects with
     * `sessionRefused` and the reason `noDialog`. It can't answer an approval: only the person's press on a `Button`
     * bound to it does. An answer counts toward the 60 messages and answers of any 60 s.
     */
    answer(session: string, dialog: string, answers: QuestionReply[]): Promise<void>;
    /**
     * Starts a session in a new host on this computer, with `prompt` as its first message, and resolves with the new
     * session's ID, with the same capability. It waits and rejects as `send` does. `options` can name its
     * folder, worktree, model and approval mode. A start that fails rejects with `sessionRefused`, and the new host
     * refuses a mode that the person's settings or the managed policy don't allow. In any 60 s a plugin starts at most 8
     * sessions.
     */
    start(prompt: string, options?: Omit<SessionsStart, "prompt" | "_meta">): Promise<string>;
    /**
     * Stops the turn that runs in the session `session`, and the turns that sends of this TUI queued there, with the same
     * capability. It waits and rejects as `send` does. The session stays on this computer.
     */
    stop(session: string): Promise<void>;
  };
  /**
   * The plugin's side-panel tabs in Muse Code, and its views in the terminal app (TUI), with the proposal
   * `views.tui@1`. A tab's view reads its `instance` in the host context field `muse/placement`.
   */
  readonly views: {
    /**
     * Runs `listener` with a tab's `instance` when the tab ends: the person closed it, or its list went. The app tells
     * only a server that runs then.
     */
    onInstanceEnded(listener: (instance: string) => void): Disposable;
    /**
     * Serves the manifest's view `viewId` in both apps. The tool's page is `ui://view/<viewId>`, an empty page. This
     * package holds no tree page: for an empty page, Muse Code draws the tree with a page of its own. The TUI's opening
     * call gets the first tree; Muse Code's gets the state and its tree. A `viewId` or a tool that a live registration
     * holds throws, and so does a view with no `tui`. The state type `S` takes any type, one declared with `interface`
     * too, which has no index signature to meet `Json` with: the state must still be a JSON value, which the SDK sends
     * as `JSON.stringify` writes it.
     */
    register<S = Json>(viewId: string, view: ViewDefinition<S>): ViewRegistration<S>;
    /**
     * Serves the manifest's `reply` view `viewId` in the TUI: the TUI's push of a call's input opens a row of the view, and
     * the SDK sends the row the tree of `reply.tui` then and at the call's result. A `viewId` that a live registration
     * holds throws. Its `dispose` forgets the open rows.
     */
    registerReply(viewId: string, reply: ReplyDefinition): Disposable;
    /** Runs `listener` when the TUI closes a view of the plugin. */
    onClosed(listener: (closed: ViewClosed) => void): Disposable;
    /** Runs `listener` when a view of the plugin has a new size. The SDK renders nothing for it: call `update`. */
    onResized(listener: (resized: ViewResized) => void): Disposable;
    /** Runs `listener` when the TUI refuses a tree of the plugin's, and the view keeps its last good tree. */
    onRefused(listener: (refused: TreeRefused) => void): Disposable;
  };
  /**
   * Tool results that ask the app to do one thing for the person who started the call. A built result does nothing until
   * the handler returns it. The app does it only for a call that a person started, and only when the plugin's
   * capabilities allow it.
   */
  readonly actions: {
    /**
     * A result that opens `url`, an `https:` or `http:` page, once the handler returns it: in a new tab of Muse Code's
     * browser beside the call's thread when the window shows that thread, else in the person's web browser. Needs
     * `env.browser`.
     */
    openInBrowser(url: string): ToolResult;
    /**
     * A result that shows the file at `path`, relative, in the project folder whose `uri` is `folder` once the handler
     * returns it. Needs `workspace.open`.
     */
    openFile(folder: string, path: string): ToolResult;
    /**
     * A result that reconnects the SSH machine whose `id` is `machine`, as its Retry does, once the handler returns it.
     * Needs `machines.reconnect`.
     */
    reconnect(machine: string): ToolResult;
    /**
     * Opens New Thread, with nothing sent, in `options.project`, any folder URI on this computer or a connected machine,
     * else in the project of the call's thread or file. Needs `sessions.start`, and `sessions.startRemote` for a folder on
     * a connected machine (`ssh://…`).
     */
    newThread(options?: { project?: string }): ToolResult;
    /**
     * Starts a thread with `prompt`, at most 8 KiB, as its first message, in `options.project`, any folder URI on this
     * computer or a connected machine, else in the project of the call's thread or file. A press in a view has no thread,
     * so it needs `project`. A folder outside the person's Projects asks the person first, and a folder that doesn't exist
     * yet is created when the thread starts. The thread doesn't take the focus, and Muse Code tells the person that the
     * plugin started it.
     * `options.open: true` opens the thread in the active chat and gives it the focus instead, with no notification, for
     * a call that a person started. `options.display`, one line of at most 200 characters, is what the chat shows for
     * the first message ("From {plugin}: {display}"), with a "Show full message" disclosure that holds `prompt`; the
     * model still gets `prompt`. `options.name`, one line of at most 128 characters such as "SAGE: my-project", names the
     * thread in the sidebar and everywhere else in place of its first prompt; the person can rename it later.
     * `options.context`, at most 32 KiB, is the plugin's context for the model: instructions or data that the model reads
     * after `prompt`, marked as the plugin's. The chat shows one line for the first message, `display` or else the
     * prompt's first line, and the person can always read the prompt and the context behind "Show full message", so it
     * must hold nothing that the person may not read. `options.marks` gives the thread a label on its row (`label`, at
     * most 32 characters), a group that shows as a section of its own, "{plugin}: {group}" (`group`, at most 48
     * characters), and a pin (`pinned`). Marks need `sessions.mark` with the proposal `sessions.mark@1`: without it, the
     * thread starts with no marks. The person can remove each mark. `options.ref`, 1 to 128 characters, is your own label
     * for the start: once the thread starts, `host.sessions.onThreadStarted` hears it with your own ID for the thread.
     * `options.sidePanel` ties the thread to a page of one of your `sidePanel` views: `view`, the view's `id`, and `path`,
     * the page, such as "/projects/42", which starts with `/` and has no `#` ("/" without it). The first time in each run
     * of Muse Code that the person opens the thread, its side panel shows the view's tab at that page, without taking the
     * focus, and the view reads the page in the host context field `muse/deepLink`. Needs `sessions.start`, and
     * `sessions.startRemote` for a project on a connected machine (`ssh://…`).
     */
    startThread(prompt: string, options?: { project?: string; open?: boolean; display?: string; name?: string; context?: string; marks?: { label?: string; group?: string; pinned?: boolean }; ref?: string; sidePanel?: { view: string; path?: string } }): ToolResult;
    /**
     * Opens the thread whose ID is `thread`, your own ID for it from `host.sessions.onThreadStarted` or a command's
     * `thread.id`, in the active chat with the focus, as a click on its row in the sidebar does, for a call that a person
     * started. A thread that Muse Code can't find opens nothing: Muse Code tells the person so, and
     * `host.sessions.onThreadNotFound` hears it. Needs `sessions.start`.
     */
    openThread(thread: string): ToolResult;
  };
  /**
   * The values of the plugin's settings, with the `settings` capability, and of its `secret` settings, with `secrets`.
   * Only the person changes them, in Settings. The app pushes all the values right after its `notifications/initialized`,
   * after `ready` resolves, and again after each change.
   */
  readonly settings: {
    /** Each setting's value now: its saved value, else its `default`. Empty until the first push. */
    readonly values: SettingValues;
    /** Runs `listener` with all the values at each push, the first one included. */
    onChanged(listener: (values: SettingValues) => void): Disposable;
  };
  /**
   * The plugin's own secret values, such as an OAuth token that it got by itself, which the app keeps encrypted for this
   * install, apart from the `secret` settings that the person enters. Needs the capability `secrets.own` with the
   * proposal `secrets.own@1`. A key has 1 to 64 ASCII letters, digits, dots, underscores or hyphens, the first a letter
   * or a digit; a value has 1 to 8,192 Unicode code points; a plugin keeps at most 32 keys. The person sees each key on
   * the plugin's card and can clear it, and Remove and Replace delete them all. Each call rejects with a ProtocolError
   * that holds the app's code and data when the app refuses it, and with -32601 before `ready` resolves.
   */
  readonly secrets: {
    /** The value saved under `key`, or null. */
    get(key: string): Promise<string | null>;
    /** Saves `value` under `key`, in place of a value saved before. */
    save(key: string, value: string): Promise<void>;
    /** Deletes the value under `key`, if any. */
    delete(key: string): Promise<void>;
  };
  /**
   * The person's model, with the `model` capability and the proposal `model@1`, which only some builds of Muse Code
   * serve: `supports("model@1")` says whether this one does.
   */
  readonly model: {
    /**
     * Asks the person's model for one completion of `request`, on their model allowance, within the plugin's budget
     * for the day. The model sees only `system` and `messages`: no thread, no project, no file and no tool. Resolves
     * with the completion's text, why it stopped and, when the model's provider counted them, the tokens that it used.
     * Rejects with a `ProtocolError` that holds the app's code, message and data, such as `tooLarge` for a request past
     * a bound. Before `ready` resolves, or when the app doesn't serve `model@1`, it rejects with -32601 and sends
     * nothing; a close rejects a call that waits with -32603.
     */
    complete(request: ModelComplete): Promise<ModelCompletion>;
  };
  /**
   * The services that the person approved, with the `services` capability and the proposal `services@1`, which only
   * some builds of Muse Code serve: `supports("services@1")` says whether this one does. The manifest's `services`
   * names each service that the plugin may call.
   */
  readonly services: {
    /**
     * Calls `method` of `service` with `args` (`{}` when absent) as the person, through the app, which holds the
     * credential. `options.machine` names a connected machine where the service runs, as `machines` names it, and
     * `options.cwd` a folder on that machine; `options.timeoutMs` is how long the service may take, 30,000 when
     * absent. Resolves with the service's answer. Rejects with a `ServiceCallError` that holds the reason, the service
     * and a service error's body when the call gives no answer, and with a `ProtocolError` for any other refusal, such
     * as `tooLarge` for arguments over 64 KiB. Before `ready` resolves, or when the app doesn't serve `services@1`, it
     * rejects with the reason `UNAVAILABLE_IN_THIS_BUILD` and sends nothing.
     */
    call(service: string, method: string, args?: Json, options?: Pick<ServiceCall, "machine" | "cwd" | "timeoutMs">): Promise<Json>;
  };
  /**
   * The harness's data, read-only: the projects that the person picked on the plugin's card, and the turns and tool
   * calls of the threads in them, without what they say, read or write. The projects are on this computer and, unless
   * the manifest sets `connectedMachines` to `false`, on connected machines. Each resource
   * needs its capability, `data.projects`, `data.turns` or `data.toolCalls`, with the proposal `data@1`. A call waits
   * for `ready` before it sends. When the app doesn't serve `data@1`, a read rejects with `dataUnavailable` (-31805)
   * and sends nothing. A read that the app refuses rejects with a `ProtocolError` that holds the app's code, message
   * and data. A subscription that the app refuses, or that it doesn't serve, writes one line to stderr and tells its
   * listener nothing.
   */
  readonly data: {
    readonly projects: DataSource<DataProject, ProjectFilter>;
    readonly turns: DataSource<DataTurn, TurnFilter>;
    readonly toolCalls: DataSource<DataToolCall, ToolCallFilter>;
  };
  /**
   * The plugins of the host of the session that the TUI shows, with the `plugins.read` capability and the proposal
   * `plugins.read@1`. Only some builds of the TUI serve it: `supports("plugins.read@1")` says whether this one does.
   * Each call waits for `ready` before it sends. If the app does not serve it, the call rejects with -32601 and sends
   * nothing. A call that the app refuses rejects with a `ProtocolError` that holds the app's code, message and data.
   */
  readonly plugins: {
    /**
     * Sends the MSP plugin method `method`, such as `plugin/list`, with its `params` but without `sessionId` and
     * `commandId`, which the TUI fills, to the host of that session. It resolves with the method's MSP result, as the
     * host sent it. `PluginsCall` lists the methods that each capability allows and the refusals, such as
     * `capabilityNotGranted` (-32601 with `data.capability`) for a write without `plugins.manage`, `hostRefused`
     * (-31812) with the host's error in `data.error`, and -32603 when the person switches to another session before
     * the host answers.
     */
    call(method: string, params?: PluginsCall["params"]): Promise<PluginsCallAnswer>;
    /**
     * Opens the TUI's own review of the plugin `id`, as a `plugin/list` row names it: its page in `/plugins`, where the
     * person approves or rejects it. It needs the person's press in one of the plugin's views just before, else it
     * rejects with `notPersonCaused` (-31802). It resolves once the page shows. The plugin hears nothing of what the
     * person decides.
     */
    review(id: string): Promise<void>;
  };
  /**
   * The app that runs the plugin: `desktop` is Muse Code, `tui` is the Muse terminal app. Null until the app's
   * `initialize`, and when the app doesn't offer the `muse/plugin` extension.
   */
  readonly surface: Surface | null;
  /**
   * Whether the app serves `name` in this build: a view placement such as `global` or `tui.drawer`, a tree element such
   * as `Box`, or a tree element type or prop that a later version adds, with its version, such as `List.items.kind@1`,
   * a capability such as `env.browser`, or a proposal such as `views.tui@1`. The plugin still gets a
   * capability or a Proposed member only when its manifest asks for it. False until the app's `initialize`, and when
   * the app doesn't offer the extension.
   */
  supports(name: string): boolean;
}

export interface PluginDefinition {
  /** The server's name and version, as `initialize` reports them in `serverInfo`. */
  name: string;
  version: string;
  /** Registers the plugin's tools and resources. The server answers no request until it settles. */
  activate(host: PluginHost): void | Promise<void>;
  /**
   * The app is stopping the server: finish the plugin's work. It runs once, then the SDK disposes `host.subscriptions`.
   * Muse Code closes stdin and sends SIGTERM together, then SIGKILL 2 s later, so it has at most those 2 s. On Windows,
   * Muse Code sends `muse/plugin/shutdown` instead, which the SDK answers once this work settles, and it ends the server's
   * process tree at that answer or after 2 s.
   */
  deactivate?(): void | Promise<void>;
}

export interface Plugin {
  /**
   * Runs the plugin on `transport` until the app closes it. Settles once `activate` settles, and rejects when it throws.
   * A built-in exports it as its module's `serve`.
   */
  serve(transport: Transport): Promise<void>;
}

/** A plugin's MCP server. */
export function definePlugin(definition: PluginDefinition): Plugin {
  return { serve: (transport) => serve(definition, transport) };
}

/** The MCP revision the SDK answers when the app asks for one it doesn't speak, and every revision it speaks. */
const LATEST = "2025-11-25";
const REVISIONS = [LATEST, "2025-06-18", "2025-03-26", "2024-11-05"];
/** The extension that carries what the app and the plugin send beyond MCP, and the plugin API that this SDK implements. */
const EXTENSION = "muse/plugin";
const API = "^1.0";
/** The push that brings the settings' values: first right after the app's `notifications/initialized`, then after each change. */
const SETTINGS_CHANGED = "muse/notifications/settings/changed";
/** The push that tells the plugin that the person cancelled one of its progress items. */
const PROGRESS_CANCELLED = "muse/notifications/progress/cancelled";
/** The app's request to finish the plugin's work before a Windows stop ends the server's process tree. */
const SHUTDOWN = "muse/plugin/shutdown";
/** The plugin's requests for its own secrets (`host.secrets`). */
const SECRET_GET = "muse/secrets/get", SECRET_SAVE = "muse/secrets/save", SECRET_DELETE = "muse/secrets/delete";
/**
 * MCP's notice that the app read the server's `initialize` answer. Desktop turns the extension on in the same turn that
 * it sends the notice, so a notification sent after it finds the extension on, where one sent beside the echo can come
 * too early.
 */
const INITIALIZED = "notifications/initialized";
/** The push that tells the plugin that one of its side-panel tabs ended. */
const INSTANCE_ENDED = "muse/notifications/views/instance-ended";
/**
 * A terminal app view's messages: the opening call's `_meta` key, the result's key and the notification that carry its
 * trees, the plugin's close, and the TUI's pushes.
 */
const VIEW = "muse/view";
const TREE = "muse/tree";
const VIEW_CLOSE = "muse/view-close";
const VIEW_CLOSED = "muse/notifications/views/closed";
const VIEW_RESIZED = "muse/notifications/views/resized";
const TREE_REFUSED = "muse/notifications/views/tree-refused";
const ELEMENT_USED = "muse/notifications/views/element-used";
/** The TUI's pushes of a `reply` view's call: its input, which opens the row, and its result. */
const REPLY_INPUT = "ui/notifications/tool-input", REPLY_RESULT = "ui/notifications/tool-result";
/** How many trees of each open view keep their handlers: 400 ms at 20 trees a second. */
const KEPT = 8;
/**
 * A view's state for Muse Code: its change, the state in a result of the view's tool, an element event from the page,
 * and their limits in UTF-16 code units of JSON text.
 */
const STATE_CHANGED = "muse/view-state";
const STATE_META = "muse/viewState";
const ELEMENT = "muse/element";
const STATE_MAX = 262_144;
const PATCH_MAX = 65_536;
/** At most one change of a view every 50 ms. */
const STATE_EVERY = 50;
/** The plugin API's `tooLarge` error code. */
const TOO_LARGE = -31801;
const OPS: readonly unknown[] = ["add", "remove", "replace"] satisfies PatchOp["op"][];
/** The handler prop that runs for each kind of element event. */
const HANDLER = { press: "onPress", input: "onInput", submit: "onSubmit", select: "onSelect", cursor: "onCursor", expand: "onExpand", collapse: "onCollapse", escape: "onEscape", exit: "onExit", key: "onKey", change: "onChange" } as const;
/** The pushes of the open project folders and of the machines. */
const PROJECTS_CHANGED = "muse/notifications/workspace/projects-changed";
const MACHINES_CHANGED = "muse/notifications/machines/changed";
/** The push that tells the plugin its own ID for the thread of a start with a `ref`. */
const THREAD_STARTED = "muse/notifications/sessions/thread-started";
/** The push that tells the plugin that the thread of its open wasn't found. */
const THREAD_NOT_FOUND = "muse/notifications/sessions/thread-not-found";
/** MCP's cancel of a request, which the app sends for a call and the SDK for a form; and MCP's form request. */
const CANCELLED = "notifications/cancelled";
const ELICIT = "elicitation/create";
/** The model call, and the proposal that an app which serves it lists. */
const MODEL = "muse/model/complete";
const MODEL_PROPOSAL = "model@1";
/** The service call, the proposal that an app which serves it lists, its error and that error's reasons. */
const SERVICES = "muse/services/call";
const SERVICES_PROPOSAL = "services@1";
const SERVICE_CALL_FAILED = -31809;
const SERVICE_REASONS: readonly unknown[] = ["NOT_ALLOWED", "UNREACHABLE", "TIMEOUT", "SERVICE_ERROR", "NOT_APPROVED", "UNAVAILABLE_IN_THIS_BUILD"] satisfies ServiceCallReason[];
/** The data layer's requests and push, the proposal that an app which serves them lists, and its error. */
const DATA_READ = "muse/data/read", DATA_SUBSCRIBE = "muse/data/subscribe", DATA_UNSUBSCRIBE = "muse/data/unsubscribe";
const DATA_CHANGED = "muse/notifications/data/changed";
const DATA_PROPOSAL = "data@1";
/** The session list's requests and push, and the proposal that a TUI which serves them lists. */
const SESSIONS_LIST = "muse/sessions/list", SESSIONS_SUBSCRIBE = "muse/sessions/subscribe", SESSIONS_UNSUBSCRIBE = "muse/sessions/unsubscribe";
const SESSIONS_CHANGED = "muse/notifications/sessions/changed", SESSIONS_EVENTS = "muse/notifications/sessions/events";
/** The reasons for the end of a feed that the SDK knows: one key for each word of `SessionFeedEnd`, as the compiler checks. */
const FEED_ENDS: Record<SessionFeedEnd, true> = { unknown: true, unreachable: true, refused: true };
const SESSIONS_READ_PROPOSAL = "sessions.read@1";
/** The session control's requests, and the proposal that a TUI which serves them lists. */
const SESSIONS_SEND = "muse/sessions/send", SESSIONS_ANSWER = "muse/sessions/answer", SESSIONS_START = "muse/sessions/start", SESSIONS_STOP = "muse/sessions/stop";
const SESSIONS_CONTROL_PROPOSAL = "sessions.control@1";
/** The relay to the host's plugins, and the proposal that a TUI which serves it lists. */
const PLUGINS_CALL = "muse/plugins/call", PLUGINS_REVIEW = "muse/plugins/review";
const PLUGINS_READ_PROPOSAL = "plugins.read@1";
/** The plugin API's `dataUnavailable` error code. */
const DATA_UNAVAILABLE = -31805;
/** A completion's stop reasons. */
const STOPS: readonly unknown[] = ["end", "maxTokens"] satisfies ModelCompletion["stopReason"][];
const KINDS: readonly unknown[] = ["local", "ssh"] satisfies Machine["kind"][];
const STATES: readonly unknown[] = ["connected", "connecting", "disconnected"] satisfies Machine["state"][];

type Message = Record<string, unknown>;
const isObject = (value: unknown): value is Message => typeof value === "object" && value !== null && !Array.isArray(value);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isProject = (value: unknown): value is Project => isObject(value) && typeof value.uri === "string" && typeof value.name === "string";
const isCount = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isCompletion = (value: unknown): value is ModelCompletion =>
  isObject(value) && typeof value.text === "string" && STOPS.includes(value.stopReason) && (value.usage === undefined || (isObject(value.usage) && isCount(value.usage.inputTokens) && isCount(value.usage.outputTokens)));
const isMachine = (value: unknown): value is Machine =>
  isObject(value) && typeof value.id === "string" && typeof value.name === "string" && KINDS.includes(value.kind) && STATES.includes(value.state);
/** `value` when it is a list whose every item passes `is`; else null, and a push of that shape changes nothing. */
const listOf = <T>(value: unknown, is: (item: unknown) => item is T): T[] | null => (Array.isArray(value) && value.every(is) ? value : null);
// A data record holds each member its resource needs. Members and outcomes that a newer app adds come through.
const textOrNull = (value: unknown) => typeof value === "string" || value === null;
const texts = (value: Record<string, unknown>, keys: string[]) => keys.every((key) => typeof value[key] === "string");
const isDataProject = (value: unknown): value is DataProject => isObject(value) && texts(value, ["uri", "name"]) && textOrNull(value.lastActivityAt);
const isTurnShaped = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && texts(value, ["id", "thread", "project", "outcome"]) && textOrNull(value.startedAt) && textOrNull(value.endedAt);
const isDataTurn = (value: unknown): value is DataTurn => isTurnShaped(value);
const isDataToolCall = (value: unknown): value is DataToolCall => isTurnShaped(value) && texts(value, ["turn", "tool"]);
// A listed session has a real ID. A fact that the TUI can't read is null, and states and members that a newer app adds
// come through.
const SESSION_FACTS = ["name", "folder", "state", "model", "branch", "worktree", "lastActivityAt", "mode"];
const isSessionRecord = (value: unknown): value is SessionRecord =>
  isObject(value) && typeof value.id === "string" && value.id !== "" && typeof value.own === "boolean" && typeof value.attachable === "boolean" && SESSION_FACTS.every((key) => textOrNull(value[key]));
// An event has a type and a time or null. Types and members that a newer app adds come through.
const isSessionEvent = (value: unknown): value is SessionEvent => isObject(value) && typeof value.type === "string" && textOrNull(value.at);
/** A tool result that carries one action for the app. */
const acting = (action: Action): ToolResult => ({ content: [], _meta: { "muse/actions": [action] } });
/**
 * Whether a result carries anything in `_meta["muse/actions"]`, which the app reads as an action. An empty list is
 * none.
 */
const acts = (result: ToolResult): boolean => {
  // A plain-JS handler can return nothing, which carries no action.
  const list = isObject(result) && isObject(result._meta) ? result._meta["muse/actions"] : undefined;
  return list !== undefined && !(Array.isArray(list) && list.length === 0);
};
const CALLERS: readonly unknown[] = ["model", "view", "host"] satisfies Caller[];
/** The fields of a call context that the SDK reads, each only in its own shape. */
const callContext = (value: unknown): Pick<ToolCall, "caller" | "thread" | "actions"> => {
  if (!isObject(value)) return {};
  const { caller, thread, actions } = value;
  return {
    ...(CALLERS.includes(caller) ? { caller: caller as Caller } : {}),
    ...(isObject(thread) && typeof thread.id === "string" ? { thread: { id: thread.id } } : {}),
    ...(typeof actions === "boolean" ? { actions } : {}),
  };
};
/** The plugin API's `notPersonCaused` error code. */
const NOT_PERSON_CAUSED = -31802;

/** A list that the app pushes: its value now, and the listeners that hear each new value. */
function pushed<T>() {
  let value: readonly T[] = [];
  const listeners = new Set<(value: readonly T[]) => void>();
  return {
    get value() {
      return value;
    },
    set(next: readonly T[]) {
      value = next;
      for (const listener of [...listeners]) listener(next);
    },
    listen(listener: (value: readonly T[]) => void): Disposable {
      // Each call adds an entry of its own, so a function added two times leaves one entry per dispose.
      const entry = (next: readonly T[]) => listener(next);
      listeners.add(entry);
      return { dispose: () => void listeners.delete(entry) };
    },
  };
}

/** A whole number from `least`. */
const whole = (value: unknown, least: number): value is number => Number.isSafeInteger(value) && (value as number) >= least;
/** Whether `value` is a size of a terminal app view: whole `columns` and `rows` from 0, and a whole `geometry` from 1. */
const isSize = (value: Message): boolean => whole(value.columns, 0) && whole(value.rows, 0) && whole(value.geometry, 1);
/** The places in the TUI that a view opens in: any other is a muse/view of another shape. */
const PLACEMENTS: readonly unknown[] = ["tui.drawer", "tui.overlay", "tui.band", "sidePanel"] satisfies ViewOpen["placement"][];
/** Whether `value` is an open view's ID as the TUI makes it: 1 to 128 characters. */
const isInstance = (value: unknown): value is string => typeof value === "string" && value.length >= 1 && value.length <= 128;
/** Whether `value` is the `_meta["muse/view"]` of the TUI's opening call. */
const isViewOpen = (value: unknown): value is ViewOpen => isObject(value) && isInstance(value.instance) && PLACEMENTS.includes(value.placement) && isSize(value);
/** Whether `value` is the `_meta["muse/view"]` of a reply push: a row of the `reply` view that it names. */
const isReplyView = (value: unknown): value is ReplyView => isObject(value) && typeof value.view === "string" && isInstance(value.instance) && value.placement === "reply" && isSize(value);
/** Why the TUI closed a view: any other reason is a push of another shape. */
const CLOSE_REASONS: readonly unknown[] = ["person", "replaced", "stopped", "session-changed", "done"] satisfies ViewClosed["reason"][];
const isCloseReason = (value: unknown): value is ViewClosed["reason"] => CLOSE_REASONS.includes(value);

/** `state`'s JSON text, which throws `tooLarge` over the state limit. */
function stateText(state: unknown): string {
  const text = JSON.stringify(state) ?? "null";
  if (text.length > STATE_MAX) throw new ProtocolError(TOO_LARGE, `A view's state is at most ${STATE_MAX} characters of JSON; this one has ${text.length}.`, { limit: STATE_MAX });
  return text;
}

/** `ops` when each is an RFC 6902 `add`, `remove` or `replace` with a path, and a value for `add` and `replace`. */
function patchOps(ops: unknown): PatchOp[] {
  if (!Array.isArray(ops)) throw new InvalidParams("A patch is a list of RFC 6902 steps.");
  for (const op of ops) {
    if (!isObject(op) || !OPS.includes(op.op) || typeof op.path !== "string" || (op.op !== "remove" && !("value" in op))) throw new InvalidParams(`A patch takes only add, remove and replace steps with a path: ${JSON.stringify(op)}`);
  }
  return ops as PatchOp[];
}

/** `tree` when its `root` is one element. A `Fragment`'s list, or anything else, throws. */
function oneRoot(tree: Tree): Tree {
  if (!isObject(tree) || !isObject(tree.root) || typeof tree.root.type !== "string") throw new TypeError("A tree's root is one element: put a Fragment's elements in a Box.");
  return tree;
}

/** An element's handlers, by their props. */
type Handlers = Partial<Record<(typeof HANDLER)[keyof typeof HANDLER], (value?: string) => unknown>>;

/** The kinds whose event always carries a value, such as a Terminal's exit status; a press never does, and an expand or a collapse may. */
const VALUED: ReadonlySet<string> = new Set(["input", "submit", "select", "cursor", "escape", "exit", "key", "change"]);
/** The kinds that have a handler prop. The SDK drops an element event of another kind. */
type HandledKind = keyof typeof HANDLER;
/** An element event whose kind has a handler prop. */
type HandledEvent = ViewEvent & { kind: HandledKind };
const isKind = (kind: unknown): kind is HandledKind => typeof kind === "string" && Object.hasOwn(HANDLER, kind);

/** An element event's version, key, kind and value, its value fitting its kind; null for a push of another shape. */
function elementEvent({ version, key, kind, value }: Message): (Omit<ElementUsed, "instance"> & { kind: HandledKind }) | null {
  if (!whole(version, 1) || typeof key !== "string" || !isKind(kind) || (value !== undefined && typeof value !== "string")) return null;
  if (kind === "press" ? value !== undefined : VALUED.has(kind) && value === undefined) return null;
  // A `change` (form@1) carries the box's new state as the text `true` or `false`.
  if (kind === "change" && value !== "true" && value !== "false") return null;
  return { version, key, kind, ...(value === undefined ? {} : { value }) };
}

/**
 * `tree` as the TUI gets it, with no function in it, and the handlers of each element by its `key`. A `Button` with a
 * `command` runs that command, so an `onPress` on it throws. A `Button` with `copy` only copies, so a `command` or an
 * `onPress` on it throws.
 */
function strip(tree: Tree): { tree: Tree; handlers: Map<string, Handlers> } {
  const handlers = new Map<string, Handlers>();
  const copy = (element: Message): Message => {
    if (element.type === "Button" && typeof element.copy === "string" && (element.command !== undefined || typeof element.onPress === "function")) throw new TypeError(`A Button with copy copies its text, so it takes no command or onPress: ${String(element.key)}.`);
    if (element.type === "Button" && element.command !== undefined && typeof element.onPress === "function") throw new TypeError(`A Button with a command runs that command, so it takes no onPress: ${String(element.key)}.`);
    const json = Object.fromEntries(Object.entries(element).filter(([, value]) => typeof value !== "function"));
    const own: Handlers = {};
    for (const prop of Object.values(HANDLER)) {
      const handler = element[prop];
      // `onChange` gets the box's new state as a boolean, which the event carries as text.
      if (typeof handler === "function") own[prop] = prop === "onChange" ? (value?: string) => handler(value === "true") : (...value: [string?]) => handler(...value);
    }
    if (typeof element.key === "string" && Object.keys(own).length) handlers.set(element.key, own);
    return Array.isArray(element.children) ? { ...json, children: element.children.map((child) => (isObject(child) ? copy(child) : child)) } : json;
  };
  return { tree: { ...tree, root: copy(tree.root as Message) as unknown as Tree["root"] }, handlers };
}

/** The marks that have a value. A mark that the plugin left undefined isn't named, so marks with none send nothing. */
function named<T extends object>(marks: T): Partial<T> {
  return Object.fromEntries(Object.entries(marks).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/** Listeners of one kind: each `listen` adds an entry of its own, so a function added two times leaves one per dispose. */
function listeners<T>() {
  const entries = new Set<(value: T) => void>();
  return {
    tell: (value: T) => {
      for (const listener of [...entries]) listener(value);
    },
    listen: (listener: (value: T) => void): Disposable => {
      const entry = (value: T) => listener(value);
      entries.add(entry);
      return { dispose: () => void entries.delete(entry) };
    },
  };
}

/** The values that a push carries: each text, number or switch's state; anything else is dropped. */
function valuesOf(value: unknown): SettingValues {
  if (!isObject(value) || !isObject(value.values)) return {};
  return Object.fromEntries(Object.entries(value.values).filter((e): e is [string, SettingValue] => typeof e[1] === "string" || typeof e[1] === "boolean" || (typeof e[1] === "number" && Number.isFinite(e[1]))));
}

/** `entry` under `key` in `table` until its `Disposable` disposes it; a key already there throws. */
function add<T>(table: Map<string, T>, key: string, entry: T, kind: string): Disposable {
  if (table.has(key)) throw new Error(`The plugin already registered the ${kind} ${key}.`);
  table.set(key, entry);
  return { dispose: () => void (table.get(key) === entry && table.delete(key)) };
}

/** A tool's registration. A disposed one stays listed, so the list that the app checked never loses a tool. */
type ToolEntry = { tool: Tool; handler: Handler; live: boolean };

/**
 * `tool` under its name until the server exits: a name that a live registration holds throws. Its dispose leaves the
 * tool listed with no handler, and a later registration of the name takes its place.
 */
function addTool(tools: Map<string, ToolEntry>, tool: Tool, handler: Handler): Disposable {
  if (tools.get(tool.name)?.live) throw new Error(`The plugin already registered the tool ${tool.name}.`);
  const entry: ToolEntry = { tool, handler, live: true };
  tools.set(tool.name, entry);
  return { dispose: () => void (entry.live = false) };
}

/** Undoes the plugin's work: `deactivate` first, then each subscription in its order, each one even when another throws. */
async function stop(subscriptions: Disposable[], deactivate?: () => void | Promise<void>): Promise<void> {
  const errors: unknown[] = [];
  try {
    await deactivate?.();
  } catch (error) {
    errors.push(error);
  }
  for (const subscription of subscriptions.splice(0)) {
    try {
      subscription.dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "The plugin didn't stop cleanly.");
}

/** Whether `value` is a form field's value: text, a finite number, a yes or no, or a list of text. */
const isFormValue = (value: unknown): value is FormValue =>
  typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) || (Array.isArray(value) && value.every((v) => typeof v === "string"));

/** The fields of an `accept`, each checked where the app's answer comes in; null when one isn't a field's value. */
function formFields(content: unknown): Record<string, FormValue> | null {
  if (!isObject(content)) return null;
  const fields: Record<string, FormValue> = {};
  for (const [name, value] of Object.entries(content)) {
    if (!isFormValue(value)) return null;
    fields[name] = value;
  }
  return fields;
}

/** The app's answer to a form: MCP's `ElicitResult`, or the `ProtocolError` of its error. */
function formAnswer(reply: Message): FormAnswer {
  if (isObject(reply.error)) {
    const { code, message, data } = reply.error;
    throw new ProtocolError(typeof code === "number" ? code : -32603, typeof message === "string" ? message : "The form failed.", data as Json | undefined);
  }
  const result = isObject(reply.result) ? reply.result : {};
  if (result.action === "accept") {
    // MCP lets an accept leave out its content, as for a form with no fields.
    const content = result.content === undefined ? {} : formFields(result.content);
    if (!content) throw new ProtocolError(-32603, "The app answered the form with a value of no field type.");
    return { action: "accept", content };
  }
  if (result.action === "decline" || result.action === "cancel") return { action: result.action };
  throw new ProtocolError(-32603, "The app answered the form with no action.");
}

/** A tool's handler as the server calls it: a command's reads the call's `_meta` too. */
type Handler = (args: Record<string, unknown>, call: ToolCall, meta: Message) => ToolResult | Promise<ToolResult>;

/** A command's tool: app-only, with no arguments, answering with the handler's result. */
function commandTool(id: string, handler: CommandHandler): { tool: Tool; handler: Handler } {
  return {
    tool: { name: id, inputSchema: { type: "object" }, _meta: { ui: { visibility: ["app"] } } },
    handler: async (_args, call, meta) => {
      const command = meta["muse/command"];
      if (!isObject(command) || typeof command.trigger !== "string") throw new InvalidParams(`${id} runs only as a command.`);
      return { content: [], ...(await handler(command as unknown as CommandRun, call)) };
    },
  };
}

/** A `/` command's tool: app-only, with the one argument `text`, answering with the handler's result. */
function slashTool(id: string, handler: SlashCommandHandler): { tool: Tool; handler: Handler } {
  return {
    tool: { name: id, inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, _meta: { ui: { visibility: ["app"] } } },
    handler: async (args, call) => {
      if (typeof args.text !== "string") throw new InvalidParams(`${id} runs only as a / command.`);
      return { content: [], ...(await handler({ text: args.text }, call)) };
    },
  };
}

/** One event's answer of a hook tool, from the call's arguments. */
type HookRun = (args: Record<string, unknown>, call: ToolCall) => Promise<ToolResult>;

/**
 * A hook tool: app-only, with no declared arguments, answering each event in `events`, since a manifest may name one
 * tool for several. A call without `_meta["muse/hook"]` for one of them answers -32602.
 */
function hookTool(name: string, events: ReadonlyMap<string, HookRun>): { tool: Tool; handler: Handler } {
  return {
    tool: { name, inputSchema: { type: "object" }, _meta: { ui: { visibility: ["app"] } } },
    handler: async (args, call, meta) => {
      const hook = meta["muse/hook"];
      const run = isObject(hook) && typeof hook.id === "string" && typeof hook.event === "string" ? events.get(hook.event) : undefined;
      if (!run) throw new InvalidParams(`${name} runs only as a ${[...events.keys()].join(" or ")} hook.`);
      return run(args, call);
    },
  };
}

/** Whether `args` hold what `event`'s input needs: the session, the turn but at session-start, and the words of the event, the prompt, or the tool and its input. */
function hookInput(event: HookEvent, args: Record<string, unknown>): boolean {
  if (typeof args.session !== "string" || (event !== "session-start" && typeof args.turn !== "string")) return false;
  const word = (value: unknown, words: readonly string[]) => typeof value === "string" && words.includes(value);
  if (event === "session-start") return args.source === undefined || word(args.source, ["startup", "resume", "clear", "compact", "fork"]);
  if (event === "prompt-submit") return typeof args.prompt === "string";
  if (event === "tool-pre" || event === "tool-post") return typeof args.tool === "string" && isObject(args.input);
  if (event === "pre-compact" || event === "post-compact") {
    if (!word(args.source, ["automatic", "manual"]) || (args.trigger !== undefined && !word(args.trigger, ["soft", "hard"]))) return false;
    return event === "post-compact" || args.instructions === undefined || typeof args.instructions === "string";
  }
  return true;
}

/** `handler`'s answer to `event` at the tool `name`: an input that `event` can't have answers -32602, and the handler doesn't run. */
function hookRun<E extends HookEvent>(name: string, event: E, handler: HookHandler<E>): HookRun {
  return async (args, call) => {
    if (!hookInput(event, args)) throw new InvalidParams(`${name} got a ${event} input it can't read.`);
    // hookInput checked the fields that the event's input type names.
    const answer = await handler(args as unknown as NonNullable<HookInputs[E]>, call);
    return { content: [], structuredContent: { ...answer } };
  };
}

async function serve(definition: PluginDefinition, transport: Transport): Promise<void> {
  const tools = new Map<string, ToolEntry>();
  // Each hook tool's events, with the tool's handler, so a second event's registration joins a live tool of its own.
  const hookTools = new Map<string, { events: Map<string, HookRun>; handler: Handler; tool: Disposable }>();
  const resources = new Map<string, { resource: Resource; read: ResourceReader }>();
  // The settings of the app's `muse/plugin` offer, null until it offers the extension; and what the app pushes, by method.
  let offered: Message | null = null;
  // Whether the offer serves `name`. Every list counts, so a list that a later API version adds works here too.
  const offerServes = (name: string) => isObject(offered?.supported) && Object.values(offered.supported).some((names) => Array.isArray(names) && names.includes(name));
  const heard = new Map<string, Set<(params: Message) => void>>();
  // Each progress item that the person may cancel, by its ID.
  const cancels = new Map<string, () => void>();
  // Whether the app listens: it offered the extension, and then said it is initialized. `host.ready` resolves then.
  let listening = false;
  // Whether the app's `initialize` declared forms; each running call's abort, by its request ID; and each form or model
  // call that waits for the app's answer, by the SDK's own request ID.
  let showsForms = false;
  const running = new Map<unknown, AbortController>();
  // The runs that the app cancelled, which get no answer (MCP); a close aborts a run too, but its answer still goes.
  const cancelled = new WeakSet<AbortController>();
  const asking = new Map<number, (reply: Message) => void>();
  let formIds = 0;
  // Each secrets request that waits for the app's answer, by the SDK's request ID: a close rejects it with this.
  const requesting = new Map<number, (error: ProtocolError) => void>();
  let ended = false;
  let listened = () => {};
  const ready = new Promise<void>((resolve) => (listened = resolve));
  // The app's facts, from the offer; the lists come only in its pushes.
  const env: { locale: string | null } = { locale: null };
  const projects = pushed<Project>();
  const machines = pushed<Machine>();
  const send = (message: Message) => transport.send(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const notify = (method: string, params: Message) => void (listening && send({ method, params }));
  /** The SDK's own request to the app, once the app listens: the result, or a rejection with the app's error. */
  const request = (method: string, params: Message): Promise<Message> => {
    if (!listening || ended) return Promise.reject(new ProtocolError(-32601, `The app doesn't take ${method} now.`));
    const id = ++formIds;
    return new Promise((resolve, reject) => {
      const settle = () => (asking.delete(id), requesting.delete(id));
      requesting.set(id, (error) => (settle(), reject(error)));
      asking.set(id, (reply) => {
        settle();
        if (!isObject(reply.error)) return resolve(isObject(reply.result) ? reply.result : {});
        const { code, message, data } = reply.error;
        reject(new ProtocolError(typeof code === "number" ? code : -32603, typeof message === "string" ? message : `${method} failed.`, data as Json | undefined));
      });
      try {
        send({ id, method, params });
      } catch (error) {
        settle();
        reject(error);
      }
    });
  };
  let values: SettingValues = {};
  const settingsHeard = new Set<(values: SettingValues) => void>();
  const setValues = (next: SettingValues) => {
    values = next;
    for (const listener of [...settingsHeard]) listener(next);
  };
  heard.set(SETTINGS_CHANGED, new Set([(params) => setValues(valuesOf(params))]));
  const endedHeard = new Set<(instance: string) => void>();
  // Each view registration's ID, and each open view of the TUI by its instance: its registration, size and version.
  const viewIds = new Map<string, unknown>();
  // The views that Muse Code opened in this run, by ID: a view registered again still sends its changes to those pages.
  const desktopViews = new Set<string>();
  // An open view keeps the handlers of its last trees, by their versions. `draw` is its registration's `tui` on the
  // registration's state now, and `view` the definition, for its onClose, afterClose and onError.
  type Drawn = Pick<ViewDefinition, "onClose" | "afterClose" | "onError">;
  // A `reply` view's row is an open view too, with its registration and the call that its pushes brought.
  type OpenView = Pick<ViewOpen, "instance" | "columns" | "rows" | "geometry"> & { viewId: string; view: Drawn; draw: (context: RenderContext) => Tree | null; version: number; handlers: Map<number, Map<string, Handlers>>; row?: { registration: ReplyRegistration; call: ReplyCall } };
  // One `registerReply`: a new object each time, so a stale dispose, or two views with one definition, can't reach
  // another registration's rows.
  type ReplyRegistration = { reply: ReplyDefinition };
  const open = new Map<string, OpenView>();
  // Each `reply` view's registration, by its ID.
  const replies = new Map<string, ReplyRegistration>();
  const closedHeard = listeners<ViewClosed>();
  const startedHeard = listeners<ThreadStarted>();
  const missingHeard = listeners<ThreadNotFound>();
  const resizedHeard = listeners<ViewResized>();
  const refusedHeard = listeners<TreeRefused>();
  /** Runs the afterClose of a view that is no longer open: its error goes to stderr, and the plugin goes on. */
  const closedAfter = (at: OpenView) => {
    try {
      at.view.afterClose?.(at.instance);
    } catch (error) {
      console.error(`${at.viewId}: afterClose failed for ${at.instance}: ${messageOf(error)}`);
    }
  };
  /** The open view's tree at `version`, keeping its handlers; null when `tui` makes none, which keeps no version. */
  const rendered = (at: OpenView, version: number) => {
    const made = at.draw({ instance: at.instance, columns: at.columns, rows: at.rows, geometry: at.geometry, surface: "tui" });
    if (made === null) return null;
    const { tree, handlers } = strip(oneRoot(made));
    at.handlers.set(version, handlers);
    at.handlers.delete(version - KEPT);
    return tree;
  };
  /** Sends the open view's next tree with the next version, and the mark `final` for a row's last; nothing for no tree. */
  const sendNext = (at: OpenView, final = false) => {
    const tree = rendered(at, at.version + 1);
    if (tree) notify(TREE, { instance: at.instance, version: ++at.version, tree, ...(final ? { final: true } : {}) });
  };
  /**
   * Runs the handler of an element event in `handlers`, the tree of the event's version: it resolves with the handler's
   * result, or undefined when it has none or fails. `where` names the open view in a failure's stderr line.
   */
  const use = async (handlers: Map<string, Handlers>, event: HandledEvent, viewId: string, where: string, view: Drawn): Promise<unknown> => {
    const handler = handlers.get(event.key)?.[HANDLER[event.kind]];
    if (!handler) return undefined;
    try {
      // A press has no value, so `onPress` gets no argument.
      return await (event.value === undefined ? handler() : handler(event.value));
    } catch (error) {
      console.error(`${viewId}: the ${event.kind} handler of ${event.key} in ${where} failed: ${messageOf(error)}`);
      view.onError?.(error, event);
      return undefined;
    }
  };
  /** One model call: the app's completion, or its error. It needs the app to serve `model@1`. */
  const complete = async (call: ModelComplete): Promise<ModelCompletion> => {
    if (!host.supports(MODEL_PROPOSAL)) throw new ProtocolError(-32601, "The app doesn't serve model calls.");
    const result = await request(MODEL, { messages: call.messages, ...(call.system === undefined ? {} : { system: call.system }), maxTokens: call.maxTokens });
    if (!isCompletion(result)) throw new ProtocolError(-32603, "The app's answer to muse/model/complete isn't a completion.");
    return result;
  };
  /** One service call: the service's answer, or why it gave none. It needs the app to listen and serve `services@1`. */
  const callService = async (service: string, method: string, args?: Json, options: Pick<ServiceCall, "machine" | "cwd" | "timeoutMs"> = {}): Promise<Json> => {
    if (!listening || !host.supports(SERVICES_PROPOSAL)) throw new ServiceCallError("UNAVAILABLE_IN_THIS_BUILD", service, "The app doesn't call services for plugins.");
    const { machine, cwd, timeoutMs } = options;
    let answer: Message;
    try {
      answer = await request(SERVICES, { service, method, args: args ?? {}, ...(machine === undefined ? {} : { machine }), ...(cwd === undefined ? {} : { cwd }), ...(timeoutMs === undefined ? {} : { timeoutMs }) });
    } catch (error) {
      const data = error instanceof ProtocolError && error.code === SERVICE_CALL_FAILED && isObject(error.data) ? error.data : null;
      if (!data || !SERVICE_REASONS.includes(data.reason)) throw error;
      throw new ServiceCallError(data.reason as ServiceCallReason, typeof data.service === "string" ? data.service : service, (error as ProtocolError).message, data.body as Json | undefined);
    }
    if (!("result" in answer)) throw new ProtocolError(-32603, "The app's answer to muse/services/call has no result.");
    return answer.result as Json;
  };
  // The data layer's calls wait for the app to listen. An `initialize` without the extension means
  // that it never will, so it rejects them with `dataUnavailable`, and a close rejects them too.
  let stopData: (error: ProtocolError) => void = () => {};
  const dataStopped = new Promise<never>((_, reject) => (stopData = reject));
  // `dataReady` reads this rejection in its race. The catch only keeps a close with no call waiting from being reported
  // as an unhandled rejection.
  dataStopped.catch(() => {});
  /** Settles once the app listens and serves `data@1`; else rejects with `dataUnavailable`, or with -32603 at a close. */
  const dataReady = async () => {
    await Promise.race([ready, dataStopped]);
    if (!host.supports(DATA_PROPOSAL)) throw new ProtocolError(DATA_UNAVAILABLE, "The app can't read data for plugins: it doesn't serve data@1.");
  };
  // Each subscription's listener, by the app's ID for it.
  const changes = new Map<string, (params: Message) => void>();
  // An unsubscribe that the app refuses changes nothing for the plugin, which no longer listens: stderr says so.
  const unsubscribe = (resource: DataResource, subscription: string) =>
    void request(DATA_UNSUBSCRIBE, { subscription }).catch((error) => console.error(`host.data.${resource}.dispose failed: ${messageOf(error)}`));
  const dataSource = <R, F>(resource: DataResource, is: (item: unknown) => item is R): DataSource<R, F> => ({
    list: async (filter, page = {}) => {
      await dataReady();
      const result = await request(DATA_READ, { resource, version: 1, ...(filter === undefined ? {} : { filter }), ...(page.cursor === undefined ? {} : { cursor: page.cursor }), ...(page.limit === undefined ? {} : { limit: page.limit }) });
      const records = listOf(result.records, is);
      if (!records || (typeof result.nextCursor !== "string" && result.nextCursor !== null)) throw new ProtocolError(-32603, `The app's answer to ${DATA_READ} isn't a page of records.`);
      return { records, nextCursor: result.nextCursor };
    },
    subscribe: (filter, listener) => {
      // The app's ID for the subscription, once it answers, and whether the plugin disposed of it.
      let id: string | undefined;
      let disposed = false;
      void (async () => {
        try {
          await dataReady();
          if (disposed) return;
          const result = await request(DATA_SUBSCRIBE, { resource, version: 1, filter });
          // This runs in the turn of the app's answer, before a push that came right after it, so the listener hears it.
          if (typeof result.subscription !== "string") throw new ProtocolError(-32603, `The app's answer to ${DATA_SUBSCRIBE} has no subscription.`);
          if (disposed) return unsubscribe(resource, result.subscription);
          id = result.subscription;
          // A push whose records aren't this resource's tells the listener nothing.
          changes.set(id, ({ records, reset }) => {
            if (reset === true) return listener({ records: [], reset: true });
            const checked = listOf(records, is);
            if (checked) listener({ records: checked });
          });
        } catch (error) {
          if (!disposed) console.error(`host.data.${resource}.subscribe failed: ${messageOf(error)}${error instanceof ProtocolError ? ` (${error.code})` : ""}`);
        }
      })();
      return {
        dispose: () => {
          if (disposed) return;
          disposed = true;
          if (id === undefined) return;
          changes.delete(id);
          if (!ended) unsubscribe(resource, id);
        },
      };
    },
  });
  // The session list of `sessions.read@1`. Its calls wait for the app to listen, as the data layer's do.
  // Without the extension the app serves no proposal, and a close keeps its own error.
  const unservedSessions = (proposal = SESSIONS_READ_PROPOSAL) => new ProtocolError(-32601, `The app doesn't serve ${proposal}.`);
  const sessionsReady = async (proposal = SESSIONS_READ_PROPOSAL) => {
    await Promise.race([ready, dataStopped]).catch((error: unknown) => {
      throw error instanceof ProtocolError && error.code === DATA_UNAVAILABLE ? unservedSessions(proposal) : error;
    });
    if (!host.supports(proposal)) throw unservedSessions(proposal);
  };
  // The session control of `sessions.control@1`: a call waits as a list does, and a refusal of the app
  // rejects with its code, message and data.
  const control = async (method: string, params: Message): Promise<Message> => {
    await sessionsReady(SESSIONS_CONTROL_PROPOSAL);
    return request(method, params);
  };
  // The relay to the host's plugins of `plugins.read@1` waits and rejects as the session control does.
  const relay = async (method: string, params: Message): Promise<Message> => {
    await sessionsReady(PLUGINS_READ_PROPOSAL);
    return request(method, params);
  };
  const startSession = async (prompt: string, options: Omit<SessionsStart, "prompt" | "_meta"> = {}): Promise<string> => {
    const { session } = await control(SESSIONS_START, { ...named(options), prompt });
    // `SessionsStarted.session` has the minimum length 1, so an empty ID is no session either.
    if (typeof session !== "string" || session === "") throw new ProtocolError(-32603, `The app's answer to ${SESSIONS_START} has no session.`);
    return session;
  };
  // Each subscription's handler of its pushes, by the app's ID for it: the lists' and the followed sessions'.
  type Feeds = Map<string, (params: Message) => void>;
  const sessionLists: Feeds = new Map();
  const sessionEvents: Feeds = new Map();
  // The pushes for a subscription that the SDK doesn't know yet, while a subscribe waits for its answer: that answer
  // gives its own to its listener first, in order. The store takes an answer's own pushes with no walk
  // over the others. All of them go when no answer waits. While answers overlap with no gap, the stray pushes of that
  // time stay, with no other limit: the app answers each subscribe, with a result or an error.
  let subscribing = 0;
  const early = new EarlyPushes<Feeds, Message>();
  /** Gives a push to the handler of its subscription in `feeds`, or keeps it while a subscribe waits for its answer. */
  const route = (feeds: Feeds, subscription: string, params: Message) => {
    const feed = feeds.get(subscription);
    if (feed) return feed(params);
    if (subscribing) early.keep(feeds, subscription, params);
  };
  /** Takes the kept pushes of `subscription` in `feeds` out of the waiting ones, in order. */
  const keptFor = (feeds: Feeds, subscription: string) => early.take(feeds, subscription);
  const answered = () => {
    if (--subscribing === 0) early.clear();
  };
  const listSessions = async (): Promise<SessionRecord[]> => {
    await sessionsReady();
    const records = listOf((await request(SESSIONS_LIST, {})).sessions, isSessionRecord);
    if (!records) throw new ProtocolError(-32603, `The app's answer to ${SESSIONS_LIST} isn't a list of sessions.`);
    return records;
  };
  /**
   * `muse/sessions/subscribe` with `params`, once the app listens and serves `sessions.read@1`: `take` gets each push of
   * the subscription, which `feeds` routes, until the dispose. For the push that ends the subscription, `take` calls its
   * `end` before it tells the listener, so a dispose then or later sends nothing. `call` names the SDK's call in the
   * stderr lines.
   */
  const sessionFeed = (call: string, params: Message, feeds: Feeds, take: (push: Message, end: () => void) => void): Disposable => {
    // The app's ID for the subscription, once it answers and until the push that ends it, and whether the plugin disposed of it.
    let id: string | undefined;
    let disposed = false;
    const unsubscribe = (subscription: string) =>
      void request(SESSIONS_UNSUBSCRIBE, { subscription }).catch((error) => console.error(`host.sessions.${call}'s dispose failed: ${messageOf(error)}`));
    void (async () => {
      try {
        await sessionsReady();
        if (disposed) return;
        subscribing++;
        let result: Message;
        try {
          result = await request(SESSIONS_SUBSCRIBE, params);
        } catch (error) {
          answered();
          throw error;
        }
        // This runs in the turn of the app's answer, before a push that came right after it, so the listener hears the
        // pushes that came before the answer first.
        const subscription = result.subscription;
        const kept = typeof subscription === "string" ? keptFor(feeds, subscription) : [];
        answered();
        if (typeof subscription !== "string") throw new ProtocolError(-32603, `The app's answer to ${SESSIONS_SUBSCRIBE} has no subscription.`);
        if (disposed) return unsubscribe(subscription);
        id = subscription;
        const feed = (push: Message) =>
          take(push, () => {
            feeds.delete(subscription);
            id = undefined;
          });
        feeds.set(subscription, feed);
        // A kept push that ends the feed, or a dispose in its listener, ends the replay too.
        for (const push of kept) if (feeds.get(subscription) === feed) feed(push);
      } catch (error) {
        if (!disposed) console.error(`host.sessions.${call} failed: ${messageOf(error)}${error instanceof ProtocolError ? ` (${error.code})` : ""}`);
      }
    })();
    return {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        if (id === undefined) return;
        feeds.delete(id);
        if (!ended) unsubscribe(id);
      },
    };
  };
  // A push whose list isn't a list of sessions, or whose events aren't events, tells the listener nothing.
  const subscribeSessions = (listener: (change: SessionListChange) => void): Disposable =>
    sessionFeed("subscribe", {}, sessionLists, ({ sessions, error }) => {
      const records = listOf(sessions, isSessionRecord);
      if (sessions === null) listener({ sessions: null, error: typeof error === "string" ? error : "" });
      else if (records) listener({ sessions: records });
    });
  const followSession = (session: string, listener: (push: SessionEventsPush) => void): Disposable =>
    sessionFeed("follow", { session }, sessionEvents, ({ events, reset, ended: last, reason }, end) => {
      if (last === true) {
        end();
        return listener({ events: [], ended: true, ...(typeof reason === "string" && Object.hasOwn(FEED_ENDS, reason) ? { reason: reason as SessionFeedEnd } : {}) });
      }
      const checked = listOf(events, isSessionEvent);
      if (checked) listener(reset === true ? { events: checked, reset: true } : { events: checked });
    });
  const host: PluginHost = {
    subscriptions: [],
    ready,
    // A tool's handler gets its arguments and the call, never the call's `_meta`.
    tools: { register: (tool, handler) => addTool(tools, tool, (args, call) => handler(args, call)) },
    resources: { register: (resource, read) => add(resources, resource.uri, { resource, read }, "resource") },
    commands: {
      register: (id, handler) => {
        const command = commandTool(id, handler);
        return addTool(tools, command.tool, command.handler);
      },
    },
    slashCommands: {
      register: (id, handler) => {
        const slash = slashTool(id, handler);
        return addTool(tools, slash.tool, slash.handler);
      },
    },
    hooks: {
      register: (name, event, handler) => {
        let held = hookTools.get(name);
        const entry = tools.get(name);
        if (!held || !entry?.live || entry.handler !== held.handler) {
          const events = new Map<string, HookRun>();
          const hook = hookTool(name, events);
          held = { events, handler: hook.handler, tool: addTool(tools, hook.tool, hook.handler) };
          hookTools.set(name, held);
        } else if (held.events.has(event)) throw new Error(`The plugin already registered the ${event} hook of ${name}.`);
        const { events, tool } = held, run = hookRun(name, event, handler);
        events.set(event, run);
        return {
          dispose: () => {
            if (events.get(event) !== run) return;
            events.delete(event);
            if (events.size === 0) tool.dispose();
          },
        };
      },
    },
    toasts: { show: (toast) => notify("muse/toast", { ...toast }) },
    progress: {
      begin: (id, { onCancel, ...note } = {}) => {
        if (!listening) return;
        if (onCancel) cancels.set(id, onCancel);
        else cancels.delete(id);
        notify("muse/progress", { id, kind: "begin", ...note, ...(onCancel ? { cancellable: true } : {}) });
      },
      report: (id, note) => notify("muse/progress", { id, kind: "report", ...note }),
      end: (id) => {
        cancels.delete(id);
        notify("muse/progress", { id, kind: "end" });
      },
    },
    badge: { set: (count) => notify("muse/badge", { count }) },
    when: { set: (keys) => notify("muse/when", { keys: { ...keys } }) },
    status: {
      set: (id, status) => notify("muse/status", { ...status, id }),
      clear: (id) => notify("muse/status", { id, text: "", severity: "info" }),
    },
    env,
    workspace: {
      get projects() {
        return projects.value;
      },
      onProjectsChanged: (listener) => projects.listen(listener),
    },
    sessions: {
      onThreadStarted: startedHeard.listen,
      onThreadNotFound: missingHeard.listen,
      mark: (thread, marks) => {
        const set = named(marks);
        if (Object.keys(set).length) notify("muse/threads/mark", { ...set, thread });
      },
      list: listSessions,
      subscribe: subscribeSessions,
      follow: followSession,
      send: async (session, text, options = {}) => void (await control(SESSIONS_SEND, { session, text, ...named(options) })),
      answer: async (session, dialog, answers) => void (await control(SESSIONS_ANSWER, { session, dialog, answers })),
      start: startSession,
      stop: async (session) => void (await control(SESSIONS_STOP, { session })),
    },
    machines: {
      get list() {
        return machines.value;
      },
      onChanged: (listener) => machines.listen(listener),
    },
    views: {
      onInstanceEnded: (listener) => {
        // Each call adds an entry of its own, so a function added two times leaves one entry per dispose.
        const entry = (instance: string) => listener(instance);
        endedHeard.add(entry);
        return { dispose: () => void endedHeard.delete(entry) };
      },
      register: <S = Json>(viewId: string, view: ViewDefinition<S>): ViewRegistration<S> => {
        if ("page" in view || "render" in view) throw new TypeError(`The view ${viewId} takes tui, not page or render.`);
        // The types need `tui`. The code reads it as a property that can be absent: a plugin without types can pass
        // none, and a view of the internal hook can have a page and no tree.
        const given = view as Omit<ViewDefinition<S>, "tui"> & Partial<Pick<ViewDefinition<S>, "tui">> & PageHook;
        const { desktop } = given;
        if (!given.tui && !desktop) throw new TypeError(`The view ${viewId} needs tui.`);
        const html = desktop && typeof desktop.html === "string" ? desktop.html : undefined;
        if (desktop && html === undefined) throw new TypeError(`The view ${viewId}'s desktop must be an object whose html is one HTML file.`);
        let state = (view.state ?? null) as S;
        let stateJson = stateText(state);
        // The state as the SDK last took it, which the pages hold too. `state` may be an object that the plugin got from
        // `get()` or passed to `set` and changed in place, so a diff, a patch, a tree and each answer and push start
        // from this copy instead.
        const taken = () => JSON.parse(stateJson) as Json;
        const uri = `ui://view/${viewId}`;
        // Every name first, so a register that fails takes none of them: the view's ID, its page and its tool.
        for (const [taken, kind, name] of [[viewIds.has(viewId), "view", viewId], [resources.has(uri), "resource", uri], [!!tools.get(view.tool)?.live, "tool", view.tool]] as const) {
          if (taken) throw new Error(`The plugin already registered the ${kind} ${name}.`);
        }
        const id = add(viewIds, viewId, view, "view");
        const page = add(resources, uri, { resource: { uri, name: viewId, mimeType: "text/html;profile=mcp-app" }, read: () => ({ text: html ?? "" }) }, "resource");
        const draw = (context: RenderContext) => given.tui?.(taken() as S, context) ?? null;
        const mine = (instance?: string) => [...open.values()].filter((at) => at.draw === draw && (instance === undefined || at.instance === instance));
        const updateOne = (at: OpenView) => sendNext(at);
        const update = (instance?: string) => {
          if (!listening) return;
          for (const at of mine(instance)) updateOne(at);
        };
        // A renderer that throws outside the author's call goes to stderr; the next change tries again.
        const failed = (error: unknown) => console.error(`${viewId}: tui failed for state version ${version}: ${messageOf(error)}`);

        // Muse Code's copy: the state's version, which each change that the SDK flushes raises by 1;
        // the steps since the last flush; whether Muse Code opened the view in this run and got a change yet; and the
        // trees of the last versions, with their handlers. A change waits for the end of its task and for 50 ms since
        // the last flush, so a burst of changes goes as one.
        let version = 1;
        let steps: PatchOp[] = [];
        let dirty = false;
        let desktopOpened = desktopViews.has(viewId);
        let sentChange = false;
        let lastFlush = -Infinity;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let disposed = false;
        type DesktopTree = { tree: Tree | null; json: string; handlers: Map<string, Handlers> };
        const desktopTrees = new Map<number, DesktopTree>();
        let sentTree = "null";
        // The last tree that passed the TUI's tree rules, which Muse Code's pages hold.
        let goodTree: DesktopTree = { tree: null, json: "null", handlers: new Map() };
        const desktopTree = () => {
          const kept = desktopTrees.get(version);
          if (kept) return kept;
          try {
            const made = draw({ surface: "desktop" });
            const { tree, handlers } = made === null ? { tree: null, handlers: new Map<string, Handlers>() } : strip(oneRoot(made));
            const json = JSON.stringify(tree);
            // The check drops a bar span where the app does not serve the bar, as the app does.
            const problem = tree && treeProblem(tree, json, offered ? offerServes : undefined);
            // As in the TUI, the pages keep the last good tree, and a press on it runs its handlers. A tree over
            // Muse Code's limit would cost them the whole push, state included.
            if (problem) console.error(`${viewId}: the tree for state version ${version} ${problem}, so Muse Code's pages keep the tree before it.`);
            else goodTree = { tree, json, handlers };
          } catch (error) {
            // A tui that throws leaves the pages the last good tree too, filed under this version, so a read at it
            // answers as this draw did and a press on that tree runs its handlers.
            failed(error);
          }
          const drawn = goodTree;
          desktopTrees.set(version, drawn);
          desktopTrees.delete(version - KEPT);
          return drawn;
        };
        const toDesktop = () => host.surface === "desktop" && desktopOpened && listening;
        const flush = () => {
          clearTimeout(timer);
          timer = undefined;
          if (!dirty || disposed) return;
          dirty = false;
          lastFlush = Date.now();
          const sent = steps;
          steps = [];
          version++;
          // Each open view on its own, so one view's failure leaves the others their trees.
          if (listening) {
            for (const at of mine()) {
              try {
                updateOne(at);
              } catch (error) {
                failed(error);
              }
            }
          }
          if (!toDesktop()) return;
          const { tree, json } = desktopTree();
          const patch = JSON.stringify(sent);
          // The first change in a run goes whole, and so does a patch that isn't shorter than the state.
          const whole = !sentChange || patch.length >= stateJson.length || patch.length > PATCH_MAX;
          sentChange = true;
          // A tree that went away goes as null, so the pages drop it with its buttons.
          const treeChanged = json !== sentTree;
          sentTree = json;
          notify(STATE_CHANGED, { view: viewId, version, ...(whole ? { state: taken() } : { patch: sent }), ...(treeChanged ? { tree } : {}) });
        };
        const changed = (next: S, nextJson: string, made: PatchOp[]) => {
          state = next;
          stateJson = nextJson;
          // No step, as for a set that only moved keys, is no change: a patch on the wire has at least one step.
          if (!made.length) return;
          // One step at a time: a spread of a long list as arguments is more than the call stack takes.
          for (const step of made) steps.push(step);
          dirty = true;
          timer ??= setTimeout(flush, Math.max(0, lastFlush + STATE_EVERY - Date.now()));
        };

        const tool = addTool(tools, { name: view.tool, inputSchema: { type: "object" }, _meta: { ui: { resourceUri: uri, visibility: ["app"] } } }, async (_args, _call, meta) => {
          if (meta[VIEW] !== undefined) {
            if (!isViewOpen(meta[VIEW])) throw new InvalidParams(`${view.tool} got a muse/view that isn't a view's place.`);
            const { instance, columns, rows, geometry } = meta[VIEW];
            const at: OpenView = { viewId, view, draw, instance, columns, rows, geometry, version: 1, handlers: new Map() };
            const tree = rendered(at, 1);
            open.set(instance, at);
            return tree ? { content: [], _meta: { [TREE]: { version: 1, tree } } } : { content: [] };
          }
          if (meta[ELEMENT] !== undefined) {
            const used = meta[ELEMENT];
            const event = isObject(used) ? elementEvent(used) : null;
            if (!event) throw new InvalidParams(`${view.tool} got a muse/element that isn't an element event.`);
            const kept = desktopTrees.get(event.version);
            if (!kept) {
              console.error(`${viewId}: the ${event.kind} on ${event.key} in Muse Code came for state version ${event.version}, which the SDK no longer holds, so no handler runs.`);
              return { content: [] };
            }
            const result = await use(kept.handlers, event, viewId, "Muse Code", view);
            return isObject(result) && Array.isArray(result.content) ? (result as ToolResult) : { content: [] };
          }
          // Muse Code's opening call, or a page's read after a missed change: a change still waiting goes
          // first, so each open page holds the version that this answer names.
          flush();
          desktopOpened = true;
          desktopViews.add(viewId);
          // A tui that throws leaves the page the last good tree, or the state alone, which it can still draw.
          const drawn = desktopTree();
          // The page holds this tree now, so the next push names the tree only when it changes from this one.
          sentTree = drawn.json;
          return { content: [], _meta: { [STATE_META]: { version, state: taken(), ...(drawn.tree ? { tree: drawn.tree } : {}) } } };
        });
        // A view registered again while Muse Code's pages show it: its first push goes at once, whole and naming its
        // tree, null included, so the pages hold its state and a press on its tree runs its handlers.
        if (desktopOpened) {
          sentTree = "";
          dirty = true;
          timer = setTimeout(flush, 0);
        }
        return {
          state: {
            get: () => state,
            set: (value) => {
              const json = stateText(value);
              if (json === stateJson) return;
              // The diff of the value's JSON copy holds no member that JSON drops, as an undefined one, and no
              // object of the plugin's, which a change in place before the flush would reach.
              changed(value, json, diff(taken(), JSON.parse(json) as Json));
            },
            patch: (ops) => {
              const made = patchOps(ops);
              let next: Json;
              try {
                next = applyPatch(taken(), made);
              } catch (error) {
                throw new InvalidParams(messageOf(error));
              }
              // The steps' copy, so a change in place to a step's value before the flush doesn't reach the pages.
              changed(next as S, stateText(next), JSON.parse(JSON.stringify(made)) as PatchOp[]);
            },
          },
          update,
          close: (instance) => {
            for (const at of mine(instance)) {
              open.delete(at.instance);
              notify(VIEW_CLOSE, { instance: at.instance });
              closedAfter(at);
            }
          },
          dispose: () => {
            disposed = true;
            clearTimeout(timer);
            id.dispose();
            page.dispose();
            tool.dispose();
            for (const at of mine()) open.delete(at.instance);
          },
        };
      },
      registerReply: (viewId, reply) => {
        const registration: ReplyRegistration = { reply };
        const id = add(viewIds, viewId, registration, "view");
        replies.set(viewId, registration);
        return {
          dispose: () => {
            id.dispose();
            if (replies.get(viewId) === registration) replies.delete(viewId);
            for (const at of [...open.values()]) if (at.row?.registration === registration) open.delete(at.instance);
          },
        };
      },
      onClosed: closedHeard.listen,
      onResized: resizedHeard.listen,
      onRefused: refusedHeard.listen,
    },
    actions: {
      openInBrowser: (url) => acting({ type: "env.openInBrowser", url }),
      openFile: (folder, path) => acting({ type: "workspace.openFile", folder, path }),
      reconnect: (machine) => acting({ type: "machines.reconnect", machine }),
      newThread: (options) => acting({ type: "sessions.newThread", ...(options?.project !== undefined ? { project: options.project } : {}) }),
      startThread: (prompt, options) =>
        acting({
          type: "sessions.startThread",
          prompt,
          ...(options?.project !== undefined ? { project: options.project } : {}),
          ...(options?.open ? { open: true } : {}),
          ...(options?.display !== undefined ? { display: options.display } : {}),
          ...(options?.name !== undefined ? { name: options.name } : {}),
          ...(options?.context !== undefined ? { context: options.context } : {}),
          ...(options?.marks && Object.keys(named(options.marks)).length ? { marks: named(options.marks) } : {}),
          ...(options?.ref !== undefined ? { ref: options.ref } : {}),
          ...(options?.sidePanel !== undefined ? { sidePanel: options.sidePanel } : {}),
        }),
      openThread: (thread) => acting({ type: "sessions.openThread", thread }),
    },
    model: { complete },
    services: { call: callService },
    data: { projects: dataSource("projects", isDataProject), turns: dataSource("turns", isDataTurn), toolCalls: dataSource("toolCalls", isDataToolCall) },
    plugins: {
      call: (method, params) => relay(PLUGINS_CALL, { method, params }),
      review: async (id) => void (await relay(PLUGINS_REVIEW, { id })),
    },
    settings: {
      get values() {
        return values;
      },
      onChanged: (listener) => {
        // Each call adds an entry of its own, so a function added two times leaves one entry per dispose.
        const entry = (next: SettingValues) => listener(next);
        settingsHeard.add(entry);
        return { dispose: () => void settingsHeard.delete(entry) };
      },
    },
    secrets: {
      get: (key) => request(SECRET_GET, { key }).then((result) => (typeof result.value === "string" ? result.value : null)),
      save: (key, value) => request(SECRET_SAVE, { key, value }).then(() => {}),
      delete: (key) => request(SECRET_DELETE, { key }).then(() => {}),
    },
    // Which app this is and what it serves: only the offer says, and nothing changes it later.
    get surface() {
      const surface = offered?.surface;
      return surface === "desktop" || surface === "tui" ? surface : null;
    },
    supports: offerServes,
  };
  // The person cancelled an item: its `onCancel` runs once.
  heard.set(PROGRESS_CANCELLED, new Set([({ id }) => {
    if (typeof id !== "string") return;
    const run = cancels.get(id);
    cancels.delete(id);
    run?.();
  }]));
  // A side-panel tab ended: each listener hears its instance. One of the wrong shape tells none.
  heard.set(INSTANCE_ENDED, new Set([({ instance }) => {
    if (typeof instance === "string") for (const listener of [...endedHeard]) listener(instance);
  }]));
  // A view of the TUI closed: its registration forgets it, hears why and runs its afterClose, unless the plugin closed
  // it before. Each push of a valid shape tells the listeners, also when onClose throws.
  heard.set(VIEW_CLOSED, new Set([({ instance, reason }) => {
    if (!isInstance(instance) || !isCloseReason(reason)) return;
    const closed: ViewClosed = { instance, reason };
    const at = open.get(instance);
    open.delete(instance);
    if (at) {
      try {
        at.view.onClose?.(closed);
      } catch (error) {
        console.error(`${at.viewId}: onClose failed for ${instance}: ${messageOf(error)}`);
      }
      closedAfter(at);
    }
    closedHeard.tell(closed);
  }]));
  // A view of the TUI has a new size, for its next render; the SDK renders nothing for it.
  heard.set(VIEW_RESIZED, new Set([(params) => {
    if (!isInstance(params.instance) || !isSize(params)) return;
    const resized = { instance: params.instance, columns: params.columns, rows: params.rows, geometry: params.geometry } as ViewResized;
    const at = open.get(resized.instance);
    if (at) Object.assign(at, { columns: resized.columns, rows: resized.rows, geometry: resized.geometry });
    resizedHeard.tell(resized);
  }]));
  // A person used an element: its handler in the tree of that version runs, while the SDK holds that tree.
  heard.set(ELEMENT_USED, new Set([(params) => {
    const { instance } = params, used = elementEvent(params);
    if (typeof instance !== "string" || !used) return;
    const at = open.get(instance);
    // A `reply` row is static: it takes no element event, so its handlers never run.
    if (!at || at.row) return;
    const event: ElementUsed & { kind: HandledKind } = { instance, ...used };
    const handlers = at.handlers.get(event.version);
    if (!handlers) return void console.error(`${at.viewId}: the ${event.kind} on ${event.key} in view ${instance} came for tree version ${event.version}, which the SDK no longer holds, so no handler runs.`);
    void use(handlers, event, at.viewId, `view ${instance}`, at.view);
  }]));
  /**
   * A row's next tree, from its call, with the mark `final` once the call ended. A `tui` that throws goes to stderr and
   * `onError`, and the SDK sends no tree, as for null. With no final tree, the TUI drops the row's live tree and ends
   * the row with its default body.
   */
  const drawRow = (at: OpenView, row: NonNullable<OpenView["row"]>) => {
    try {
      sendNext(at, row.call.result !== undefined);
    } catch (error) {
      console.error(`${at.viewId}: tui failed for row ${at.instance}: ${messageOf(error)}`);
      row.registration.reply.onError?.(error);
    }
  };
  // A call of a `reply` view's tool started to run: its row opens with the call's arguments. A push of another shape, or
  // for a view that the plugin doesn't serve, opens nothing.
  heard.set(REPLY_INPUT, new Set([({ arguments: args, _meta: meta }) => {
    const place = isObject(meta) ? meta[VIEW] : undefined;
    if (!isReplyView(place) || !isObject(args)) return;
    const registration = replies.get(place.view);
    if (!registration) return;
    const { reply } = registration;
    const row: NonNullable<OpenView["row"]> = { registration, call: { arguments: args } };
    const draw = (context: RenderContext) => reply.tui(row.call, context as Extract<RenderContext, { surface: "tui" }>);
    const at: OpenView = { viewId: place.view, view: reply, draw, instance: place.instance, columns: place.columns, rows: place.rows, geometry: place.geometry, version: 0, handlers: new Map(), row };
    open.set(place.instance, at);
    drawRow(at, row);
  }]));
  // The call ended: its open row draws again with the result. A push of another shape changes nothing.
  heard.set(REPLY_RESULT, new Set([({ content, structuredContent, isError, _meta: meta }) => {
    const place = isObject(meta) ? meta[VIEW] : undefined;
    const at = isReplyView(place) ? open.get(place.instance) : undefined;
    const blocks = Array.isArray(content) && content.every((block) => isObject(block) && typeof block.type === "string");
    if (!at?.row || (place as ReplyView).view !== at.viewId || !blocks || (structuredContent !== undefined && !isObject(structuredContent)) || (isError !== undefined && typeof isError !== "boolean")) return;
    const result = { content, ...(structuredContent === undefined ? {} : { structuredContent }), ...(isError === undefined ? {} : { isError }) } as ReplyCall["result"];
    at.row.call = { ...at.row.call, result };
    drawRow(at, at.row);
  }]));
  heard.set(TREE_REFUSED, new Set([({ instance, version, reason }) => {
    if (typeof instance !== "string" || !whole(version, 1) || typeof reason !== "string") return;
    const at = open.get(instance);
    console.error(`${at ? `${at.viewId}: ` : ""}the TUI refused tree version ${version} of view ${instance}: ${reason}.`);
    refusedHeard.tell({ instance, version, reason });
  }]));
  // A change of a subscription's records: its listener hears it. A push of the wrong shape, or of a subscription that
  // the plugin ended, tells no one.
  heard.set(DATA_CHANGED, new Set([(params) => {
    if (typeof params.subscription === "string" && Array.isArray(params.records)) changes.get(params.subscription)?.(params);
  }]));
  // A push of a session subscription: its listener hears it, or the answer to its subscribe gives it (`route`). A push
  // of the wrong shape, or of a subscription that the plugin ended, tells no one.
  heard.set(SESSIONS_CHANGED, new Set([(params) => {
    if (typeof params.subscription === "string" && (params.sessions === null || Array.isArray(params.sessions))) route(sessionLists, params.subscription, params);
  }]));
  heard.set(SESSIONS_EVENTS, new Set([(params) => {
    if (typeof params.subscription === "string") route(sessionEvents, params.subscription, params);
  }]));
  // The app read the echo: from now on it acts on the plugin's notifications. Without the offer, it never will.
  heard.set(INITIALIZED, new Set([() => {
    if (!offered || listening) return;
    listening = true;
    listened();
  }]));
  // A start with a `ref` started its thread: each listener hears it. A push of the wrong shape tells none.
  heard.set(THREAD_STARTED, new Set([({ thread, ref }) => {
    if (isObject(thread) && typeof thread.id === "string" && typeof ref === "string") startedHeard.tell({ thread: { id: thread.id }, ref });
  }]));
  // An open found no thread: each listener hears its ID. A push of the wrong shape tells none.
  heard.set(THREAD_NOT_FOUND, new Set([({ thread }) => {
    if (isObject(thread) && typeof thread.id === "string") missingHeard.tell({ thread: { id: thread.id } });
  }]));
  // Each push carries the whole list: one of the wrong shape changes nothing.
  heard.set(PROJECTS_CHANGED, new Set([(params) => {
    const next = listOf(params.projects, isProject);
    if (offered && next) projects.set(next);
  }]));
  heard.set(MACHINES_CHANGED, new Set([(params) => {
    const next = listOf(params.machines, isMachine);
    if (offered && next) machines.set(next);
  }]));
  /** The offer's settings: the app's facts, never state, which comes only in pushes. */
  const settle = (settings: Message) => {
    env.locale = typeof settings.locale === "string" ? settings.locale : null;
  };
  const fail = (id: unknown, code: number, message: string, data?: unknown) => {
    try {
      transport.send(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } }));
    } catch {
      // Data that isn't JSON (a cycle, a BigInt) goes, so the request still gets its error.
      send({ id, error: { code, message } });
    }
  };
  const answer = (id: unknown, result: unknown) => {
    let text: string;
    try {
      text = JSON.stringify({ jsonrpc: "2.0", id, result });
    } catch (error) {
      // A result that isn't JSON (a cycle, a BigInt) still gets an answer, so the call doesn't wait for its time limit.
      return fail(id, -32603, messageOf(error));
    }
    transport.send(text);
  };

  const call = async (id: unknown, params: Message) => {
    const entry = typeof params.name === "string" ? tools.get(params.name) : undefined;
    if (!entry) return fail(id, -32602, `Unknown tool: ${String(params.name)}`);
    // A disposed tool stays listed until the server exits, and a call to it is a tool error.
    if (!entry.live) return answer(id, { content: [{ type: "text", text: `${entry.tool.name} is no longer available.` }], isError: true });
    const meta = isObject(params._meta) ? params._meta : {};
    const token = meta.progressToken;
    const run = new AbortController();
    running.set(id, run);
    // The cancel of each form of the call that waits for its answer. When the call ends, each one goes.
    const waiting = new Set<() => void>();
    const end = () => {
      if (running.get(id) === run) running.delete(id);
      for (const cancel of [...waiting]) cancel();
    };
    run.signal.addEventListener("abort", end, { once: true });
    let answered = false;
    const live = () => !answered && !run.signal.aborted;
    const progress = ({ progress, total, message }: Progress) => {
      if (live() && (typeof token === "string" || typeof token === "number")) send({ method: "notifications/progress", params: { progressToken: token, progress, total, message } });
    };
    const ask = (form: Form): Promise<FormAnswer> => {
      if (!live()) return Promise.resolve({ action: "cancel" });
      if (!showsForms) return Promise.reject(new ProtocolError(-32601, "The app can't show forms."));
      const formId = ++formIds;
      return new Promise((resolve, reject) => {
        const settle = () => (asking.delete(formId), waiting.delete(cancel));
        // MCP's cancel takes the form off the app's screen; on a closed connection, nothing can go.
        const cancel = () => {
          settle();
          if (!closed) send({ method: CANCELLED, params: { requestId: formId, reason: "The call ended." } });
          resolve({ action: "cancel" });
        };
        asking.set(formId, (reply) => {
          settle();
          try {
            resolve(formAnswer(reply));
          } catch (error) {
            reject(error);
          }
        });
        waiting.add(cancel);
        try {
          send({ id: formId, method: ELICIT, params: { message: form.message, requestedSchema: form.requestedSchema } });
        } catch (error) {
          settle();
          reject(error);
        }
      });
    };
    const project = meta["muse/project"];
    const context = callContext(meta["muse/call"]);
    let reply: () => void;
    try {
      const result = await entry.handler(isObject(params.arguments) ? params.arguments : {}, { progress, signal: run.signal, ask, ...(isProject(project) ? { project } : {}), ...context }, meta);
      // The app would drop an action that no person's act caused, so the plugin sees the cause first.
      // A plain-JS handler can return nothing. JSON drops a `result` that is undefined, so the reply gets an empty result.
      reply = context.actions === false && acts(result) ? () => fail(id, NOT_PERSON_CAUSED, `${entry.tool.name} can't answer an action: no person's act caused this call.`) : () => answer(id, result ?? { content: [] });
    } catch (error) {
      // MCP reports a tool's own failure in its result, where the caller sees it.
      reply = error instanceof ProtocolError ? () => fail(id, error.code, error.message, error.data) : () => answer(id, { content: [{ type: "text", text: messageOf(error) }], isError: true });
    }
    answered = true;
    end();
    // A call that the app cancelled gets no answer (MCP), whatever its handler gave.
    if (!cancelled.has(run)) reply();
  };

  const read = async (id: unknown, params: Message) => {
    const entry = typeof params.uri === "string" ? resources.get(params.uri) : undefined;
    if (!entry) return fail(id, -32002, `Resource not found: ${String(params.uri)}`);
    try {
      const contents = await entry.read();
      answer(id, { contents: [{ uri: entry.resource.uri, mimeType: entry.resource.mimeType, ...contents }] });
    } catch (error) {
      if (error instanceof ProtocolError) return fail(id, error.code, error.message, error.data);
      fail(id, -32603, messageOf(error));
    }
  };

  const receive = (id: unknown, method: string, params: Message): void | Promise<void> => {
    switch (method) {
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" && REVISIONS.includes(params.protocolVersion) ? params.protocolVersion : LATEST;
        // The echo turns the app's `muse/plugin` offer on; without the offer, the connection is core MCP.
        const offer = isObject(params.capabilities) && isObject(params.capabilities.extensions) ? params.capabilities.extensions[EXTENSION] : undefined;
        offered = isObject(offer) ? offer : null;
        // MCP 2025-11-25: an `elicitation` object declares forms, unless it names only `url`.
        const elicitation = isObject(params.capabilities) ? params.capabilities.elicitation : undefined;
        showsForms = isObject(elicitation) && (elicitation.form !== undefined || elicitation.url === undefined);
        if (offered) settle(offered);
        else stopData(new ProtocolError(DATA_UNAVAILABLE, "The app can't read data for plugins: it offers no muse/plugin extension."));
        const extensions = offered ? { extensions: { [EXTENSION]: { api: API } } } : {};
        answer(id, { protocolVersion: asked, capabilities: { tools: {}, resources: {}, ...extensions }, serverInfo: { name: definition.name, version: definition.version } });
        return;
      }
      case "ping":
        return answer(id, {});
      case "tools/list":
        return answer(id, { tools: [...tools.values()].map(({ tool }) => tool) });
      case "tools/call":
        return call(id, params);
      case "resources/list":
        return answer(id, { resources: [...resources.values()].map(({ resource }) => resource) });
      case "resources/read":
        return read(id, params);
      case SHUTDOWN:
        // The stop work runs once, as at a close, and the answer goes when it settles: the app then ends the tree, which
        // it finds through this live process, so the server neither exits nor closes the connection. A failed stop
        // work still answers `{}`, with its error on stderr.
        if (!offered) return fail(id, -32601, `Method not found: ${method}`);
        return close().then(
          () => answer(id, {}),
          (error: unknown) => {
            console.error(error);
            answer(id, {});
          },
        );
      default:
        return fail(id, -32601, `Method not found: ${method}`);
    }
  };

  const activated = (async () => {
    try {
      await definition.activate(host);
    } catch (error) {
      // A failed start never reaches `deactivate`; what it registered goes now. Its error is the one `serve` reports,
      // so a dispose that fails beside it is left out.
      await stop(host.subscriptions).catch(() => {});
      throw error;
    }
  })();
  // A close or a request that comes while `activate` runs waits for it. After a failed start, a close has nothing left
  // to undo. The stop work runs once, however many times the transport reports a close, and a `muse/plugin/shutdown`
  // before them counts as one.
  let closed: Promise<void> | undefined;
  const close = () => {
    if (closed) return closed;
    // A secrets request that waits gets no answer on a closed connection.
    ended = true;
    for (const fail of [...requesting.values()]) fail(new ProtocolError(-32603, "The connection closed."));
    stopData(new ProtocolError(-32603, "The connection closed."));
    closed = activated.then(() => stop(host.subscriptions, definition.deactivate?.bind(definition)), () => {});
    // Each running call ends with the connection: its signal aborts, and its forms resolve as `cancel`. What its handler
    // then gives still goes to the transport, as before, so a built-in can settle a call that waited on the app (Terminal).
    for (const run of [...running.values()]) run.abort();
    return closed;
  };
  transport.onClose(close);
  transport.onMessage((text) => {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return; // The app sends only JSON; a line that isn't has nothing to answer, as today's built-ins drop it.
    }
    if (!isObject(message)) return;
    // An answer goes to the form that waits for it; any other answer has nothing to settle.
    if (typeof message.method !== "string") return void (typeof message.id === "number" && asking.get(message.id)?.(message));
    const { id, method } = message;
    const params = isObject(message.params) ? message.params : {};
    // MCP's cancel aborts the call that it names, with or without the extension. It waits for `activate`, as calls do.
    if (id === undefined && method === CANCELLED) {
      return void activated.then(() => {
        const run = running.get(params.requestId);
        if (!run) return;
        cancelled.add(run);
        run.abort();
      }, () => {});
    }
    // A notification from the app gets no answer: a push goes to what listens for its method, while the extension is on.
    if (id === undefined) return void activated.then(() => offered && heard.get(method)?.forEach((listener) => listener(params)), () => {});
    void activated.then(
      () => receive(id, method, params),
      (error: unknown) => fail(id, -32603, messageOf(error)),
    );
  });
  await activated;
}
