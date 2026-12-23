// Muse Code plugin API 1.1: the manifest's types, a command's call, the muse/plugin messages, the actions, a view's messages, the TUI's messages and widget trees, the model call, the data layer, the hook call, the TUI's session list, session events and session control, and the plugins of the session's host.
// Generated from api/schema by npm run gen; do not edit.
// content-pin: the public mirror builds this package from src/ alone, with no schema tree beside it.

/**
 * A Muse Code plugin's manifest: `plugin.json` at the root of the plugin folder, an Agent Plugins 1.0.0 manifest. Muse
 * Code reads the fields below and ignores the format's other fields. The plugin's server is in `mcp.json` beside it. Muse
 * Code refuses a key named `__proto__`, `constructor` or `prototype` in any object of the file.
 * @title Muse Code plugin manifest
 * @propertyNames {"not": {"enum": ["__proto__", "constructor", "prototype"]}}
 */
export interface PluginManifest {
  /**
   * The Agent Plugins 1.0.0 manifest schema. It marks the folder as an Agent Plugins package, which Muse Code and the
   * Muse terminal app both install.
   */
  $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";
  /**
   * The plugin's ID: lowercase letters, digits, dots and hyphens, starting and ending with a letter or a digit, with no
   * `--` or `..` in it. Muse Code refuses an ID that reads as one of its own names, such as `terminal`.
   * @maxLength 64
   * @pattern ^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$
   */
  name: string;
  /**
   * The plugin's version.
   * @maxLength 64
   */
  version?: string;
  /** What the plugin does. Its Settings card shows this when `extensions["ai.meta.dev"].interface.shortDescription` is absent. */
  description?: string;
  /**
   * Muse Code reads how it shows the plugin from `extensions["ai.meta.dev"].interface`. Agent Plugins 1.0.0 allows no `interface`
   * at the top level, so Muse Code refuses one here.
   */
  interface?: never;
  /** Muse Code reads the plugin's server from `mcp.json` in the plugin folder, never from `plugin.json`. */
  mcpServers?: never;
  /** Vendor extensions. */
  extensions: PluginExtensions;
  [field: string]: unknown;
}

/**
 * How Muse Code shows a plugin: `extensions["ai.meta.dev"].interface`. Muse Code ignores other fields here.
 * @propertyNames {"not": {"enum": ["__proto__", "constructor", "prototype"]}}
 */
export interface PluginInterface {
  /**
   * The plugin's name in Muse Code, on each row and tab of its views. When it is absent, Muse Code shows the plugin's ID.
   * Muse Code refuses a name that reads as one of its own, such as Terminal.
   */
  displayName?: string;
  /** One line about what the plugin does, for its Settings card. */
  shortDescription?: string;
  /** The image on the plugin's Settings card: a PNG, SVG, JPEG or WebP file in the plugin folder, up to 64 KiB. */
  logo?: string;
  /** The card's image when `logo` is absent or can't be used, with the same rules. */
  composerIcon?: string;
  [field: string]: unknown;
}

/**
 * Vendor extensions, keyed by reverse-domain namespace, each an object as Agent Plugins requires. Muse Code reads
 * `ai.meta.dev`, the reverse-DNS of its domain dev.meta.ai, and ignores every other namespace.
 * @propertyNames {"not": {"enum": ["__proto__", "constructor", "prototype"]}}
 */
export interface PluginExtensions {
  "ai.meta.dev": MuseManifest;
  [vendor: string]: object;
}

/**
 * Everything Muse-specific about the plugin. Muse Code refuses a key it doesn't know. A plugin with hooks starts with
 * Muse Code (`start: "atLaunch"`), because a hook doesn't start its plugin.
 * @if {"properties": {"contributes": {"type": "object", "properties": {"hooks": {"type": "array", "minItems": 1}}, "required": ["hooks"]}}, "required": ["contributes"]}
 * @then {"properties": {"start": {"const": "atLaunch"}}, "required": ["start"]}
 */
export interface MuseManifest {
  /**
   * The plugin API versions the plugin works with, as `^MAJOR.MINOR`: `"^1.0"` is 1.0 or any later 1.x. Muse Code
   * refuses a plugin whose range it can't serve, before it asks the person to allow the plugin.
   * @pattern ^\^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$
   * @examples ["^1.0"]
   */
  api: string;
  /**
   * The app services the plugin uses beyond MCP and MCP Apps.
   * @uniqueItems true
   */
  capabilities?: Capability[];
  /**
   * The Proposed members the plugin opts into, each at a revision, like `"composer.attach@2"`. A Stable member needs
   * none, and a proposal that the app doesn't serve turns nothing on.
   * @uniqueItems true
   */
  proposals?: Proposal[];
  /**
   * The services that the plugin calls as the person, each by its ID. Needs the capability `services`. A later version
   * that adds a service asks the person to review the plugin again. The list limits the calls that the app makes for the
   * plugin, not what the plugin's program, which runs as the person, can reach.
   * @minItems 1
   * @maxItems 16
   * @uniqueItems true
   */
  services?: ServiceId[];
  /**
   * When the plugin's server starts: `onUse` when a person or Muse first uses the plugin, `atLaunch` when Muse Code
   * starts. A plugin with hooks needs `atLaunch`.
   * @default "onUse"
   */
  start?: "onUse" | "atLaunch";
  /**
   * The platforms the plugin runs on. Every platform when it is absent.
   * @minItems 1
   * @uniqueItems true
   */
  platforms?: Platform[];
  /**
   * Whether the plugin also reaches threads, folders and files on connected machines, such as SSH machines. Its code
   * always runs on this computer. With `false`, the plugin reaches only this computer's threads, folders and files. A
   * change from `false` to `true`, or to no value, asks the person to review the plugin again.
   * @default true
   */
  connectedMachines?: boolean;
  /**
   * How long one tool call may run before Muse Code cancels it, in seconds.
   * @minimum 1
   * @maximum 900
   */
  tool_timeout_sec?: number;
  /** How Muse Code shows the plugin: its name, its one line and its card's image. */
  interface?: PluginInterface;
  /**
   * How the Marketplace lists the plugin: its category and its screenshots. Muse Code reads it only for the
   * Marketplace. It turns nothing on, and a change of it doesn't ask the person to review the plugin again.
   */
  listing?: Listing;
  /** Where the plugin shows in Muse Code. */
  contributes?: Contributions;
}

/** How the Marketplace lists the plugin. */
export interface Listing {
  /**
   * The plugin's category. The Marketplace shows a plugin of `automation`, `code-review`, `visualize`, `integrations`,
   * `productivity` or `appearance` under that category, and a plugin of any other category under Other.
   * @pattern ^[a-z-]{1,32}$
   * @examples ["automation"]
   */
  category?: string;
  /**
   * The pictures that the plugin's Marketplace page shows, in order. Each file is at most 1 MiB.
   * @minItems 1
   * @maxItems 6
   */
  screenshots?: ScreenshotPath[];
}

/**
 * The path of a PNG, JPEG or WebP file in the plugin folder, with `/` between folders, like `screenshots/main.png`.
 * @pattern ^(?!\.{1,2}(?:/|$))[A-Za-z0-9_.-]+(?:/(?!\.{1,2}(?:/|$))[A-Za-z0-9_.-]+)*\.(?:png|jpe?g|webp)$
 * @maxLength 256
 */
export type ScreenshotPath = string;

/**
 * A Proposed member and its revision, joined by `@`.
 * @pattern ^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*@[1-9][0-9]*$
 */
export type Proposal = string;

/** An operating system, by its Node.js `process.platform` name. */
export type Platform = "darwin" | "win32" | "linux";

/**
 * A Stable capability: kept for the whole API major. `views.show` opens the plugin's views, `toasts` shows
 * notifications, `settings` and `secrets` keep the values a person enters in Settings, `storage` gives a data folder that
 * `${PLUGIN_DATA}` names in mcp.json, `sessions.start` starts threads, `sessions.startRemote` lets `sessions.start`'s
 * actions start them in a connected machine's project too, `workspace.projects` sees the open project folders,
 * `workspace.open` shows files, `machines.read` sees machines and their connection, `machines.reconnect`
 * reconnects one, `env.browser` opens web pages in the person's browser, and `env.clipboard` copies from the plugin's
 * view. The app encrypts `secrets` with the computer's keystore. On Windows and Linux the computer's keystore doesn't tie
 * a secret to one program, so another program that runs as the person can read it.
 */
export type StableCapability =
  | "views.show"
  | "toasts"
  | "settings"
  | "secrets"
  | "storage"
  | "sessions.start"
  | "sessions.startRemote"
  | "workspace.projects"
  | "workspace.open"
  | "machines.read"
  | "machines.reconnect"
  | "env.browser"
  | "env.clipboard";

/**
 * A Proposed capability. Muse Code Desktop turns one on for a user plugin only through its staged proposal, in the
 * builds that its stage reaches, and the terminal app (TUI) turns the data capabilities on only in its plugin
 * preview. `composer.attach` attaches pictures to the draft. The data capabilities belong to the proposal
 * `data@1`: `data.projects` sees the names and folders of the projects that the person picks on the plugin's card,
 * `data.turns` sees when turns start and end in them, and `data.toolCalls` sees which tools run in them and when, never
 * what a turn says or what a tool reads or writes. `secrets.own` saves, reads and deletes the plugin's own secret
 * values, such as an OAuth token, which the app keeps encrypted apart from the secrets that a person enters, with the
 * keystore limit of `secrets` (proposal `secrets.own@1`). `model`, with the proposal `model@1`, asks the person's model for completions on their model
 * allowance, within a daily budget for each plugin. The hooks belong to the proposal `hooks@1`: `hooks.session` runs the
 * plugin's hooks when a session starts and when a turn ends, `hooks.prompt` when the person sends a prompt,
 * `hooks.tool` before and after tool calls, and `hooks.compact` before and after the conversation is summarized to
 * save space. `services`, with the proposal `services@1`, calls the services that the
 * manifest's `services` names, as the person. `sessions.mark`, with the proposal `sessions.mark@1`, gives the threads
 * that the plugin starts a label, a group and a pin, which the person can remove. Each capability limits what the app
 * does for the plugin: `services`
 * limits only the calls that the app makes for the plugin. The plugin's program runs as the person, so no capability
 * limits what that program itself can reach.
 */
export type ProposedCapability = "composer.attach" | "data.projects" | "data.turns" | "data.toolCalls" | "secrets.own" | "model" | "hooks.session" | "hooks.prompt" | "hooks.tool" | "hooks.compact" | "services" | "sessions.mark";

/**
 * A capability of the Muse terminal app (TUI), in its plugin preview. Each one but `terminal`,
 * `sessions.read` and `sessions.control` is Proposed: a plugin lists its proposal too. `status` sets the plugin's short
 * status lines (`status@1`): the TUI shows them in its status bar, and Muse Code Desktop in a row under the composer,
 * in the builds that its staged proposal reaches. `terminal` runs the commands of the plugin's `Terminal` elements
 * (`terminal@1`): the TUI paints the screen of each command and sends it the keys that the person types into its
 * focused element, so the command that the plugin chooses reads those keys. `terminal` is Stable, so a plugin that
 * holds it needs no proposal for it. `sessions.read` lists the Muse sessions
 * that run on this computer and follows that list
 * and the events of a session (`sessions.read@1`). `sessions.control` sends messages to those sessions, answers their
 * questions, and starts and stops sessions (`sessions.control@1`). The two are Stable, so a plugin
 * that holds one needs no proposal for it. `plugins.read` reads the plugins and the marketplaces of the session's host
 * over MSP, opens the TUI's own review of a plugin and follows the host's plugin changes (`plugins.read@1`).
 * `plugins.manage` asks the host to install a marketplace plugin, to turn a plugin on or off and to update a
 * marketplace, each after the person confirms it in the TUI (`plugins.manage@1`). The two are Proposed. The TUI serves
 * `plugins.read`, but it sends no plugin change yet. No build serves `plugins.manage`.
 */
export type TuiCapability = "status" | "terminal" | "sessions.read" | "sessions.control" | "plugins.read" | "plugins.manage";

/** An app service the plugin uses beyond MCP and MCP Apps. Each one is granted on its own. */
export type Capability = StableCapability | ProposedCapability | TuiCapability;

/** Where the plugin shows in Muse Code. */
export interface Contributions {
  /**
   * Who may call each of these server tools. A view, a command, a mention source and a `/` command also name a tool. A
   * tool that the server lists and the manifest never names stays hidden from Muse Code and the model.
   * @maxItems 64
   */
  tools?: ToolContribution[];
  /**
   * The server's `ui://` pages that Muse Code Desktop shows, the widget trees that the terminal app (TUI) and Muse Code's
   * band show, and where.
   * @maxItems 64
   */
  views?: View[];
  /**
   * The files the plugin's views open.
   * @maxItems 64
   */
  fileTypes?: FileType[];
  /**
   * Commands a person runs from menus, keys and Quick Launch.
   * @maxItems 64
   */
  commands?: Command[];
  /** The menus that show the plugin's commands. */
  menus?: Menus;
  /**
   * Keys that run the plugin's commands.
   * @maxItems 64
   */
  keybindings?: Keybinding[];
  /** What the plugin adds to the composer. */
  composer?: Composer;
  /**
   * The plugin's settings, by key. Muse Code stores them, checks them and draws them in Settings, with no server running.
   * A key has 1 to 64 letters, digits, `_`, `.` or `-`, starts with a letter, and isn't `constructor` or `prototype`.
   * @maxProperties 64
   * @propertyNames {"pattern": "^(?!(?:constructor|prototype)$)[A-Za-z][A-Za-z0-9_.-]{0,63}$"}
   */
  settings?: Record<string, Setting>;
  /**
   * How the plugin's card in Settings groups its settings, with buttons that run its commands. Without it, the card shows
   * one group, Settings, with every setting in order. Settings that no group names show last, under Other settings.
   * @maxItems 64
   */
  settingsLayout?: SettingsGroup[];
  /**
   * Groups of the plugin's toasts, each with its own mute switch in Settings.
   * @maxItems 64
   */
  toastGroups?: ToastGroup[];
  /**
   * The values of the plugin's own `when` keys while its server sleeps, by key: the key `<key>` is `plugin.<id>.<key>`
   * in a `when` clause.
   * @maxProperties 64
   * @propertyNames {"pattern": "^(?!(?:constructor|prototype)$)[A-Za-z][A-Za-z0-9_-]{0,63}$"}
   */
  whenDefaults?: Record<string, WhenValue>;
  /** The origins the plugin's pages may reach. */
  network?: Network;
  /** The skill Muse Code offers to set the plugin up. */
  onboarding?: Onboarding;
  /**
   * The plugin's short status lines: the terminal app (TUI) shows them in its status bar, and Muse Code Desktop in a row
   * under the composer. Proposed: each app shows them only with `status@1` in `proposals`, the TUI in its plugin
   * preview and Muse Code in the builds that serve the proposal. Each app reads the first 16. The TUI needs
   * `start: "atLaunch"` for status items. Muse Code shows them while the plugin's server runs, whatever its `start`.
   * @maxItems 64
   */
  statusItems?: StatusItem[];
  /**
   * The plugin's hooks, which run at the agent's events. Proposed: Muse Code runs them only with `hooks@1` in
   * `proposals`, in the builds that serve the proposal. The terminal app (TUI) doesn't run plugin hooks yet. A
   * plugin with hooks needs `start: "atLaunch"`.
   * @maxItems 64
   */
  hooks?: Hook[];
}

/**
 * An MCP tool's name: 1 to 128 letters, digits, `_`, `-` or `.`. Muse Code refuses a name that reads as one of its own,
 * such as `browser`.
 * @pattern ^[A-Za-z0-9_.-]{1,128}$
 */
export type ToolName = string;

/**
 * An ID that is unique in its list: 1 to 128 letters, digits, `_`, `-` or `.`.
 * @pattern ^[A-Za-z0-9_.-]{1,128}$
 */
export type ContributionId = string;

/**
 * A name that a person reads. Muse Code refuses a title that reads as one of its own names, such as Files or Send, and
 * shows the plugin's name beside a view's title.
 * @minLength 1
 * @maxLength 256
 */
export type Title = string;

/** An image file in the plugin folder, by its path. */
export type ImagePath = string;

/**
 * A `when` clause, like `thread.open && project.vcs == 'git'`: keys and literals joined by `==`, `!=`, `!`, `&&`, `||`
 * and parentheses.
 * @minLength 1
 * @maxLength 1024
 */
export type When = string;

/** A server tool that Muse Code and the model may use. */
export interface ToolContribution {
  name: ToolName;
  /**
   * Who may call the tool: `model`, and `app` for the plugin's views. Absent, it is `["app"]`: only a tool whose list
   * includes `model` can reach the model. It only narrows the visibility the server gives the tool in `tools/list`.
   * @minItems 1
   * @uniqueItems true
   * @default ["app"]
   */
  visibility?: ("model" | "app")[];
}

/**
 * A view of the plugin: a `ui://` page of its server that Muse Code Desktop shows, a widget tree that the terminal app
 * (TUI) shows, or both. A view with a placement that isn't a TUI placement needs `page`.
 * @if {"properties": {"placements": {"type": "array", "contains": {"$ref": "#/definitions/Placement"}}}}
 * @then {"required": ["page"]}
 */
export interface View {
  id: ContributionId;
  /** The view's name in menus and tabs. */
  title: Title;
  icon?: ImagePath;
  /**
   * The page's `ui://` URI. It must equal the `_meta.ui.resourceUri` that the view's tool gives in `tools/list`. Only a
   * view whose placements are all TUI placements may leave it out.
   * @pattern ^ui://
   */
  page?: string;
  /**
   * The tool that opens the view. In Muse Code Desktop, the view gets the open call's arguments as MCP Apps'
   * `ui/notifications/tool-input` and its result as `ui/notifications/tool-result`. In the TUI, the result's
   * `_meta["muse/tree"]` is the view's first widget tree. A `reply` view's tool is the model's: the TUI never calls it,
   * and sends the server the model call's arguments and result in those two notifications, with the proposal
   * `views.reply@1`.
   */
  tool: ToolName;
  /**
   * Where the view shows. Empty for a view that only opens files (`fileTypes`). Muse Code Desktop serves `tui.band` too
   * and ignores the other TUI placements. The TUI also serves `sidePanel`, in a side pane, and `reply`, in the row of the
   * tool's call, and ignores the others.
   * @uniqueItems true
   */
  placements: (Placement | TuiPlacement)[];
  /** When the view shows. */
  when?: When;
  /** The view's side-panel tab. The `sidePanel` placement needs it. */
  sidePanel?: SidePanel;
  /** The first size of the view's overlay items. Only the `overlay` placement reads it. */
  overlay?: OverlaySize;
}

/**
 * Where a view shows: `global` in the center of the window, `thread` in the panel beside a thread, `modal` in a window
 * over Settings, `reply` inside a reply, under the plugin's own tool call (in the TUI, in the row of that call, with
 * the proposal `views.reply@1`), `sidePanel` as a tab beside Files and Terminal, `overlay` as items that float over the
 * whole window, which the person drags and resizes, `sidebar` in its own section of the left sidebar, `header` in a
 * popover from a button in the window header, and `backdrop` behind the New Session screen, where the person's pointer
 * and keys never reach it. `backdrop` needs a tool that only the app calls.
 */
export type Placement = "global" | "thread" | "modal" | "reply" | "sidePanel" | "overlay" | "sidebar" | "header" | "backdrop";

/** An overlay item's first size in CSS pixels. The person resizes the item after it opens. */
export interface OverlaySize {
  /**
   * @asType integer
   * @minimum 120
   * @maximum 1200
   * @default 320
   */
  width?: number;
  /**
   * @asType integer
   * @minimum 120
   * @maximum 1200
   * @default 240
   */
  height?: number;
}

/**
 * Where a view shows in the Muse terminal app (TUI): `tui.drawer` in a drawer at the bottom of the screen, `tui.overlay`
 * over the whole screen, and `tui.band` in up to 3 rows above the composer. The view's tool gives it widget trees, not a
 * page. Muse Code Desktop shows a `tui.band` view too, in a strip of up to 3 rows above its composer, drawn from the
 * view's tree with its own page. Only the person opens a band, from the Plugins menu or through `views.show` in the
 * result of their call. Proposed: `tui.drawer` and `tui.overlay` need `views.tui@1` in `proposals`, and `tui.band` needs
 * `views.band@1`.
 */
export type TuiPlacement = "tui.drawer" | "tui.overlay" | "tui.band";

/** A view's tab in the side panel. */
export interface SidePanel {
  /**
   * One letter, A to Z. With Shift and the platform's command key, it opens the tab.
   * @pattern ^[A-Z]$
   */
  key: string;
  /**
   * The folders the tab serves: `file`, this computer's folders, and `ssh`, the folders of connected machines, such as
   * SSH machines. With `connectedMachines` set to `false`, the tab serves only this computer's folders.
   * @minItems 1
   * @uniqueItems true
   */
  schemes: ("file" | "ssh")[];
  /**
   * `multiple` lets one thread hold more than one instance of the tab.
   * @default "single"
   */
  cardinality?: "single" | "multiple";
  /**
   * `shown` ends a hidden tab's view, and opens a new one when the tab shows again.
   * @default "always"
   */
  retain?: "always" | "shown";
  /**
   * The TUI's side pane: `fit` is as tall as the tree, up to half the rows, and `full` takes every row above the
   * composer that an open drawer leaves. Muse Code's side panel is always full height, so it ignores this.
   * @default "fit"
   */
  height?: "fit" | "full";
}

/** The files that one of the plugin's views opens. */
export interface FileType {
  /** The `id` of the view that opens them. */
  view: ContributionId;
  /**
   * The file extensions, in the form of HTML's `accept` attribute: `".stl"`.
   * @minItems 1
   * @maxItems 32
   * @uniqueItems true
   */
  extensions: FileExtension[];
}

/**
 * A lowercase file extension with its dot.
 * @pattern ^\.[a-z0-9][a-z0-9+_-]{0,30}$
 */
export type FileExtension = string;

/** A command: a host-only tool of the plugin's server that a person runs from a menu, a key or Quick Launch. */
export interface Command {
  /**
   * The tool that the command calls. Muse Code makes it host-only: the model can't call it, and a view calls it only
   * with a press, in a view that `views.show` opened.
   */
  id: ToolName;
  /** The command's name in menus, Quick Launch and tooltips. */
  title: Title;
  icon?: ImagePath;
  /** When the command can run. */
  enablement?: When;
}

/** The commands each menu shows, by menu. */
export interface Menus {
  /**
   * Quick Launch (⌘K).
   * @maxItems 64
   */
  quickLaunch?: MenuItem[];
  /**
   * The sidebar's Plugins menu.
   * @maxItems 64
   */
  plugins?: MenuItem[];
  /**
   * A thread's header.
   * @maxItems 64
   */
  "thread/header"?: MenuItem[];
  /**
   * A thread row.
   * @maxItems 64
   */
  "thread/context"?: MenuItem[];
  /**
   * The plugin's own tab.
   * @maxItems 64
   */
  "sidePanel/title"?: MenuItem[];
  /**
   * A file in Files.
   * @maxItems 64
   */
  "files/context"?: MenuItem[];
}

/** A menu that shows commands. */
export type MenuId = keyof Menus;

/** One command in a menu. */
export interface MenuItem {
  /** The `id` of one of the plugin's commands. */
  command: ToolName;
  /** When the item shows. */
  when?: When;
  /**
   * The item's group in the menu.
   * @maxLength 128
   */
  group?: string;
}

/** A key that runs one of the plugin's commands. */
export interface Keybinding {
  /** The `id` of one of the plugin's commands. */
  command: ToolName;
  /**
   * An Electron accelerator that includes `CmdOrCtrl` or `Alt`, like `"CmdOrCtrl+Alt+G"`. It never fires in a text
   * field, and the app's and the system's keys always win.
   * @maxLength 64
   * @pattern (^|\+)(CmdOrCtrl|Alt)\+
   */
  key: string;
  /** When the key works. */
  when?: When;
}

/** What the plugin adds to the composer. */
export interface Composer {
  /** A source for `@` mentions. */
  mentions?: Mention;
  /**
   * Commands that a person types in the composer after `/`. Proposed: each app serves them only with
   * `composer.slashCommands@1` in `proposals`, Muse Code in the builds that serve the proposal and the terminal app (TUI)
   * in its plugin preview.
   * @maxItems 64
   */
  slashCommands?: SlashCommand[];
}

/** A source for `@` mentions: Muse Code calls its tool with what the person types after `@`. */
export interface Mention {
  /** The tool that searches. Muse Code makes it host-only: neither the model nor a view can call it. */
  id: ToolName;
  /** The source's name in the `@` menu. */
  title: Title;
}

/**
 * A `/` command: the person types `/` and its name, then any text, and runs it. The app calls the command's tool with
 * that text as `arguments: { text }` (`SlashArguments`). The text blocks of the result go into the person's draft,
 * which only the person sends, and the result's one action runs as a command's does.
 */
export interface SlashCommand {
  /** The tool that the command calls. Muse Code makes it host-only: neither the model nor a view can call it. */
  id: ToolName;
  /**
   * What the person types after `/`: a lowercase letter, then up to 31 lowercase letters, digits or `-`. A command whose
   * name the app or a skill already uses doesn't show, and a name that reads as one of Muse Code's own names refuses the
   * plugin.
   * @pattern ^[a-z][a-z0-9-]{0,31}$
   */
  name: string;
  /** What the command does, for the `/` menu. */
  description: string;
  /** When the command shows in the `/` menu. */
  when?: When;
}

/** One group of the plugin's card in Settings: its heading, then its items in order. */
export interface SettingsGroup {
  /** The group's heading on the card. */
  title: Title;
  /**
   * What the group shows: settings, buttons and views, each one once in the layout.
   * @maxItems 64
   */
  items: SettingsItem[];
}

/** One item of a group on the plugin's card in Settings. */
export type SettingsItem = SettingsField | SettingsButton | SettingsView;

/** One of the plugin's settings, shown with its own field. */
export interface SettingsField {
  /**
   * The setting's key in `settings`.
   * @pattern ^[A-Za-z][A-Za-z0-9_.-]{0,63}$
   */
  setting: string;
}

/**
 * A settings button: a click runs one of the plugin's commands, as a person's run with the trigger `settings` and no
 * thread. It shows only where the plugin gets commands.
 */
export interface SettingsButton {
  /** The `id` of one of the plugin's commands. */
  command: ToolName;
  /** The button's name on the card. */
  title: Title;
}

/** A button that opens one of the plugin's views in a window over Settings. */
export interface SettingsView {
  /** The `id` of one of the plugin's views. The view needs the `modal` placement. */
  view: ContributionId;
  /** The button's name on the card. */
  title: Title;
}

/** A group of the plugin's toasts. */
export interface ToastGroup {
  id: ContributionId;
  /** The group's name, beside its mute switch in Settings. */
  title: Title;
}

/**
 * The value of a `when` key.
 * @maxLength 256
 */
export type WhenValue = boolean | string | number;

/**
 * The origins the plugin's pages may reach. Each page's CSP is its own `_meta.ui.csp` cut down to these lists, so a
 * page never gets more than they allow.
 */
export interface Network {
  /**
   * The origins pages may connect to: `fetch`, WebSocket and the like.
   * @maxItems 64
   * @uniqueItems true
   */
  connect?: ConnectOrigin[];
  /**
   * The origins pages may load scripts, styles, images, fonts and media from. No wildcards: each one runs code.
   * @maxItems 64
   * @uniqueItems true
   */
  resource?: CodeOrigin[];
  /**
   * The origins pages may show in frames, as MCP Apps' `frameDomains`. A frame runs in the page's sandbox, and it and
   * its own frames and workers reach only the origins the page kept, with no cookies.
   * @maxItems 64
   * @uniqueItems true
   */
  frame?: FrameOrigin[];
  /**
   * The origins a page's `<base>` element may name.
   * @maxItems 64
   * @uniqueItems true
   */
  baseUri?: Origin[];
}

/**
 * An origin in lowercase, like `https://api.example.com` or `wss://*.example.com`: `https` or `wss`, or `http` or `ws`
 * on this computer (`localhost` or `127.0.0.1`), with an optional port. A `*.` wildcard covers the subdomains of a
 * domain that isn't a public suffix: `*.example.co.uk`, not `*.co.uk` or `*.github.io`. The person sees an origin on
 * this computer on a line of its own when they allow the plugin.
 * @pattern ^(https|wss|http|ws):\/\/((?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(:\d{1,5})?$
 */
export type Origin = string;

/**
 * An origin that pages connect to: an `Origin`, or `ws://127.0.0.1:*` or `http://127.0.0.1:*` for a server that the
 * plugin runs on this computer and that picks its port when it starts. With `:*`, a page connects only to the port that
 * its own `_meta.ui.csp` names.
 * @pattern ^((https|wss|http|ws):\/\/((?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(:\d{1,5})?|(ws|http):\/\/127\.0\.0\.1:\*)$
 */
export type ConnectOrigin = string;

/**
 * An origin that pages load code from: an `Origin` with no wildcard, like `https://cdn.example.com`. Only some builds
 * of Muse Code take one on this computer, and the public build refuses it.
 * @pattern ^(https|wss|http|ws):\/\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(:\d{1,5})?$
 */
export type CodeOrigin = string;

/**
 * An origin that pages show in frames: `https`, or `http` on this computer (`localhost` or `127.0.0.1`), with no
 * wildcard, like `https://maps.example.com`. Only some builds of Muse Code take one on this computer, and the public
 * build refuses it.
 * @pattern ^(https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?|http:\/\/(?:localhost|127\.0\.0\.1))(:\d{1,5})?$
 */
export type FrameOrigin = string;

/** The skill Muse Code offers to set the plugin up. */
export interface Onboarding {
  /** A skill file, or a skill folder that holds `SKILL.md`, by its path in the plugin folder. */
  skill: string;
}

/**
 * One of the plugin's short status lines, which the plugin sets and clears with the `muse/status` notification and the
 * `status` capability. An app shows it only while the plugin runs, so an item that shows from the app's start needs
 * `start: "atLaunch"`.
 */
export interface StatusItem {
  /** The ID that `muse/status` names. */
  id: ContributionId;
  /** The item's name, before its text: `CI: 2 failed`. Each app shows its first 24 characters. */
  title: Title;
}

/**
 * A hook: at one of the agent's events, the app that runs the plugin's server calls one of its tools, whose answer can
 * add text that the model reads, stop or change a tool call or a prompt, or advise or stop a summary of the
 * conversation. A hook can never approve a tool call. Its event needs its capability: `hooks.session`, `hooks.prompt`,
 * `hooks.tool` or `hooks.compact`. Only a `tool-pre`, `tool-post`, `pre-compact` or `post-compact` hook has a `matcher`.
 * @if {"properties": {"matcher": {"type": "string"}}, "required": ["matcher"]}
 * @then {"properties": {"event": {"type": "string", "enum": ["tool-pre", "tool-post", "pre-compact", "post-compact"]}}}
 */
export interface Hook {
  /** The hook's ID. */
  id: ContributionId;
  event: HookEvent;
  /**
   * Which tool calls or summaries the hook hears, as a matcher of the agent's other hooks reads it: by the tool's name
   * at `tool-pre` and `tool-post`, and by the trigger at `pre-compact` and `post-compact`, where an exact `auto` names
   * `soft` and `hard` and a summary that the person started is `manual`. The input's `automatic` is not a trigger, so a
   * matcher of exactly `automatic` hears no summary. Every call or summary when it is absent. A hook at another event
   * has none.
   */
  matcher?: string;
  /** The tool that the app calls. The app makes it app-only, so the model can't call it. */
  tool: ToolName;
  /**
   * How long the app waits for the tool's answer, in milliseconds, the queue included.
   * @asType integer
   * @minimum 1
   * @maximum 10000
   * @default 2000
   */
  timeoutMs?: number;
  /**
   * Text that the person sees while the hook runs, never the model. The app cleans it, cuts a longer one to 1,000
   * characters, and reads blank text as no status.
   */
  statusMessage?: string;
}

/**
 * When a hook runs: `session-start` when a session starts, `prompt-submit` when the person sends a prompt, `tool-pre`
 * before a tool call, `tool-post` after it, `turn-complete` when a turn ends, `pre-compact` before the conversation is
 * summarized to save space, and `post-compact` after it.
 */
export type HookEvent = "session-start" | "prompt-submit" | "tool-pre" | "tool-post" | "turn-complete" | "pre-compact" | "post-compact";

/**
 * A service's ID, as the manifest's `services` and the broker's allowlist name it: a lowercase ASCII letter, then up to
 * 63 lowercase letters, digits, dots, underscores or hyphens.
 * @pattern ^[a-z][a-z0-9._-]{0,63}$
 */
export type ServiceId = string;

/**
 * `muse/services/call`, from the server, with the capability `services` and the proposal `services@1`, which only some
 * builds of Muse Code serve: one call of a service that the manifest's `services` names and the person approved, made as
 * the person. The plugin holds no credential for it. The app refuses arguments over 64 KiB of JSON and an answer over
 * 1 MiB with the error `tooLarge`, a fifth call in flight with `rateLimited`, and every other failure with
 * `serviceCallFailed`.
 */
export interface ServiceCall {
  service: ServiceId;
  /**
   * The service's method, as the allowlist names it: an ASCII letter, then up to 127 letters, digits, dots,
   * underscores, hyphens or slashes.
   * @pattern ^[A-Za-z][A-Za-z0-9._/-]{0,127}$
   */
  method: string;
  /** The method's arguments, as JSON. The app sends an empty object when they are absent. */
  args?: unknown;
  /**
   * For a service that runs on a connected machine: the machine's `id`, as `muse/notifications/machines/changed` names
   * it. An SSH machine, never this computer.
   * @minLength 1
   * @maxLength 128
   */
  machine?: string;
  /**
   * For a service that runs in a folder of `machine`: the folder, as an absolute path. Needs `machine`.
   * @pattern ^/
   * @maxLength 1024
   */
  cwd?: string;
  /**
   * How long the call may take, in milliseconds: 30,000 when absent.
   * @asType integer
   * @minimum 1000
   * @maximum 60000
   */
  timeoutMs?: number;
  /** MCP's `_meta` of a request: the app reads none of its keys. */
  _meta?: { [key: string]: unknown };
}

/** The answer to `muse/services/call`: the service's answer, as JSON. */
export interface ServiceCallResult {
  result: unknown;
}

/**
 * Why a service call didn't give the service's answer. `NOT_ALLOWED`: the manifest's `services` doesn't name the
 * service, or the allowlist doesn't hold the service or the method. `UNREACHABLE`: the app can't reach the service.
 * `TIMEOUT`: the service didn't answer within the call's `timeoutMs`. `SERVICE_ERROR`: the service answered with an
 * error. `body` holds the service's error as the service sent it, or `{ code, message }` with the app's own message when
 * the error named only a code, such as a command that isn't installed. `NOT_APPROVED`: the person hasn't approved the
 * plugin's services themselves. `UNAVAILABLE_IN_THIS_BUILD`: this build of Muse Code makes no service calls.
 */
export type ServiceCallReason = "NOT_ALLOWED" | "UNREACHABLE" | "TIMEOUT" | "SERVICE_ERROR" | "NOT_APPROVED" | "UNAVAILABLE_IN_THIS_BUILD";

/** One setting: its type, its label in Settings and the rules for its value. */
export type Setting = StringSetting | NumberSetting | BooleanSetting | EnumSetting | SecretSetting;

/** A setting's value: text, a number or a switch's state. A choice's value is its `const`, and a secret's is text. */
export type SettingValue = string | number | boolean;

interface SettingLabel {
  /**
   * The setting's label in Settings. Muse Code refuses a label that reads as one of its own names, such as OK.
   * @minLength 1
   * @maxLength 256
   */
  title: string;
  /** A line under the label. */
  description?: string;
}

/** Text that the person types. */
export interface StringSetting extends SettingLabel {
  type: "string";
  /**
   * @asType integer
   * @minimum 0
   */
  minLength?: number;
  /**
   * @asType integer
   * @minimum 0
   */
  maxLength?: number;
  /** The form the text must have. */
  format?: "email" | "uri" | "date" | "date-time";
  default?: string;
}

/** A number that the person types. */
export interface NumberSetting extends SettingLabel {
  /** `integer` takes whole numbers only. */
  type: "number" | "integer";
  minimum?: number;
  maximum?: number;
  default?: number;
}

/** A switch. */
export interface BooleanSetting extends SettingLabel {
  type: "boolean";
  default?: boolean;
}

/** One choice from a list. */
export interface EnumSetting extends SettingLabel {
  type: "string";
  /**
   * The choices, each a value and its label.
   * @minItems 1
   */
  oneOf: EnumChoice[];
  /** The `const` of one of the choices. */
  default?: string;
}

/** A choice: the value the plugin gets, and the label the person sees. */
export interface EnumChoice {
  const: string;
  /**
   * The choice's label in Settings. Muse Code refuses a label that reads as one of its own names, such as Cancel.
   * @minLength 1
   * @maxLength 256
   */
  title: string;
}

/**
 * A secret, like an API key: a string that the person types in Settings and never sees again. It is encrypted by the
 * app, and Muse Code sends it to this plugin's server only, with the `secrets` capability. It has at most 8,192
 * characters, and no `default`.
 */
export interface SecretSetting extends SettingLabel {
  type: "string";
  /** Marks the setting as a secret: JSON Schema's `writeOnly` annotation. */
  writeOnly: true;
}

/** What Muse Code puts in the `_meta` of the `tools/call` that runs one of the plugin's commands. */
export interface CommandMeta {
  /** How the person ran the command, and what it runs on. */
  "muse/command": CommandRun;
}

/**
 * How a person ran a command, and what it runs on. It never holds what a thread says, and it holds what the person typed
 * only in the `args` of a `/` command.
 */
export interface CommandRun {
  trigger: CommandTrigger;
  /** The command's thread, when it has one. */
  thread?: CommandThread;
  /** What the menu item is on: the file of a `files/context` item. */
  target?: CommandTarget;
  /**
   * The arguments of the toast action that ran the command, or `{ text }` when the person ran it as a `/` command in the
   * composer: `text` is what they typed after the command's name, as `SlashArguments.text` says, so a dropped or pasted
   * file path comes in double quotes. Menus and keys never send them.
   */
  args?: { [key: string]: unknown };
}

/**
 * The menu that the person picked the command in, `key` for its keybinding, `toast` for a toast action, `settings` for a
 * button on the plugin's card in Settings, or `button` when a view that an action of the plugin showed (`views.show`)
 * called the command right after the person clicked in it or pressed Enter or Space in it.
 */
export type CommandTrigger = MenuId | "key" | "toast" | "settings" | "button";

/**
 * The command's thread: the thread whose header or row the menu is on, else the active thread. Commands show on the
 * threads of connected machines too, unless the manifest sets `connectedMachines` to `false`.
 */
export interface CommandThread {
  /**
   * The plugin's own ID for the thread. It stays the same for this plugin until the person removes the plugin or adds it
   * again from another folder. Another plugin gets another ID for the same thread. It is never the thread's title, a
   * path or the thread's session ID.
   */
  id: string;
  /**
   * The thread's project folder: an absolute path on this computer, and `ssh://<machine>/<path>` on a connected machine,
   * with the machine's ID and each part of the path percent-encoded. Only a plugin with the `workspace.projects`
   * capability gets it.
   */
  project?: string;
}

/** What a menu item is on. */
export type CommandTarget = FileTarget;

/** A file in Files, for a `files/context` item. */
export interface FileTarget {
  kind: "file";
  /** The project folder that holds the file, in the form of `CommandThread.project`. */
  folder: string;
  /** The file's path in `folder`, with `/` between its parts. */
  path: string;
}

/**
 * The arguments of each call of a `/` command's tool (`composer.slashCommands`), by the member that names the tool. With
 * the proposal `composer.slashCommands@1`.
 */
export interface SlashCalls {
  "composer.slashCommands"?: SlashArguments;
}

/**
 * What a `/` command's tool gets as its `arguments`, when the person runs the command in the composer. As compact JSON,
 * `arguments` takes at most 1,024 UTF-16 code units: with more, the app runs nothing and keeps the draft. The call has no
 * `_meta["muse/command"]`. Its call context (`muse/call`) names the caller `host`, and the composer's thread as a
 * command's call names its thread. The text blocks of the result go into the person's draft, joined by a blank line,
 * and the result may carry one action, as a command's result may.
 */
export interface SlashArguments {
  /**
   * What the person typed after the command's name and the white space after it. It may be empty, and it may hold line
   * breaks. In the terminal app (TUI), a file that the person drops onto the terminal, or the path of an existing file
   * that they paste, comes as its path in double quotes, as the draft shows it: `"/home/me/my notes.txt"`. A path that
   * holds a double quote comes bare, and an image or a video that the app attaches is not in the text.
   */
  text: string;
}

/**
 * What the app sends in its client capabilities as `extensions["muse/plugin"]`, only in `initialize`: the app's facts,
 * never state. Each granted state comes in its own push, the first right after the app's `notifications/initialized`.
 * The server turns the extension on by echoing it. A server that answers only `server/discover` gets no offer.
 */
export interface MusePluginSettings {
  /** The plugin API version that the app serves, `MAJOR.MINOR`. */
  api: string;
  /** The app that offers the extension. */
  surface: Surface;
  /** What the app serves in this build, by name. */
  supported: Supported;
  /** The language that the app shows, as a BCP 47 tag such as `en` or `pt-BR`. */
  locale: string;
}

/** `desktop` is Muse Code. `tui` is the Muse terminal app. */
export type Surface = "desktop" | "tui";

/**
 * What the app serves in this build, by name, so that one plugin can work in both apps. The lists are the same for each
 * plugin, and they don't change while the plugin runs. A plugin still gets a capability or a Proposed member only when
 * its manifest asks for it.
 */
export interface Supported {
  /** The view placements where the app shows a plugin's views. The terminal app (TUI) lists its own. */
  placements: (Placement | TuiPlacement)[];
  /**
   * The tree elements that the app draws: element types such as `Box`, and each element type or prop that a later
   * version adds, with its version, such as `Meter@1` or `List.items.kind@1`. Muse Code draws them in a view's page.
   */
  elements: string[];
  /** The capabilities that the app grants to a plugin whose manifest declares them. */
  capabilities: Capability[];
  /** The proposals that the app accepts, each a Proposed member's at its revision, such as `secrets.own@1`. */
  proposals: Proposal[];
}

/**
 * What the server sends in its own `initialize` result as `capabilities.extensions["muse/plugin"]`, to turn the extension
 * on. Without it, the connection is core MCP only: the app pushes nothing and acts on no `muse/` notification, and a
 * manifest that declares Muse features (a capability, a command, a menu item, a key, a setting, a toast group or a `when`
 * default) fails its start. The app turns the extension on when it reads the echo, so send `muse/` notifications only
 * after the app's `notifications/initialized`: one sent beside the echo can come too early. The SDK's `host.ready`
 * resolves at that notice.
 */
export interface MusePluginEcho {
  /**
   * The plugin API versions that the server works with, as `^MAJOR.MINOR`, like the manifest's `extensions["ai.meta.dev"].api`.
   * The app fails the start when it can't serve them.
   */
  api: string;
}

/** A project folder that the app has open: on this computer, or on a connected machine. */
export interface Project {
  /**
   * The folder as a URI, each part of the path percent-encoded: `file://` on this computer, and `ssh://<machine>/<path>`
   * on a connected machine, where `<machine>` is the machine's `id`, as in `Machine`.
   */
  uri: string;
  /** The folder's name: the last part of its path. */
  name: string;
}

/**
 * `muse/notifications/workspace/projects-changed`, from the app, with the `workspace.projects` capability: the whole
 * list of open project folders, once right after the app's `notifications/initialized` and after each change. They are
 * the folders of the threads that the app shows on this computer, at most 4.
 */
export interface ProjectsChanged {
  projects: Project[];
}

/**
 * What the app adds to the `_meta` of a `tools/call` beside MCP's own keys: the project with the `workspace.projects`
 * capability, and the call context. A key that the call doesn't have is absent.
 */
export interface CallMeta {
  /**
   * The project folder that the call comes from: a model's call, its thread's folder on this computer; a call from a
   * view beside a thread, that thread's folder, also on a connected machine. A plugin whose manifest sets
   * `connectedMachines` to `false` gets no folder of a connected machine. A call from anywhere else has none.
   */
  "muse/project"?: Project;
  /** Who called, the call's thread, and whether the call's result may carry an action. */
  "muse/call"?: CallContext;
}

/**
 * The call context, `_meta["muse/call"]`, on each `tools/call` that the app sends a user plugin while its server has
 * the extension on. The app writes it, so a view can't name its own.
 */
export interface CallContext {
  caller: Caller;
  /**
   * The call's thread: a command's thread, the thread of the composer where the person ran a `/` command, or the thread
   * that the view shows beside, also on a connected machine, or a model's session on this computer. A plugin whose
   * manifest sets `connectedMachines` to `false` gets no thread of a connected machine. None for a toast's action, a
   * settings button, a press in a view, a mention search, a global view, a side-panel tab and a window over Settings.
   */
  thread?: CallThread;
  /**
   * `true` only when the result may carry one action in `_meta["muse/actions"]`: a command or a `/` command that the
   * person ran, a settings button, a toast's action that the person picked, and a view's call right after the person's
   * click or key in it. Each other call says `false`, and the app drops the action of its result.
   */
  actions: boolean;
}

/**
 * Who made the call: `model` for a model's call, `view` for a call from one of the plugin's views, and `host` for the
 * app's own call, such as a command, a `/` command, a mention search or the call that opens a view.
 */
export type Caller = "model" | "view" | "host";

/** A call's thread. */
export interface CallThread {
  /**
   * The plugin's own ID for the thread, the same as a command's `thread.id`. It stays the same for this plugin until the
   * person removes the plugin or adds it again from another folder. It is never the thread's title, a path or the
   * thread's session ID.
   */
  id: string;
}

/** A machine that the app knows: this computer, or a machine that it reaches over SSH. */
export interface Machine {
  /**
   * The app's own ID for the machine, which stays the same while the machine is saved. `machines.reconnect` names it.
   * @maxLength 128
   */
  id: string;
  /**
   * The machine's name, as the app shows it.
   * @maxLength 128
   */
  name: string;
  /** `local` for this computer, `ssh` for a machine that the app reaches over SSH. */
  kind: "local" | "ssh";
  /** Whether the app is connected to the machine's Muse now: `connected`, `connecting` (or reconnecting), or `disconnected`. */
  state: "connected" | "connecting" | "disconnected";
}

/**
 * `muse/notifications/machines/changed`, from the app, with the `machines.read` capability: the whole list of machines,
 * once right after the app's `notifications/initialized` and after each change of a machine's name, kind or state, or of
 * the list. At most 64.
 */
export interface MachinesChanged {
  machines: Machine[];
}

/**
 * `muse/notifications/settings/changed`, from the app, with the `settings` or `secrets` capability: the values of the
 * plugin's settings, once right after the app's `notifications/initialized` and after each change that the person makes
 * in Settings. Only the person changes them.
 */
export interface SettingsChanged {
  /**
   * Each setting's value, by its key in `contributes.settings`: the saved value, else the setting's `default`. A setting
   * with neither is absent. A `secret` setting's value is here only with the `secrets` capability.
   */
  values: Record<string, SettingValue>;
}

/**
 * `muse/badge`, from the server: a count on the plugin's own rows in the app, which are its pinned item in the sidebar
 * and its rows in the Plugins menus. The app never answers it. A count of 0 removes the badge.
 */
export interface Badge {
  /**
   * A whole number from 0. A row shows up to 99, and `99+` above that.
   * @asType integer
   * @minimum 0
   */
  count: number;
}

/**
 * `muse/toast`, from the server, with the `toasts` capability: a toast in the app's window. Its first line is the
 * plugin's name. It shows for 30 s, and the app never answers it. A plugin has at most one toast on screen, and at most
 * 5 in any 60 s: the app drops the rest.
 */
export interface Toast {
  /**
   * What the toast says.
   * @minLength 1
   * @maxLength 1024
   */
  text: string;
  /** `info` when it is absent. An `error` toast has the error tint. */
  tone?: "info" | "error";
  /** The `id` of one of the manifest's `contributes.toastGroups`. */
  group?: string;
  /**
   * The toast's button. Picking it runs a command of the plugin as a call that the person started.
   * @maxItems 1
   */
  actions?: ToastAction[];
  /**
   * `true` also posts the toast as an OS notification under the plugin's name, while none of Muse Code's windows has
   * the focus, unless the person turned OS notifications off on the plugin's card or turned Muse Code's notifications
   * off. It is still one toast of the 5 in any 60 s, and the toast still shows in the app's window.
   */
  os?: boolean;
}

/** A toast's button, which runs one of the plugin's commands. The plugin needs to get commands. */
export interface ToastAction {
  /**
   * The button's words. Muse Code drops a toast whose label reads as one of its own names, such as Allow.
   * @minLength 1
   * @maxLength 64
   */
  label: string;
  /** The `id` of one of the manifest's `contributes.commands`. */
  command: string;
  /** What the command gets as `_meta["muse/command"].args`: a JSON object of at most 1,024 characters. */
  args?: { [key: string]: unknown };
}

/**
 * `muse/progress`, from the server: progress of the plugin's own work. The app shows the latest note, the plugin's calls'
 * included, on the plugin's own surfaces: its views' titles, its rows in the Plugins menus and its Settings card. The app
 * never answers it. A plugin has at most 16 items at a time.
 */
export interface ProgressNote {
  /**
   * The item's ID, which the plugin picks.
   * @pattern ^[A-Za-z0-9_.-]{1,128}$
   */
  id: string;
  /** `begin` starts the item, or starts it again. `report` changes it. `end` ends it. */
  kind: "begin" | "report" | "end";
  /** Words for a person, after the percent. The app shows at most 1,000 characters. */
  message?: string;
  /** How far the work is. With `total` above 0, the app shows the percent. */
  progress?: number;
  total?: number;
  /** On `begin`: the person may cancel the item on the plugin's Settings card. */
  cancellable?: boolean;
}

/**
 * `muse/notifications/progress/cancelled`, from the app: the person cancelled one of the plugin's progress items. It goes
 * once for each item. The item shows until the plugin ends it.
 */
export interface ProgressCancelled {
  /** The item's ID. */
  id: string;
}

/**
 * `muse/plugin/shutdown`, from the app: a request that asks the server to finish its work. Muse Code Desktop sends it
 * only on Windows, at a stop, to a server that turned the extension on, because its stop there ends the server's whole
 * process tree. The server runs its stop work and answers `{}` when that work settles. It doesn't exit: the app ends the
 * process. The app waits up to 2 s for the answer, an error or the server's exit. The SDK runs `deactivate` for it.
 */
export interface Shutdown {}

/**
 * `muse/notifications/sessions/thread-started`, from the app, with the `sessions.start` capability: a
 * `sessions.startThread` of the plugin's that had a `ref` started its thread. The app sends it only to the run of the
 * plugin that sent the action.
 */
export interface ThreadStarted {
  /** The new thread, by the plugin's own ID for it, which `sessions.openThread` takes. */
  thread: CallThread;
  /** The action's `ref`, so the plugin knows which of its starts this is. */
  ref: ThreadRef;
}

/**
 * `muse/notifications/sessions/thread-not-found`, from the app, with the `sessions.start` capability: a
 * `sessions.openThread` of the plugin's named a thread that the window doesn't have, for example one that the person
 * deleted, so the window opened nothing. The app sends it only to the run of the plugin that sent the action. The
 * plugin can forget the ID and start a new thread at the person's next call.
 */
export interface ThreadNotFound {
  /** The thread that the action named, by the plugin's own ID for it. */
  thread: CallThread;
}

/**
 * `muse/threads/mark`, from the server, with the `sessions.mark` capability (the proposal `sessions.mark@1`): changes
 * how a thread that the plugin started shows in the person's thread list, with no person's act. It names the thread
 * and at least one mark; a mark that it doesn't name stays as it is. The app never answers it. It changes only the list:
 * it sends nothing to Muse and starts nothing. The app refuses a mark that the person set or changed on that thread, a
 * thread that the plugin didn't start, and more than 60 marks from the plugin in any 60 s.
 * @minProperties 2
 */
export interface SessionMark {
  /**
   * The thread, by the plugin's own ID for it: `muse/notifications/sessions/thread-started` gives it for a start with a
   * `ref`, and a command's call names it in `thread.id`.
   * @minLength 1
   * @maxLength 128
   */
  thread: string;
  /**
   * The label on the thread's row, as `sessions.startThread`'s `marks` set it: one line, with at least one character
   * that isn't white space. `null` removes it.
   * @minLength 1
   * @maxLength 32
   * @pattern ^[^\r\n\u2028\u2029]*$
   */
  label?: string | null;
  /**
   * The thread's group, a section of the list headed "{plugin}: {group}": one line, with at least one character that
   * isn't white space. A plugin has at most 16 groups among its threads. `null` takes the thread out of its group.
   * @minLength 1
   * @maxLength 48
   * @pattern ^[^\r\n\u2028\u2029]*$
   */
  group?: string | null;
  /** True pins the thread at the top of the list, and false unpins it. */
  pinned?: boolean;
  /**
   * True archives the thread: it leaves the list for Settings ▸ Archive, its pin goes, and a notice that names the
   * plugin offers Undo. False brings it back to the list.
   */
  archived?: boolean;
}

/**
 * `muse/notifications/views/instance-ended`, from the app: one of the plugin's side-panel tabs ended, because the
 * person closed it or its list went. The app sends it only while the server runs.
 */
export interface InstanceEnded {
  /**
   * The tab's `instance`, as its view read it in the host context field `muse/placement`.
   * @minLength 1
   * @maxLength 64
   */
  instance: string;
}

/** What Muse Code reads in a tool result's `_meta`. */
export interface ResultMeta {
  /**
   * One thing for the app to do for the person who started the call. The app does it only for a call that a person
   * started (a settings button, a command, a `/` command, a call from a view they opened, or a view's call to a command
   * right after they pressed in it), and only when the plugin's capabilities allow it. It never does it for a model's
   * call, a mention search, a settings read or a view that the model or an app opened.
   * @minItems 1
   * @maxItems 1
   */
  "muse/actions"?: Action[];
  /**
   * A view's state now, in the result of a call of the view's tool without `muse/view` and without `muse/element`.
   */
  "muse/viewState"?: ViewStateMeta;
}

/** An action in a tool result. */
export type Action = ShowView | NewThread | StartThread | OpenThread | OpenInBrowser | OpenFile | ReconnectMachine;

/**
 * Shows one of the plugin's own `global`, `thread`, `sidePanel` or `overlay` views: beside the thread of the view or
 * command that made the call when the view has the `thread` placement, else in the center of the window. A `sidePanel`
 * view shows as a tab in the side panel of the tab that made the call, else of that thread, and with no such side panel
 * it doesn't show. An `overlay` view shows as an item over the window. A view that is already open doesn't open again.
 * A `global`, `thread` or `sidePanel` view then gets the focus. An `overlay` item comes to the front, without the keys.
 * A view that this action opens can't send messages, and its call carries an action only when it calls one of the
 * plugin's commands within 5 seconds after the person clicks in it or presses Enter or Space in it. An overlay item's
 * view is the exception. The window opens it as a view that the person opened, as it opens each overlay item. So a call
 * from it that passes the view test carries an action. It can send a message to the selected thread right after the
 * person clicks in it, and never starts a thread. Needs the `views.show` capability.
 */
export interface ShowView {
  type: "views.show";
  /**
   * The view's ID.
   * @maxLength 128
   */
  view: string;
  /**
   * For a `sidePanel` view: show the view's tab that claims `key`, else a new tab claimed for it, as
   * `muse/views/claim` claims. The tab shows the plugin's name and `title`. For an `overlay` view: show the item that
   * claims `key`, else a new item, whose open call gets `{ "claim": { key, title } }` as its arguments.
   */
  claim?: ViewClaim;
}

/** A side-panel tab's or an overlay item's claim. */
export interface ViewClaim {
  /**
   * What the tab or the item shows, such as a note's ID.
   * @minLength 1
   * @maxLength 256
   */
  key: string;
  /**
   * The tab's or the item's title, on one line.
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\r\n]*$
   */
  title: string;
}

/**
 * Opens New Thread, with nothing sent, in `project` when the action names one, else in the project of the call's thread
 * or file on this computer: a command's thread, the file of a command in the Files menu, or the thread beside the view
 * that made the call. Without `project`, a call with none, such as a toast's action, a press in a view or a global
 * view's call, opens nothing. Needs the `sessions.start` capability.
 */
export interface NewThread {
  type: "sessions.newThread";
  project?: ThreadProject;
}

/**
 * The folder to open the thread in, as a folder URI: a `file://` folder is on this computer, and an `ssh://` folder is
 * on a connected machine, which also needs the `sessions.startRemote` capability, and the manifest must not set
 * `connectedMachines` to `false`. Any folder on those machines works. `workspace.projects`, `muse/project` and a
 * command's thread name the folders that are open in Muse Code. A started thread in a folder outside the person's
 * Projects asks the person first, and a folder that doesn't exist yet is created when its thread starts. A machine that
 * Muse Code doesn't connect to, or a folder that the plugin may not use, starts nothing.
 * @minLength 1
 * @maxLength 4096
 */
export type ThreadProject = string;

/**
 * Starts a thread with `prompt` as its first message, in the project that `sessions.newThread` uses, `project` when it
 * names one. The thread shows in the sidebar and doesn't take the focus, unless `open` is true. Its first message shows
 * the plugin's name, and Muse Code tells the person that the plugin started it. Needs the `sessions.start` capability.
 */
export interface StartThread {
  type: "sessions.startThread";
  /**
   * The first message: at most 8 KiB as UTF-8, with at least one character that isn't white space.
   * @minLength 1
   * @maxLength 8192
   */
  prompt: string;
  project?: ThreadProject;
  /**
   * True opens the new thread in the window's active chat and gives it the focus, with no "started a thread"
   * notification. Only for a call that a person started; Muse Code never does it for another call.
   */
  open?: boolean;
  /**
   * One short line that the chat shows for the first message, as "From {plugin}: {display}", in place of the whole
   * prompt. The model still gets the whole prompt, and the person can always open "Show full message" to read it.
   * Without it, the chat shows the whole prompt.
   * @minLength 1
   * @maxLength 200
   * @pattern ^[^\r\n\u2028\u2029]*$
   */
  display?: string;
  /**
   * The thread's name, on one line, such as "SAGE: my-project". The sidebar, the header and every other place that
   * names the thread show it in place of the first prompt, as if the person had renamed the thread. The person can
   * rename the thread later. Without it, the thread is named as any new thread is.
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\r\n\u2028\u2029]*$
   */
  name?: string;
  /**
   * The plugin's context for the model: instructions or data, at most 32 KiB as UTF-8, with at least one character that
   * isn't white space. The model reads it after the prompt, marked as the plugin's context, not as the person's words.
   * The chat shows one line for the first message, `display` or else the prompt's first line, and keeps the prompt and
   * this context behind "Show full message", where the person can always read them. So it must hold nothing that the
   * person may not read. It grants nothing: no approval, model or permission changes.
   * @minLength 1
   * @maxLength 32768
   */
  context?: string;
  /** How the new thread shows in the person's thread list: its label, group and pin (`sessions.mark`). */
  marks?: ThreadMarks;
  ref?: ThreadRef;
  sidePanel?: ThreadSidePanel;
}

/**
 * The plugin's side-panel page for a thread that it starts. The first time in each run of Muse Code that the person
 * opens the thread, its side panel shows the view's tab at `path`, without taking the focus. A tab that the person
 * closes stays closed until Muse Code runs again, and a plugin that is turned off or stopped shows no tab. The view
 * reads the page in the host context field `muse/deepLink`, as it does for a plugin link.
 */
export interface ThreadSidePanel {
  /**
   * The `id` of one of the plugin's own views with the `sidePanel` placement. Any other view refuses the action, and no
   * thread starts.
   * @minLength 1
   * @maxLength 128
   */
  view: string;
  /**
   * The page inside the view, as a plugin link's `path` names it: it starts with `/` and has no `#`. Without it, the page
   * is `/`.
   * @minLength 1
   * @maxLength 2048
   * @pattern ^/[^#]*$
   */
  path?: string;
}

/**
 * How the new thread shows in the person's thread list: a label on its row, a group that is a section of its own, and a
 * pin. Needs the `sessions.mark` capability, with the proposal `sessions.mark@1`. Without it, the thread starts with no
 * marks. The person can remove each mark, and after that the plugin can't set that mark on that thread again.
 * @minProperties 1
 */
export interface ThreadMarks {
  /**
   * A short label on the thread's row, such as the plugin's product name. One line, with at least one character that
   * isn't white space.
   * @minLength 1
   * @maxLength 32
   * @pattern ^[^\r\n\u2028\u2029]*$
   */
  label?: string;
  /**
   * The group: the thread shows in a section of the list headed "{plugin}: {group}", with the plugin's other threads
   * of that group, such as one project's threads. One line, with at least one character that isn't white space. A
   * plugin has at most 16 groups among its threads.
   * @minLength 1
   * @maxLength 48
   * @pattern ^[^\r\n\u2028\u2029]*$
   */
  group?: string;
  /** True pins the thread at the top of the list. */
  pinned?: boolean;
}

/**
 * The plugin's own label for a start, such as a project's ID. Once the thread starts, Muse Code sends the plugin
 * `muse/notifications/sessions/thread-started` with this label and its own ID for the new thread. A start without it
 * sends no such push.
 * @minLength 1
 * @maxLength 128
 */
export type ThreadRef = string;

/**
 * Opens one of the person's threads in the window's active chat and gives it the focus, as a click on its row in the
 * sidebar does: the thread whose ID is `thread`. Only for a call that a person started. A thread that Muse Code can't
 * find opens nothing, and Muse Code tells the person so. Needs the `sessions.start` capability.
 */
export interface OpenThread {
  type: "sessions.openThread";
  /**
   * The plugin's own ID for the thread, as `muse/notifications/sessions/thread-started` or a command's `thread.id` gives
   * it.
   * @minLength 1
   * @maxLength 128
   */
  thread: string;
}

/**
 * Opens a page in a new tab of Muse Code's browser, in the side panel of the thread that the call came from, when the
 * window shows that thread: a command's thread, or the thread that the calling view shows beside. A call with no such
 * thread opens the page in the person's web browser instead, as for a settings button, a toast's action, a press in a
 * view or a global view's call. The tab is named for the plugin and has the person's sign-ins in Muse Code's browser.
 * It never replaces a tab that is already open, and the plugin learns nothing about it. Needs the `env.browser`
 * capability.
 */
export interface OpenInBrowser {
  type: "env.openInBrowser";
  /**
   * The page: an `https:` or `http:` URL that names no address on this computer or its local network.
   * @maxLength 8192
   */
  url: string;
}

/**
 * Shows a file in one of the project folders open on this computer: in the viewer of a running plugin that opens its
 * type, else in the Files tab when Files is on and the file is in the shown thread's folder, else in the person's
 * editor when the editor's app is there. Otherwise the app refuses the action and says why. The app never runs
 * the file, never shows it in the Finder and never opens it with the system's default app. A viewer that it opens can't
 * send messages, and its calls carry no action. Needs the `workspace.open` capability.
 */
export interface OpenFile {
  type: "workspace.openFile";
  /**
   * The project folder: the `uri` of a project in `muse/notifications/workspace/projects-changed`.
   * @maxLength 4096
   */
  folder: string;
  /**
   * The file inside the folder, as a relative path with `/` between its parts and no `..` part. The file's real path,
   * with each link followed, must be inside the folder's.
   * @maxLength 4096
   */
  path: string;
}

/**
 * Reconnects a machine whose connection failed or closed, as its Retry does. It never asks for a passkey, so a machine
 * that needs one stays as it is. At most once a minute for each machine. Needs the `machines.reconnect` capability.
 */
export interface ReconnectMachine {
  type: "machines.reconnect";
  /**
   * The machine's `id`, from `muse/notifications/machines/changed`: an SSH machine, never this computer.
   * @maxLength 128
   */
  machine: string;
}

/**
 * A request's result when it has nothing to say: a view's bridge request's, a server request's, or the server's answer to
 * the app's request. An empty object.
 */
export interface Done {}

/** `muse/env/copy-text`: copies text, with the `env.clipboard` capability, right after the person's click or key in the view. */
export interface CopyText {
  /**
   * The text. Muse Code refuses a text of more than 64 KiB with `tooLarge` (-31801).
   * @maxLength 65536
   */
  text: string;
}

/** A PNG picture, as base64: at most 24 MiB once decoded. */
export interface PngImage {
  mimeType: "image/png";
  /**
   * The picture's bytes, as base64. Muse Code refuses more than 24 MiB of bytes with `tooLarge` (-31801).
   * @minLength 1
   * @maxLength 33554432
   */
  data: string;
}

/** `muse/env/copy-image`: copies a PNG, with the `env.clipboard` capability, right after the person's click or key in the view. */
export interface CopyImage extends PngImage {}

/** `muse/composer/attach`: attaches a PNG to the person's draft, while the view has the focus. */
export interface AttachImage extends PngImage {
  /**
   * The picture's name in the draft, with no `/`.
   * @minLength 1
   * @maxLength 256
   * @pattern ^[^/]*$
   */
  name: string;
}

/** `muse/views/get-state` for the view's own state, which Muse Code keeps for the view's place. */
export interface GetViewState {
  scope: "view";
}

/**
 * `muse/views/get-state` for the plugin's record for a folder, which the plugin's views on that folder share. A user
 * plugin's view gets -32601: Muse Code keeps folder records only for its own built-in views.
 */
export interface GetFolderState {
  scope: "folder";
  /** The folder, as a URI. Without it, the request names the record for no folder. */
  folder?: string;
}

/** `muse/views/get-state`: the view's own state, or the plugin's record for a folder. */
export type GetState = GetViewState | GetFolderState;

/** The answer to `muse/views/get-state` for the view's own state. */
export interface ViewState {
  /** The state that the view last kept, from before a hide, a reload or a new frame. Null when it kept none. */
  state: unknown;
}

/** A folder record: keyed JSON values, and its generation. */
export interface FolderRecord {
  /** Each value, by its key. */
  values: { [key: string]: unknown };
  /**
   * The record's generation. A higher one means that Muse Code reset the record or dropped part of it, so the view
   * drops what it built from a lower generation.
   * @asType integer
   * @minimum 0
   */
  generation: number;
}

/** The answer to `muse/views/get-state`. */
export type StateAnswer = ViewState | FolderRecord;

/** `muse/views/set-state` for the view's own state. */
export interface SetViewState {
  scope: "view";
  /** The state to keep: any JSON value of at most 64 KiB as JSON text. Null forgets it. */
  state: unknown;
}

/** `muse/views/set-state` for the plugin's record for a folder. A user plugin's view gets -32601. */
export interface SetFolderState {
  scope: "folder";
  /** The folder, as a URI. Without it, the request names the record for no folder. */
  folder?: string;
  /**
   * The keys to write, each 1 to 1,024 characters, with a JSON value of at most 8 MiB as JSON text. Null drops the key.
   * One request carries at most 16 MiB, and a record holds at most 4,096 keys.
   */
  values: { [key: string]: unknown };
}

/** `muse/views/set-state`: keeps the view's own state, or writes keys into the plugin's record for a folder. */
export type SetState = SetViewState | SetFolderState;

/**
 * `muse/notifications/views/state-changed`, from Muse Code: another of the plugin's views, or Muse Code's own rules,
 * changed a folder record that this view read or wrote. The view that wrote the change never gets it.
 */
export interface FolderStateChanged {
  scope: "folder";
  /** The folder, as a URI. None names the record for no folder. */
  folder?: string;
  /** The keys that changed, each with its new value. Null: the key was dropped. */
  values: { [key: string]: unknown };
  /**
   * The record's generation after the change.
   * @asType integer
   * @minimum 0
   */
  generation: number;
}

/**
 * `muse/views/claim`, from a side-panel tab: claims a key for the tab, with a title. Within one side panel, one tab
 * holds a key. The `views.show` action takes the same claim.
 */
export interface ClaimTab extends ViewClaim {}

/** The answer to `muse/views/claim`. */
export interface ClaimAnswer {
  /** False when another tab of the view holds the key. That tab then comes to the front. */
  claimed: boolean;
}

/**
 * `muse/views/hold`, from a side-panel tab: keeps the tab's frame while the tab hides, until it sends `false`. Muse Code
 * never answers it, and it keeps at most two of a plugin's frames.
 */
export interface HoldFrame {
  hold: boolean;
}

/**
 * The host context field `muse/placement`: where the view shows, and whether it is on screen. Muse Code sends it in its
 * answer to `ui/initialize`, and whole again in a `ui/notifications/host-context-changed` when a field changes. A
 * side-panel tab and an overlay item also get their own facts in it.
 */
export type ViewPlacement = PlacementFacts | SidePanelPlacement | OverlayPlacement;

/** Where a view shows, and whether it is on screen. */
export interface PlacementFacts {
  /** The view's placement, `tui.band` for a band view, which Muse Code draws from its tree, or `file` for a file viewer. */
  type: Placement | "tui.band" | "file";
  /** True while the person can see the view: its place shows it, and the app's window shows it. */
  visible: boolean;
}

/** A side-panel tab's `muse/placement`: where it shows, and the tab's own facts. */
export interface SidePanelPlacement extends PlacementFacts {
  type: "sidePanel";
  /**
   * The folder of the tab's list: one on this computer, or one on a connected machine when the tab lists `ssh` in its
   * `sidePanel.schemes` and its plugin reaches connected machines. Null for any other folder, or none.
   */
  folder: Project | null;
  /** The tab is in front of its list, and the side panel shows that list. */
  shown: boolean;
  /** The app's window has the focus. */
  focused: boolean;
  /**
   * The tab's ID. It stays the same for the tab's life: across a hide, a new frame and a restart of the plugin. The
   * server's `muse/notifications/views/instance-ended` names it when the tab ends.
   * @minLength 1
   * @maxLength 64
   */
  instance: string;
  /** The key and the title that the tab claimed, with `muse/views/claim` or the `claim` of `views.show`. Null with no claim. */
  claimed: ViewClaim | null;
}

/** An overlay item's `muse/placement`: where it shows, and the item's claim. */
export interface OverlayPlacement extends PlacementFacts {
  type: "overlay";
  /** The key and the title that the item was opened for, with the `claim` of `views.show`. Null for the view's first item. */
  claimed: ViewClaim | null;
}

/**
 * The host context field `muse/modelContext`: the model context that the view gave with `ui/update-model-context` and
 * that no message has carried yet, less each block that the person removed from the composer. Null when there is none.
 * Muse Code sends it in its answer to `ui/initialize`, and again in a `ui/notifications/host-context-changed` after each
 * change that the view didn't make itself: the person's removal of a block, a send that carried the context, or an
 * update from another copy of the same view in a reply.
 */
export type ModelContext = ModelContextState | null;

/** A view's model context that waits for the person's next send. */
export interface ModelContextState {
  /**
   * The ID of the context's last change. Each update and each removal of a block gives a new one.
   * @minLength 1
   */
  updateId: string;
  /**
   * The content blocks that the view gave, less each one that the person removed. The composer shows each one as an
   * attachment, a block whose `annotations.audience` leaves out `user` included. Empty once the person removed the last
   * block while `structuredContent` stays.
   * @maxItems 32
   */
  content?: ContextBlock[];
  /** The view's structured context, which the model gets as JSON text. */
  structuredContent?: Record<string, unknown>;
}

/** An MCP content block, as the view gave it. */
export interface ContextBlock {
  type: "text" | "image" | "resource_link" | "resource";
  [field: string]: unknown;
}

/**
 * The `_meta` key `muse/modelContext` of Muse Code's answer to a view's `ui/update-model-context`: the update's ID. The
 * host context field `muse/modelContext` carries the same ID until the next change.
 */
export interface ModelContextUpdate {
  /**
   * The ID that the update gave the view's model context.
   * @minLength 1
   */
  updateId: string;
}

/**
 * The host context field `muse/viewKeys`: whether the person's view-keys switch for the plugin is on. It is on until
 * the person turns it off. Muse Code sends it to each of the plugin's views in its answer to `ui/initialize`, and again
 * in a `ui/notifications/host-context-changed` each time the person turns the switch. A view binds its view keys only
 * while it is true.
 */
export type ViewKeys = boolean;

/**
 * The host context field `muse/deepLink`: the page that a plugin link opened the view on. A global view or a side-panel
 * view gets it, in its answer to `ui/initialize` when a link opened it, and in a `ui/notifications/host-context-changed`
 * when a later link names another page of the open view.
 */
export interface DeepLink {
  /**
   * The page inside the view, query included: it starts with `/` and has no fragment.
   * @pattern ^/[^#]*$
   */
  url: string;
}

/** `muse/resources/write` from a file viewer: saves the opened file, as text or as base64 bytes. */
export type ResourceWrite = WriteText | WriteBlob;

interface WriteBase {
  /**
   * The opened file's resource URI, from the view's input. A viewer writes only the file that the person opened.
   * @minLength 1
   * @maxLength 4096
   */
  uri: string;
  /**
   * The `etag` of the last read or save. When the file changed after it, Muse Code doesn't write the file.
   * @minLength 1
   * @maxLength 256
   */
  ifMatch?: string;
}

/** A save as text, written as UTF-8. */
export interface WriteText extends WriteBase {
  text: string;
}

/** A save as base64 bytes. */
export interface WriteBlob extends WriteBase {
  blob: string;
}

/** The answer to `muse/resources/write`. */
export type WriteAnswer = Saved | Conflict | TooLarge;

/** The file is saved. */
export interface Saved {
  outcome: "saved";
  /** The saved file's new `etag`. */
  etag: string;
}

/** The file changed after the read or save that `ifMatch` names, so Muse Code didn't write it. */
export interface Conflict {
  outcome: "conflict";
  /** The file's current `etag`. */
  etag: string;
}

/** The save is larger than a file that Muse Code opens, so it didn't write the file. */
export interface TooLarge {
  outcome: "too-large";
  /**
   * The largest file, in bytes.
   * @asType integer
   */
  maxBytes: number;
}

/** In the `_meta` of a file viewer's opening call, and of each `tools/call` from the viewer: the opened file. */
export interface ResourcePath {
  /** The file's absolute path, for the server. The view never learns it. */
  path: string;
}

/** In the `_meta` of a file viewer's `resources/read` of its file: how the view wants the file. */
export interface ResourceRepresentation {
  /** `text` for a UTF-8 text, `blob` for base64 bytes. Without it, a valid UTF-8 file comes as text. */
  representation?: "text" | "blob";
}

/**
 * In the `_meta` of a view's `ui/message`: how Muse Code takes the message. Any view may send `send: false`, with no
 * click first. Muse Code then adds the message to the selected thread's draft, after the text that the draft holds, and
 * never sends it: only the person sends the draft. With no selected thread, the result is `{ isError: true }`.
 */
export interface MessageOptions {
  /**
   * `false` adds the message to the person's draft. `true`, the default, sends it at once, as without the key, while the
   * view passes the view test (right after the person's click in it); else the message goes into the draft too.
   */
  send?: boolean;
}

/** In the `_meta` of the content item that answers a file viewer's read of its file. */
export interface ResourceVersion {
  /** The file's version, which a save names as `ifMatch`. */
  etag: string;
  /** Whether Muse Code can write the file. */
  writable: boolean;
}

/** `hostCapabilities.experimental["muse/plugin"]`: the view's plugin speaks the `muse/plugin` extension. */
export interface ViewPluginCapability {
  /** The plugin API version that Muse Code serves, `MAJOR.MINOR`. */
  api: string;
  /**
   * The `muse/` bridge requests and notices that Muse Code serves to this view, sorted. A listed method still checks its
   * own gate at each call, such as the view test of a copy.
   */
  methods: string[];
}

/** `hostCapabilities.experimental["muse/resource"]`: the view is a file viewer, with an opened file. */
export interface FileViewerCapability {}

/**
 * A view's server-owned state: its version and the whole state. The server holds the state, and every open
 * instance of the view shows the same one.
 */
export interface ViewStateSnapshot {
  /**
   * The state's version. It starts at 1 in each run of the server, and again when the server registers the view again,
   * and each flush of the state's changes raises it by 1 (a burst of changes goes as one), also a flush that goes to no
   * page, as before Muse Code first opens the view. So the first version that a page gets can be above 1.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  version: number;
  /** The whole state: any JSON value of at most 256 KiB as JSON text. */
  state: unknown;
  /**
   * The tree that the view's `tui` renderer makes from the state, when it makes one: at most 256 KiB as JSON text. A page
   * with no Desktop module draws it with the app's tree elements. Without it, the view has no tree now, and the page
   * drops the one it holds.
   */
  tree?: Tree;
}

/**
 * In the `_meta` of the result of Muse Code's call of a view's tool without `muse/view` and without `muse/element`: the
 * view's state now. The opening call gets it, and so does the page's own later call of the tool, which reads the whole
 * state again once right after the opening call's result and after a missed `muse/view-state`. A call with
 * `muse/element` gets the element handler's result instead.
 */
export interface ViewStateMeta extends ViewStateSnapshot {}

/** One step of a state patch: RFC 6902 JSON Patch's `add`, `remove` or `replace`. */
export type StatePatchStep = StateWriteStep | StateRemoveStep;

/** An `add` or a `replace` of `value` at `path`. */
export interface StateWriteStep {
  op: "add" | "replace";
  path: StatePointer;
  value: unknown;
}

/** A `remove` of the value at `path`. */
export interface StateRemoveStep {
  op: "remove";
  path: StatePointer;
}

/**
 * Where a patch step acts in the state: an RFC 6901 JSON Pointer, `""` for the whole state.
 * @pattern ^(/([^~/]|~[01])*)*$
 */
export type StatePointer = string;

interface StatePushBase {
  /**
   * The view's ID: the manifest's `contributes.views[].id`.
   * @minLength 1
   * @maxLength 128
   */
  view: string;
  /**
   * The state's version after this push: the last one plus 1. A page applies a patch only on the version before it,
   * drops an older one, and reads the whole state again when a version is missing. A whole state replaces the held one
   * whatever its version, so the first push of a restarted server sets the page right. So does the first push of a view
   * that the server registered again, whose version starts at 1 again: it goes at once, whole and with its tree, null
   * included.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  version: number;
  /**
   * The view's new tree when it changed: at most 256 KiB as JSON text, or null when the view's `tui` renderer makes none
   * now. A push without `tree` keeps the tree that the page holds.
   */
  tree?: Tree | null;
}

/** The whole new state: any JSON value of at most 256 KiB as JSON text. */
export interface StateReplace extends StatePushBase {
  state: unknown;
}

/** The change from the last version, as RFC 6902 JSON Patch steps: at most 64 KiB as JSON text. */
export interface StatePatch extends StatePushBase {
  /** @minItems 1 */
  patch: StatePatchStep[];
}

/**
 * `muse/view-state`: a view's state changed. The server sends it to Muse Code, and Muse Code sends it on to every open
 * instance of the view, in the order the server sent it. Muse Code drops a push that names no view of the plugin's
 * manifest, or whose state or tree is over 256 KiB, whose patch is over 64 KiB, or whose whole params are over 576 KiB,
 * as JSON text, and records a `refused` entry with the reason `params` in the plugin's diagnostics. It also takes at
 * most 20 pushes of a view a second, with bursts of 40, and drops the rest with one `refused` entry, reason `flood`,
 * that counts them. From a server that didn't turn the extension on, Muse Code declines the push and records a
 * `decline` entry. The server sends a patch only when it is shorter than the whole state.
 */
export type ViewStatePush = StateReplace | StatePatch;

/**
 * In the `_meta` of a `tools/call` of a view's tool from the page of a view with no Desktop module: the person used an
 * element of the tree that the page draws. Muse Code passes it on to the server, which runs the handler of that element
 * in the tree of that version.
 */
export interface ElementUse {
  /**
   * The version of the state whose tree holds the element.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  version: number;
  /** The element's `key`. */
  key: ElementKey;
  /**
   * What the person did: `press` a `Button`, `input` text in an `Input` that sends changes, `submit` an `Input`, or
   * `select` a row of a selectable `List` or `Table`, a node of a selectable `Tree`, or an option of a `Select`.
   * `cursor`: the cursor rested for 150 ms on a row of a selectable `List`, or a node of a selectable `Tree`, with
   * `cursorEvents`. `expand` or `collapse`: the person opened or closed a node of a `Tree`, or a collapsible `Box`.
   * `escape`: the person pressed Esc on a screen whose root `Box` claims it, and `key` is the box's.
   */
  kind: "press" | "input" | "submit" | "select" | "cursor" | "expand" | "collapse" | "escape";
  /**
   * The text of the `Input`, the `key` of the `List` or `Table` row or of the `Tree` node, the `value` of the `Select`
   * option, or the word that the screen claims Esc as: `back`, `cancel` or `pause`. None for `press`, nor for a
   * collapsible `Box`, whose `key` is the event's.
   * @maxLength 65536
   */
  value?: string;
}

/**
 * A widget tree: what a view of the TUI shows. The TUI checks it and its limits, and refuses a tree that breaks them: at
 * most 2,000 elements (each span, list row, table column, row and cell, tree node, select option and tab counts), 64 KiB of
 * text, a depth of 16, in which each level of a `Tree`'s nodes counts, and 400 lines in each `Markdown` and `Code`
 * element.
 */
export interface Tree {
  root: TreeElement;
  /** Plain text that the TUI shows where it can't draw `root`, such as a view narrower than 20 columns. */
  fallback: string;
  /**
   * Keeps the view's newest line in view: while the last line shows, each new tree keeps it in view, and once the person
   * scrolls up, the view stops following until the last line shows again. Version 1 of `follow`: an app that does this
   * lists `follow@1` in `supported.elements`.
   */
  follow?: boolean;
}

/**
 * One element of a widget tree: one of the 24 element types, or an element of a type that a later plugin API version
 * adds, which the TUI draws as its `fallback`. A malformed element of a known type makes the TUI refuse the whole tree.
 * Each element type or prop that a later version adds carries a version, which `supported.elements` lists when the app
 * draws it. An app ignores a prop that it doesn't know, and it may skip one that it knows but can't draw.
 */
export type TreeElement =
  | BoxElement
  | TextElement
  | ListElement
  | ButtonElement
  | DividerElement
  | TableElement
  | InputElement
  | SelectElement
  | TabsElement
  | LinkElement
  | MarkdownElement
  | CodeElement
  | ProgressElement
  | MeterElement
  | TreeViewElement
  | SparklineElement
  | SplitElement
  | TerminalElement
  | BarChartElement
  | GaugeElement
  | DiffElement
  | CheckboxElement
  | LogViewElement
  | TextAreaElement
  | UnknownElement;

/**
 * An element's key, unique in its tree. The TUI keeps focus and what the person types on the element with the same key
 * and type from one tree to the next, and an element event names the element by it. `Button`, `Input`, `Select`,
 * `Tabs`, `Tree`, `Split`, `Terminal`, `Checkbox`, `LogView`, `TextArea`, a collapsible `Box`, a selectable `List`
 * and a selectable `Table` need one.
 */
export type ElementKey = string;

/**
 * A view key: one digit or lowercase letter, unique in its tree. While the view has the keys and the person's switch
 * for the plugin is on, the key folds a collapsible box, presses a button, or moves the focus to a list, a table or a
 * tree. A key never presses a button that is disabled, `primary`, has a `command` or a `copy`, or has a label with an
 * approval-like or a destructive word: it only moves the focus to it.
 * @pattern ^[0-9a-z]$
 */
export type AccessKey = string;

/**
 * A whole number of terminal cells.
 * @asType integer
 * @minimum 0
 * @maximum 200
 */
export type Cells = number;

/**
 * A role from the app's theme, for a color: `text` for body text, `subtle` and `muted` for less important text, `accent`
 * for emphasis, `success`, `warning` and `error` for a state, and the hues `blue`, `purple`, `teal` and `pink` and the
 * colors `orange`, `yellow`, `green` and `red`, which carry no state. Without color, the TUI marks the states with `✓`,
 * `!` and `✗`, and a hue or a color with no mark. Version 1 of `ThemeRole.hues` adds the four hues: an app that draws
 * them lists `ThemeRole.hues@1` in `supported.elements`. The four colors are Stable: an app that draws them lists
 * `colors@1` in `supported.proposals`, and the plugin does not need to list `colors@1` in its manifest's `proposals`.
 */
export type ThemeRole = "text" | "subtle" | "muted" | "accent" | "success" | "warning" | "error" | "blue" | "purple" | "teal" | "pink" | "orange" | "yellow" | "green" | "red";

/**
 * A box that holds other elements in a column or a row. Only a box has children. A collapsible box is a section that
 * the person opens and closes with its title, so it needs a `title` and a `key`. The app keeps whether it is open, and
 * a new tree doesn't change that.
 * @if {"properties": {"collapsible": {"const": true}}, "required": ["collapsible"]}
 * @then {"required": ["key", "title"]}
 * @else {"not": {"required": ["accessKey"]}}
 */
export interface BoxElement {
  type: "Box";
  key?: ElementKey;
  /** @default "column" */
  direction?: "column" | "row";
  /**
   * The empty cells between its children.
   * @default 0
   */
  gap?: Cells;
  /**
   * The empty cells around its children, inside its border.
   * @default 0
   */
  padding?: Cells;
  /** @default "none" */
  border?: "none" | "single" | "round";
  /** The box's title. */
  title?: string;
  /**
   * At the tree's root, in a box with a `key`: this screen claims Esc to mean back, cancel or pause. Esc then sends an
   * `escape` event with the word in place of closing the view, and the TUI's hint row shows the word; Ctrl-C still
   * closes the view in the TUI. A box below the root claims nothing. Version 1 of `Box.escape`: an app that honors it
   * lists `Box.escape@1` in `supported.elements`.
   */
  escape?: "back" | "cancel" | "pause";
  /**
   * The box takes the free space in its parent.
   * @default false
   */
  grow?: boolean;
  /**
   * The box is a section that the person opens and closes: its title is a button with the app's open or closed mark.
   * `host.supports("Box.collapsible@1")` says whether the app draws it.
   * @default false
   */
  collapsible?: boolean;
  /**
   * Whether a collapsible box is open when it first appears. After that, the person opens and closes it.
   * `host.supports("Box.open@1")` says whether the app draws it.
   * @default true
   */
  open?: boolean;
  /**
   * A top-level box, a child of the tree's root box, stays in view at the top or the bottom of the view while the view
   * scrolls. In tree order, each such box sticks when it fits in what is left of a share of the view's height, and the
   * others stay in place, as a box deeper in the tree does. Muse Code's share is 40%, as VS Code's is for its sticky
   * lines. `host.supports("Box.sticky@1")` says whether the app keeps it in view.
   */
  sticky?: "top" | "bottom";
  /**
   * In a box with a `key`: the box is a log region, at most this many lines tall, that scrolls its children on its own.
   * It starts at its last line and keeps that line in view: while the last line shows, each new tree keeps it in view,
   * and once the person scrolls up in the box, the box stops following until its last line shows again, as a tree's
   * `follow` does for the view. The app keeps the box's scroll from one tree to the next by its `key`; a box without a
   * `key` ignores `log`. `host.supports("Box.log@1")` says whether the app draws it.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  log?: number;
  /**
   * A collapsible box's view key, which opens or closes it as Enter on its title does. Only a collapsible box takes one.
   * Version 1 of `Box.accessKey`: an app that binds it lists `Box.accessKey@1` in `supported.elements`.
   */
  accessKey?: AccessKey;
  /**
   * At the tree's root, in a box with a `key`: the screen's own keys, each with a label for the hint row. A key sends a
   * `key` event with the box's `key` and the pressed key in `value`. It does so while the view has the focus, no
   * `Input`, `Select`, running `Terminal`, open find line of a `LogView` or open filter line of a `List` or a `Tree`
   * has it, no host surface covers the view, and the person's "View keys" switch for the plugin is on. A key that the person's keymap gives to a host action keeps
   * that action. The hint row shows the keys after the app's own hints, in one row with the view keys of `accessKey`, and
   * a run of digits with one label as one range, such as `1-9 pick`. `keys` on a box below the root or on a root box
   * with no `key`, a repeated key, a key that repeats an `accessKey` of the tree, or a label that holds a whole word, in
   * any case, of the approval-like or destructive lists in `generated/view-key-words.json` makes the tree malformed.
   * Stable: an app that binds them lists `keys@1` in `supported.proposals`, and the plugin does not need to list
   * `keys@1` in its manifest's `proposals`.
   * @maxItems 62
   */
  keys?: RootKey[];
  children?: TreeElement[];
}

/** A root key: a key of a screen, in the root box's `keys`. */
export interface RootKey {
  /**
   * One digit or letter, unique in `keys`. An upper case letter is its own key: `U` is Shift and `u`.
   * @pattern ^[0-9A-Za-z]$
   */
  key: string;
  /**
   * What the key does, in the hint row, such as `decisions`.
   * @minLength 1
   * @maxLength 24
   */
  label: string;
}

/** Styled text: one or more spans. */
export interface TextElement {
  type: "Text";
  key?: ElementKey;
  spans: Span[];
  /**
   * Wraps long lines. With `false`, the TUI cuts each line at the view's edge, and Muse Code draws the text in the mono
   * font, so text art lines up.
   * @default true
   */
  wrap?: boolean;
  /**
   * `end`: each line of the text is one row, and a line that doesn't fit ends with `…`. Without it, `wrap` decides.
   * Version 1 of `Text.truncate`: an app that draws it lists `Text.truncate@1` in `supported.elements`.
   */
  truncate?: "end";
}

/** A run of a row, a cell or a `Text`: text with one style, or an inline bar. A span has `text` or `bar`, never both. */
export type Span = TextSpan | BarSpan;

/** Text with one style. */
export interface TextSpan {
  text: string;
  role?: ThemeRole;
  bold?: boolean;
  italic?: boolean;
  dim?: boolean;
  underline?: boolean;
  /**
   * The span is a link to this page: an `https:` or `http:` URL. The TUI draws it as a compact link where the target
   * passes its checks, and as `text (url)` elsewhere. Muse Code opens it as it opens a `Link`. Version 1 of
   * `Text.spans.href`, for a span anywhere: an app that draws it lists `Text.spans.href@1` in `supported.elements`.
   * @pattern ^https?://
   */
  href?: string;
}

/** An inline bar, such as a CPU level in a row. Version 1 of `Text.spans.bar`, for a span anywhere. */
export interface BarSpan {
  /**
   * How full the bar is, from 0 to 1. Version 1 of `Text.spans.bar`: an app that draws the bar span lists
   * `Text.spans.bar@1` in `supported.elements`.
   * @minimum 0
   * @maximum 1
   */
  bar: number;
  /**
   * The bar's width in cells, from 1 to 200. Version 1 of `Text.spans.width`, listed as `Text.spans.width@1` with
   * `Text.spans.bar`.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  width: number;
  /** The fill's color. `accent` when absent. */
  role?: ThemeRole;
  /**
   * Words after the bar, such as the level as a number, which also name the bar for screen readers. Version 1 of
   * `Text.spans.label`, listed as `Text.spans.label@1` with `Text.spans.bar`.
   */
  label?: string;
}

/**
 * A list of rows. In a selectable list, the person moves among the rows and picks one, so a selectable list needs a
 * `key`. The app keeps the person's pick, and a new tree doesn't change it unless `revision` rises.
 * @if {"properties": {"selectable": {"const": true}}, "required": ["selectable"]}
 * @then {"required": ["key"]}
 */
export interface ListElement {
  type: "List";
  key?: ElementKey;
  items: ListItem[];
  /** @default false */
  selectable?: boolean;
  /** The `key` of the row selected at first, and again each time `revision` rises. */
  selected?: ElementKey;
  /**
   * Raise it to select `selected` in place of the person's pick. 0 when it is absent.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /**
   * In a selectable list, the app sends a `cursor` event with the row's `key` each time the cursor rests on a row for
   * 150 ms after the person moves it. Version 1 of `List.cursorEvents`: an app that sends them lists
   * `List.cursorEvents@1` in `supported.elements`.
   * @default false
   */
  cursorEvents?: boolean;
  /**
   * The list's view key, which moves the focus to it and sends nothing. Version 1 of `List.accessKey`: an app that
   * binds it lists `List.accessKey@1` in `supported.elements`.
   */
  accessKey?: AccessKey;
  /**
   * A filter line above the rows of a selectable list, which `/` on the focused list opens. While it holds text, only
   * the rows whose label or spans, or detail, hold that text show, case-blind, and Enter acts on the row at the cursor.
   * The plugin never hears the text. A list that is not selectable takes no filter, as nothing in it takes the focus:
   * the app refuses its tree. Proposed: an app that draws it lists `filter@1` in `supported.proposals`, and the
   * plugin lists `filter@1` in its manifest's `proposals`.
   */
  filter?: ListFilter;
}

/** A filter line for the rows of a selectable `List` or of a `Tree` (`filter@1`). */
export interface ListFilter {
  /** Words in the empty line, such as `Filter lanes`. "Filter" when absent or empty. */
  placeholder?: string;
}

/** A row of a list. */
export interface ListItem {
  key: ElementKey;
  label: string;
  /** Words after the label, less prominent. */
  detail?: string;
  role?: ThemeRole;
  /**
   * In a selectable `List`, gives the row a check box, checked or not checked, which screen readers announce in place of
   * selected. A pick still sends `select`, and the plugin's next tree sets the new state. There is no partly checked
   * state. Version 1 of `List.items.checked`: an app that draws it lists `List.items.checked@1` in `supported.elements`.
   */
  checked?: boolean;
  /**
   * `row`: a row, which the person can pick in a selectable list. `heading`: a heading over the rows after it, which
   * the cursor skips and which shows only its label. `note`: a dim row, which the person can't pick. Neither a heading
   * nor a note sends an event or has a check box. In Muse Code, the arrow keys stop on a note, so that screen readers reach it.
   * `host.supports("List.items.kind@1")` says whether the app draws them.
   * @default "row"
   */
  kind?: "row" | "heading" | "note";
  /**
   * Shows a busy mark after the label, which the app animates also while the view doesn't have the focus, and holds
   * still when the person asks for reduced motion. Version 1 of `List.items.busy`: an app that draws it lists
   * `List.items.busy@1` in `supported.elements`.
   */
  busy?: boolean;
  /**
   * A one-line hint about the row, which the app shows while the row has the focus. Muse Code shows it in a line
   * under the tree and gives it to screen readers as the row's description. Version 1 of `List.items.hint`: an app that
   * draws it lists `List.items.hint@1` in `supported.elements`.
   */
  hint?: string;
  /**
   * The row's content as spans, which the app draws in place of `label`, and whose text screen readers read. A text
   * span without a `role` takes the row's `role`. `detail` follows the spans. Version 1 of `List.items.spans`: an app
   * that draws it lists `List.items.spans@1` in `supported.elements`.
   */
  spans?: Span[];
}

/**
 * A button. With `command`, a press runs that command of the plugin as a call that the person started. Without it, a
 * press sends the plugin a `press` event. Muse Code runs the command only in a view that a `views.show` action opened.
 * In a view that the person opened, it refuses the call, and the press does nothing, so a button there leaves out
 * `command` and runs the work on its `press`.
 */
export interface ButtonElement {
  type: "Button";
  key: ElementKey;
  label: string;
  /** @default "secondary" */
  variant?: "primary" | "secondary";
  /** @default false */
  disabled?: boolean;
  /** The `id` of one of the manifest's `contributes.commands`. */
  command?: ToolName;
  /**
   * Makes the button a toggle, such as a tab or an on/off switch, and says whether it is pressed. A press still sends
   * `press`, and the plugin's next tree sets the new state. A choice of one among several uses a selectable `List`.
   * Version 1 of `Button.pressed`: an app that draws it lists `Button.pressed@1` in `supported.elements`.
   */
  pressed?: boolean;
  /**
   * A one-line hint about the button, which the app shows while the button has the focus. Muse Code shows it in a line
   * under the tree and gives it to screen readers as the button's description. Version 1 of `Button.hint`: an app that
   * draws it lists `Button.hint@1` in `supported.elements`.
   */
  hint?: string;
  /**
   * Text that a press copies, with no round trip to the plugin: the press sends no `press` and runs no `command`, so
   * copy wins when both are set (the SDK refuses a Button with both). Muse Code copies it under
   * `env.clipboard`, so the plugin needs that capability, and shows a notice that names the plugin. Version 1 of
   * `Button.copy`: an app that draws it lists `Button.copy@1` in `supported.elements`.
   * @maxLength 65536
   */
  copy?: string;
  /**
   * The button's view key, which presses it as Enter does and moves the focus to it. On a button that is disabled,
   * `primary`, has a `command` or a `copy`, or has a label with an approval-like or a destructive word, the key only
   * moves the focus to it. Version 1 of `Button.accessKey`: an app that binds it lists `Button.accessKey@1` in
   * `supported.elements`.
   */
  accessKey?: AccessKey;
  /**
   * Binds the button to one approval that waits in another session. A press by the person answers
   * that approval with the bound choice, and the plugin gets no `press`. The app paints the button's label and hint from
   * the bound approval, not from `label`, and a button whose approval does not wait says `no approval waits`. Plugin
   * code can't answer an approval in another way. A button gives either `command` or `approval`: an app that serves
   * `approval` drops `command` from a button that has both, with one local trace line. Version 1 of `Button.approval`:
   * an app that serves it lists `Button.approval@1` in `supported.elements`, and it serves it only to a plugin that
   * holds the `sessions.control` capability. Elsewhere the app drops it with one local trace line, and the button
   * stays a plain press button.
   */
  approval?: ButtonApproval;
}

/** The approval that a bound `Button` answers (`sessions.control@1`). Each ID is a string that is not empty. */
export interface ButtonApproval {
  /**
   * The ID of the session where the approval waits.
   * @minLength 1
   */
  session: string;
  /**
   * The ID of the approval's dialog, as the events of that session give it.
   * @minLength 1
   */
  dialog: string;
  /**
   * The ID of one choice of that dialog.
   * @minLength 1
   */
  choice: string;
}

/** A line between elements. */
export interface DividerElement {
  type: "Divider";
  key?: ElementKey;
}

/**
 * A table: its columns, and rows that hold one cell for each column. In a selectable table, the person moves among the
 * rows and picks one, as in a selectable list, so a selectable table needs a `key`. The app keeps the person's pick,
 * and a new tree doesn't change it unless `revision` rises. Each cell counts as an element toward the tree's limit.
 * @if {"properties": {"selectable": {"const": true}}, "required": ["selectable"]}
 * @then {"required": ["key"]}
 */
export interface TableElement {
  type: "Table";
  key?: ElementKey;
  columns: TableColumn[];
  rows: TableRow[];
  /**
   * Shows the columns' titles in a header row. Without the row, the titles still name the columns for screen readers.
   * `host.supports("Table.header@1")` says whether the app draws it.
   * @default true
   */
  header?: boolean;
  /**
   * The person can pick a row, and Enter on a row sends a `select` event with the row's `key`.
   * `host.supports("Table.selectable@1")` says whether the app draws it.
   * @default false
   */
  selectable?: boolean;
  /**
   * The `key` of the row selected at first, and again each time `revision` rises. `host.supports("Table.selected@1")`
   * says whether the app selects it.
   */
  selected?: ElementKey;
  /**
   * Raise it to select `selected` in place of the person's pick. 0 when it is absent.
   * `host.supports("Table.revision@1")` says whether the app reads it.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /**
   * The table's view key, which moves the focus to it and sends nothing. Version 1 of `Table.accessKey`: an app that
   * binds it lists `Table.accessKey@1` in `supported.elements`.
   */
  accessKey?: AccessKey;
}

/** A column of a table. */
export interface TableColumn {
  key: ElementKey;
  /** The column's title, in the header row, which also names the column for screen readers. */
  title: string;
  /** The column's width. Without it, the column fits its content. */
  width?: Cells;
  /**
   * `end` sets the column's cells at its right edge, and its title with them. Version 1 of `Table.columns.align` in a
   * `Table`: an app that draws it lists `Table.columns.align@1` in `supported.elements`. In a `Tree`, it comes with
   * `Tree.columns`.
   * @default "start"
   */
  align?: "start" | "end";
}

/** A row of a table. */
export interface TableRow {
  key: ElementKey;
  /**
   * The row's cells, in the order of the columns: text, a span, or a list of spans. `host.supports("Table.rows.cells@1")`
   * says whether the app draws a span's style, and `Table.rows.cells@2` whether it draws a list of spans in one cell.
   */
  cells: TableCell[];
}

/** A cell: its text, one span (text with one style, or an inline bar), or a list of spans, which draw in one row. */
export type Cell = string | Span | Span[];
/** A cell of a table. */
export type TableCell = Cell;

/**
 * A text field. The TUI keeps what the person types (the draft), and a new tree doesn't change it unless `revision`
 * rises. The TUI holds at most 4,096 bytes of UTF-8 in the field, and Muse Code holds any length, so the plugin checks
 * the length of each `input` and `submit` value.
 */
export interface InputElement {
  type: "Input";
  key: ElementKey;
  label: string;
  /**
   * The text the field starts with, and its text again each time `revision` rises.
   * @default ""
   */
  value?: string;
  /**
   * Raise it to put `value` in the field in place of the draft. 0 when it is absent.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /** Words in the empty field. */
  placeholder?: string;
  /**
   * The field hides its text, which goes to the plugin only when the person presses Enter.
   * @default false
   */
  secret?: boolean;
  /**
   * `submit`: the plugin hears the text when the person presses Enter. `debounced`: also 150 ms after the last change.
   * @default "submit"
   */
  change?: "submit" | "debounced";
  /** @default false */
  disabled?: boolean;
  /**
   * What is wrong with the value, such as `Use a whole number`: one line under the field, after the mark `✗`, in the
   * `error` color. The plugin checks the value when it hears `input` or `submit`, and sends the words in its next tree.
   * The app blocks no Enter while they show. Words that are empty or only white space show nothing. Proposed: an app
   * that draws it lists `form@1` in `supported.proposals`, and the plugin lists `form@1` in its manifest's `proposals`.
   */
  error?: string;
}

/** A choice among options. The TUI keeps the person's choice, and a new tree doesn't change it unless `revision` rises. */
export interface SelectElement {
  type: "Select";
  key: ElementKey;
  label: string;
  options: SelectOption[];
  /** The `value` of the option chosen at first, and again each time `revision` rises. */
  value?: string;
  /**
   * Raise it to choose `value` in place of the person's choice. 0 when it is absent.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /** @default false */
  disabled?: boolean;
}

/** An option of a select. */
export interface SelectOption {
  value: string;
  label: string;
}

/**
 * A strip of tabs: a choice of one among several that takes one focus stop, for a view whose content the plugin
 * switches. The app marks the tab that `selected` names. The person moves among the tabs with the arrow keys and picks
 * one with Enter, or with a click in Muse Code: a pick sends a `select` event with the tab's `key`, and the plugin's
 * next tree names the tab it chose and shows its content. `host.supports("Tabs@1")` says whether the app draws it.
 */
export interface TabsElement {
  type: "Tabs";
  key: ElementKey;
  /** The tabs, in order, each with a `key` of its own. Each tab counts as an element toward the tree's limit. */
  tabs: TabsTab[];
  /** The `key` of the chosen tab. */
  selected: ElementKey;
}

/** A tab of a strip. */
export interface TabsTab {
  key: ElementKey;
  label: string;
}

/** A link to a web page. */
export interface LinkElement {
  type: "Link";
  key?: ElementKey;
  text: string;
  /**
   * The page: an `https:` or `http:` URL.
   * @pattern ^https?://
   */
  href: string;
}

/** Text in Markdown, which the TUI draws with its own styles. */
export interface MarkdownElement {
  type: "Markdown";
  key?: ElementKey;
  text: string;
}

/** Code, shown as it is. */
export interface CodeElement {
  type: "Code";
  key?: ElementKey;
  source: string;
  /** The code's language, for its colors. */
  language?: string;
}

/** A progress bar: how far the work is, as `value`, or `indeterminate` when that isn't known. */
export interface ProgressElement {
  type: "Progress";
  key?: ElementKey;
  /**
   * From 0, nothing done, to 1, all done.
   * @minimum 0
   * @maximum 1
   */
  value?: number;
  /**
   * A bar with no known end, which ignores `value`. When it is absent, it is true without `value` and false with it, as
   * HTML's progress bar does; `false` with no `value` draws an empty bar.
   */
  indeterminate?: boolean;
  /** Words beside the bar. */
  label?: string;
  /**
   * The bar's width. Without it, the bar takes the free width of its line. `host.supports("Progress.width@1")` says
   * whether the app draws it.
   */
  width?: Cells;
  /**
   * The bar's color, from the theme. Without color, the TUI marks `success`, `warning` and `error` as it marks text,
   * and Muse Code shows the mark beside the color. `host.supports("Progress.role@1")` says whether the app draws it.
   */
  role?: ThemeRole;
}

/**
 * A level, such as CPU use, memory or a quota: a bar that `value` fills, with no indeterminate state. Muse Code
 * announces it as a meter. `host.supports("Meter@1")` says whether the app draws it.
 */
export interface MeterElement {
  type: "Meter";
  key?: ElementKey;
  /**
   * From 0, empty, to 1, full.
   * @minimum 0
   * @maximum 1
   */
  value: number;
  /** Words beside the bar, such as the level as a number. */
  label?: string;
  /** The bar's width. Without it, the bar takes the free width of its line. */
  width?: Cells;
  /**
   * The bar's color, from the theme. Without color, the TUI marks `success`, `warning` and `error` as it marks text,
   * and Muse Code shows the mark beside the color.
   */
  role?: ThemeRole;
}

/**
 * A small chart of recent values, such as merges an hour. The TUI draws one cell for each value, the newest at the right.
 * Muse Code draws a chart and gives screen readers the label, the last value and the largest. It counts as one element
 * toward the tree's limit. `host.supports("Sparkline@1")` says whether the app draws it.
 */
export interface SparklineElement {
  type: "Sparkline";
  key?: ElementKey;
  /**
   * The values, oldest first.
   * @minItems 1
   * @maxItems 200
   */
  values: NonNegativeNumber[];
  /**
   * The value of a full cell. The largest value when absent.
   * @exclusiveMinimum 0
   */
  max?: number;
  /** Words after the chart, which also name it for screen readers. */
  label?: string;
  /** The chart's color, from the theme. `accent` when absent. */
  role?: ThemeRole;
  /**
   * The chart's width in cells, from 1 to 200. Without it, one cell for each value, up to the free width.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  width?: number;
}

/**
 * A number that isn't below 0.
 * @minimum 0
 */
export type NonNegativeNumber = number;

/**
 * Two to four panes side by side, or one over another, each with a fixed share of the room, and a line between each two
 * panes. Its children are the panes, so a split and a box are the two elements that hold elements. With `height`, the
 * whole split is that many rows tall, and each pane shows a window of its rows, which scrolls on its own: a pane with more
 * lines than its rows takes the focus, and the arrow keys scroll it. The app keeps the place of each pane from one tree
 * to the next. Stable: an app that draws it lists `split@1` in `supported.proposals`, and the plugin does not need to
 * list `split@1` in its manifest's `proposals`.
 * @if {"properties": {"children": {"maxItems": 2}}}
 * @then {"properties": {"sizes": {"maxItems": 2}}}
 * @else {"if": {"properties": {"children": {"maxItems": 3}}}, "then": {"properties": {"sizes": {"minItems": 3, "maxItems": 3}}}, "else": {"properties": {"sizes": {"minItems": 4}}}}
 */
export interface SplitElement {
  type: "Split";
  /** The app keeps the place of each pane by it. */
  key: ElementKey;
  /**
   * `row`: the panes side by side, with a line of one column between each two. `column`: one over another, with a line
   * of one row.
   * @default "row"
   */
  direction?: "row" | "column";
  /**
   * One weight for each pane, in pane order: a pane gets its weight's share of the room. Equal shares when absent. A
   * split whose `sizes` doesn't give one weight for each pane is malformed. When a row would leave a pane fewer than 10
   * columns, the TUI lays the panes out as a column.
   * @minItems 2
   * @maxItems 4
   */
  sizes?: SplitWeight[];
  /**
   * The rows of the whole split. A row split is `height` rows tall, so each pane's window has `height` rows. A column
   * split takes one row for each line between panes from `height`, and each pane gets its weight's share of the rest, at
   * least one row. Without it, each pane shows all its lines: a row split is as tall as its tallest pane, and a column
   * split is as tall as all its panes.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  height?: number;
  /**
   * The panes, in order.
   * @minItems 2
   * @maxItems 4
   */
  children: TreeElement[];
}

/**
 * A pane's weight, from 1 to 100, such as `1`, `1.5` or `30`: a pane gets its weight's part of the sum of the weights.
 * @minimum 1
 * @maximum 100
 */
export type SplitWeight = number;

/**
 * A live terminal. The TUI runs `command` with `args` in a pseudo-terminal that has the size of the element's box,
 * paints what the command writes, and sends the person's keys to the command while the element has the focus.
 * The command keeps running while the plugin runs, also when the element leaves the tree. An element with the same
 * `key`, `command`, `args` and `cwd` shows the same command again at once. A changed `command`, `args` or `cwd` ends
 * the old command and starts the new one, and a plugin keeps at most 8 commands. It counts as one element toward the
 * tree's limit, and a tree holds at most 4 `Terminal` elements. Stable: an app that runs it lists `terminal@1` in
 * `supported.proposals`, and the plugin lists `terminal` in its manifest's `capabilities`. The plugin does not need to
 * list `terminal@1` in its manifest's `proposals`.
 */
export interface TerminalElement {
  type: "Terminal";
  /** Required, as the command belongs to the element with this key. */
  key: ElementKey;
  /**
   * The program: a path, or a name that the TUI looks up in `PATH`.
   * @minLength 1
   * @maxLength 4096
   */
  command: string;
  /** @maxItems 64 */
  args?: string[];
  /**
   * The working directory, an absolute path. Without it, the session's working directory.
   * @pattern ^/
   */
  cwd?: string;
  /**
   * The terminal's height in rows, from 1 to 200, as for `Split`. 12 when absent. The TUI caps it at the height that
   * the view's body gives it. The width is the box's.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  height?: number;
  /** Plain text that an app shows in the element's place when it does not run the terminal. */
  fallback?: string;
}

/**
 * A chart of 1 to 50 bars that compare values from 0, such as the minutes of each job of a build. A horizontal chart
 * gives each bar a row: its label, the bar and its text. A vertical chart stands the bars side by side as columns, each
 * with its label under it. Each bar fills its share of `max`. The chart and each bar count as elements toward the
 * tree's limit. Proposed: an app that draws it lists `charts@1` in `supported.proposals`, and the plugin lists
 * `charts@1` in its manifest's `proposals`.
 */
export interface BarChartElement {
  type: "BarChart";
  key?: ElementKey;
  /**
   * The bars, in order.
   * @minItems 1
   * @maxItems 50
   */
  bars: ChartBar[];
  /**
   * The value of a whole bar. The largest value when absent. A bar with a larger value fills the whole bar.
   * @exclusiveMinimum 0
   */
  max?: number;
  /**
   * `horizontal`: one row for each bar. `vertical`: the bars side by side as columns.
   * @default "horizontal"
   */
  orientation?: "horizontal" | "vertical";
  /**
   * The rows of the columns of a vertical chart. A horizontal chart doesn't use it.
   * @asType integer
   * @minimum 1
   * @maximum 200
   * @default 8
   */
  height?: number;
  /** The color of each bar that has no role of its own, from the theme. `accent` when absent. */
  role?: ThemeRole;
}

/** One bar of a `BarChart`. */
export interface ChartBar {
  /** The words that name the bar. In a horizontal chart, the labels take at most a third of the chart's columns. */
  label: string;
  value: NonNegativeNumber;
  /** The bar's color, from the theme. It wins over the chart's `role`. */
  role?: ThemeRole;
  /** The words after a horizontal bar, such as `24 s`. The number when absent. */
  text?: string;
}

/**
 * One bar that shows `value` between `min` and `max`, in the plugin's own units, such as the used space of a disk. A
 * value outside `min` to `max` fills to the near end. From each threshold up, the fill takes the threshold's color, and
 * a tick on the track marks each threshold between `min` and `max`. It counts as one element toward the tree's limit.
 * Proposed: an app that draws it lists `charts@1` in `supported.proposals`, and the plugin lists `charts@1` in its
 * manifest's `proposals`.
 */
export interface GaugeElement {
  type: "Gauge";
  key?: ElementKey;
  value: number;
  /**
   * The value of an empty bar.
   * @default 0
   */
  min?: number;
  /** The value of a full bar. A gauge whose `max` isn't above its `min` is malformed. */
  max: number;
  /** Words after the bar, which carry the number. */
  label?: string;
  /**
   * The zones of the bar, each `from` above the one before it. Below the first, and without thresholds, the fill is
   * `accent`.
   * @minItems 1
   * @maxItems 4
   */
  thresholds?: GaugeThreshold[];
  /** The bar's width. The free width of its line when absent. */
  width?: Cells;
}

/** From `from` up, the fill of a `Gauge` takes `role`. */
export interface GaugeThreshold {
  from: number;
  role: ThemeRole;
}

/**
 * A unified diff, which the TUI draws with a title row for each file and its own colors. It counts as one element
 * toward the tree's limit, and its text counts toward the tree's text. Proposed: an app that draws it lists `diff@1` in
 * `supported.proposals`, and the plugin lists `diff@1` in its manifest's `proposals`.
 */
export interface DiffElement {
  type: "Diff";
  key?: ElementKey;
  /**
   * The unified diff text, as `git diff` prints it: up to 1,000 lines. More make the tree malformed. The app computes
   * no diff.
   */
  text: string;
  /**
   * A gutter with the old and the new number of each line of a hunk.
   * @default true
   */
  lineNumbers?: boolean;
}

/**
 * A box with a label that the person ticks and clears, such as `Wrap lines`, which the TUI draws as `[x] Wrap lines` or
 * `[ ] Wrap lines`. Space and Enter toggle it, and each toggle sends a `change` event with the box's new state. The app
 * keeps the person's state, and a new tree doesn't change it unless `revision` rises. It counts as one element toward
 * the tree's limit. Proposed: an app that draws it lists `form@1` in `supported.proposals`, and the plugin lists
 * `form@1` in its manifest's `proposals`.
 */
export interface CheckboxElement {
  type: "Checkbox";
  key: ElementKey;
  /** The words after the box. */
  label: string;
  /**
   * The state of the box at first, and again each time `revision` rises.
   * @default false
   */
  checked?: boolean;
  /**
   * Raise it to put `checked` in the box in place of the person's state. 0 when it is absent.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /**
   * A disabled box takes no focus, so it doesn't toggle and sends no `change`.
   * @default false
   */
  disabled?: boolean;
  /**
   * The checkbox's view key, which moves the focus to it and sends nothing. Version 1 of `Checkbox.accessKey`: an app
   * that binds it lists `Checkbox.accessKey@1` in `supported.elements`.
   */
  accessKey?: AccessKey;
}

/**
 * A window on log lines, such as the output of a build: `height` rows, one row for each line, cut and not wrapped. With
 * `follow`, the window starts at the last line and keeps it in view. `/` opens a find line under the window, which marks
 * each match and counts the matches. The view counts as two elements toward the tree's limit, and each span of its lines
 * as one more: a line of text is one span. A line after the first that starts with a `BarSpan` counts one more span.
 * Each line after the first also counts one byte toward the tree's text limit, for its line break. The lines sit one
 * level below the view, so that level counts toward the tree's depth limit too. Proposed: an app that draws it lists
 * `logview@1` in `supported.proposals`, and the plugin lists `logview@1` in its manifest's `proposals`.
 */
export interface LogViewElement {
  type: "LogView";
  key: ElementKey;
  /**
   * The lines, oldest first: up to 1,000. More make the tree malformed.
   * @maxItems 1000
   */
  lines: LogLine[];
  /**
   * The rows of the window.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  height: number;
  /**
   * The window starts at the last line and keeps it in view while it shows. With `false`, it starts at the first line.
   * @default true
   */
  follow?: boolean;
  /**
   * The log view's view key, which moves the focus to it and sends nothing. Version 1 of `LogView.accessKey`: an app
   * that binds it lists `LogView.accessKey@1` in `supported.elements`.
   */
  accessKey?: AccessKey;
}

/** A line of a `LogView`: its text, or a list of spans, which draw in one row. */
export type LogLine = string | LogSpans;

/**
 * The spans of one line of a `LogView`: one or more.
 * @minItems 1
 */
export type LogSpans = Span[];

/**
 * A text field with many lines, such as the first message of a session. The TUI keeps what the person types (the
 * draft), and a new tree doesn't change it unless `revision` rises. Enter adds a line break and sends nothing, so the
 * person sends the text with a `Button`. The plugin hears the whole draft in an `input` event 150 ms after the last
 * change, at once when the field turns disabled, and before any later event of the view. The TUI holds at most 32,768
 * bytes of UTF-8 in the field. It counts as one element toward the tree's limit, and its `value`, `label`,
 * `placeholder`, `error` and `fallback` count toward the tree's text. Proposed: an app that draws it lists
 * `textarea@1` in `supported.proposals`, and the plugin lists `textarea@1` in its manifest's `proposals`.
 */
export interface TextAreaElement {
  type: "TextArea";
  /** The TUI keeps the draft, the cursor and the scroll of the field by its key. */
  key: ElementKey;
  /** The row above the text, which also names the field for screen readers. */
  label: string;
  /**
   * The text the field starts with, and its text again each time `revision` rises.
   * @default ""
   */
  value?: string;
  /**
   * Raise it to put `value` in the field in place of the draft. 0 when it is absent.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /** Words in the empty field. */
  placeholder?: string;
  /**
   * The rows of the text, from 1 to 200. 5 when absent. A longer text scrolls, and the field keeps the cursor's row in
   * view.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  height?: number;
  /** @default false */
  disabled?: boolean;
  /**
   * What is wrong with the text, such as `Write at most 3 lines`: one line under the text, after the mark `✗`, in the
   * `error` color. The plugin checks the text when it hears `input`, and sends the words in its next tree. Words that
   * are empty or only white space show nothing.
   */
  error?: string;
  /** Plain text that an app shows in the field's place when it does not draw the field. */
  fallback?: string;
}

/**
 * A tree of nodes, the `Tree` element: each parent node opens and closes, under guides that the app draws, and each node
 * can have cells in the tree's `columns`. The app keeps which nodes are open and, in a selectable tree, the person's
 * pick, and a new tree changes neither unless `revision` rises. Enter picks a node in a selectable tree, and opens or
 * closes a parent node in any other tree. Each node counts as an element toward the tree's limits, and each level of
 * nodes as a level of its depth. `host.supports("Tree@1")` says whether the app draws it.
 */
export interface TreeViewElement {
  type: "Tree";
  key: ElementKey;
  /** The top nodes. Node keys are unique in the tree. */
  nodes: TreeNode[];
  /**
   * The person can pick a node, and Enter on a node sends a `select` event with the node's `key`.
   * @default false
   */
  selectable?: boolean;
  /** The `key` of the node selected at first, and again each time `revision` rises. */
  selected?: ElementKey;
  /**
   * Raise it to select `selected` in place of the person's pick, and to open and close the nodes as their `open` says.
   * 0 when it is absent.
   * @asType integer
   * @minimum 1
   * @maximum 9007199254740991
   */
  revision?: number;
  /**
   * In a selectable tree, the app sends a `cursor` event with the node's `key` each time the cursor rests on a node for
   * 150 ms after the person moves it. Version 1 of `Tree.cursorEvents`: an app that sends them lists
   * `Tree.cursorEvents@1` in `supported.elements`.
   * @default false
   */
  cursorEvents?: boolean;
  /**
   * Columns after the node column, which holds the guides, the open mark and each node's spans or label. The node
   * column takes the width that the columns leave. When it would get fewer than 10 cells, the app drops columns from
   * the right until it has 10. Column keys are unique in the tree, and each column counts as an element toward the
   * tree's limit. Version 1 of `Tree.columns`: an app that draws it lists `Tree.columns@1` in `supported.elements`.
   */
  columns?: TableColumn[];
  /**
   * The tree's view key, which moves the focus to it and sends nothing. Version 1 of `Tree.accessKey`: an app that
   * binds it lists `Tree.accessKey@1` in `supported.elements`.
   */
  accessKey?: AccessKey;
  /**
   * A filter line above the nodes, which `/` on the focused tree opens. While it holds text, only the nodes whose label
   * or spans, detail or cells hold that text show, case-blind, with the parents above them, which show open. Enter
   * acts on the node at the cursor. The plugin never hears the text. Proposed: an app that draws it lists `filter@1`
   * in `supported.proposals`, and the plugin lists `filter@1` in its manifest's `proposals`.
   */
  filter?: ListFilter;
}

/** A node of a `Tree`. */
export interface TreeNode {
  key: ElementKey;
  label: string;
  /** Words after the label, less prominent. */
  detail?: string;
  role?: ThemeRole;
  /** The node's children. A node with `children`, even an empty list, is a parent, which the person opens and closes. */
  children?: TreeNode[];
  /**
   * A parent is open when it first appears, and again each time the tree's `revision` rises.
   * @default false
   */
  open?: boolean;
  /**
   * A one-line hint about the node, which the app shows while the node has the focus. Muse Code shows it in a line
   * under the tree and gives it to screen readers as the node's description. Version 1 of `Tree.nodes.hint`: an app
   * that draws it lists `Tree.nodes.hint@1` in `supported.elements`.
   */
  hint?: string;
  /**
   * In a selectable `Tree`, gives the node a check box, checked or not checked, which screen readers announce in place of
   * selected. A pick still sends `select`, and the plugin's next tree sets the new state. There is no partly checked
   * state. Version 1 of `Tree.nodes.checked`: an app that draws it lists `Tree.nodes.checked@1` in `supported.elements`.
   */
  checked?: boolean;
  /**
   * Shows a busy mark after the label, which the app animates also while the view doesn't have the focus, and holds
   * still when the person asks for reduced motion. Version 1 of `Tree.nodes.busy`: an app that draws it lists
   * `Tree.nodes.busy@1` in `supported.elements`.
   */
  busy?: boolean;
  /**
   * The node's content as spans, as a `List` row's `spans`. Version 1 of `Tree.nodes.spans`: an app that draws it lists
   * `Tree.nodes.spans@1` in `supported.elements`.
   */
  spans?: Span[];
  /**
   * The node's cells, one for each of the tree's `columns`, in their order. Extra cells don't draw, and missing cells
   * draw empty. Each cell, and each span of a cell that is a list of spans, counts as an element toward the tree's
   * limit. Version 1 of `Tree.nodes.cells`, with `Tree.columns`: an app that draws them lists `Tree.nodes.cells@1` in
   * `supported.elements`.
   */
  cells?: Cell[];
}

/**
 * An element of a type that a later plugin API version adds. A TUI that doesn't know the type draws the element's
 * `fallback` in its place, and draws the rest of the tree.
 */
export interface UnknownElement {
  /**
   * The element's type, which isn't one of the types above.
   * @pattern ^(?!(?:Box|Text|List|Button|Divider|Table|Input|Select|Tabs|Link|Markdown|Code|Progress|Meter|Tree|Sparkline|Split|Terminal|BarChart|Gauge|Diff|Checkbox|LogView|TextArea)$)
   */
  type: string;
  key?: ElementKey;
  /** Plain text that the TUI shows in the element's place. */
  fallback: string;
  [prop: string]: unknown;
}

/**
 * The plugin API's messages that the Muse terminal app (TUI) reads and sends beyond MCP: each notification's and push's
 * `params`, by its method, and each `_meta` value, by its key. This object only names them: no message is the object
 * itself. Muse Code Desktop reads only `muse/status`.
 * @title Muse Code plugin messages
 */
export interface PluginMessages {
  notifications?: PluginNotifications;
  pushes?: PluginPushes;
  meta?: PluginMeta;
}

/** The server's notifications, by method: what each one's `params` hold. The TUI never answers them. */
export interface PluginNotifications {
  "muse/tree"?: TreeUpdate;
  "muse/view-close"?: ViewClose;
  "muse/status"?: StatusUpdate;
}

/**
 * The TUI's pushes, by method: what each one's `params` hold. The server never answers them. The view pushes concern
 * only the plugin's own open views. The host-context push needs no open view.
 */
export interface PluginPushes {
  "muse/notifications/views/element-used"?: ElementUsed;
  "muse/notifications/views/closed"?: ViewClosed;
  "muse/notifications/views/resized"?: ViewResized;
  "muse/notifications/views/tree-refused"?: TreeRefused;
  "muse/notifications/host/context-changed"?: TuiHostContext;
  "ui/notifications/tool-input"?: ReplyToolInput;
  "ui/notifications/tool-result"?: ReplyToolResult;
}

/** The values that the plugin API adds to a `tools/call`'s `_meta`, or to its result's `_meta`, by key. */
export interface PluginMeta {
  "muse/view"?: ViewOpen;
  "muse/tree"?: FirstTree;
}

/**
 * `muse/notifications/host/context-changed`, from the TUI: the whole current context, after
 * `notifications/initialized` and whenever a field changes. This push is not tied to a view.
 */
export interface TuiHostContext {
  /** The resolved theme. */
  theme: "light" | "dark";
  /** The terminal's resolved color support. */
  colorLevel: "none" | "ansi16" | "ansi256" | "truecolor";
  /** Whether the host requests reduced motion. */
  reducedMotion: boolean;
}

/**
 * An open view's ID, which the TUI makes each time it opens a view. The plugin's server echoes it, and the TUI drops a
 * message for a view that isn't open.
 * @minLength 1
 * @maxLength 128
 */
export type ViewInstance = string;

/**
 * A tree's version: a whole number from 1, which rises with each tree of a view.
 * @asType integer
 * @minimum 1
 * @maximum 9007199254740991
 */
export type TreeVersion = number;

/**
 * The version of a view's size: a whole number from 1, which rises each time the TUI gives the view a new size. A tree
 * that the plugin made for an older size still shows until the next one comes.
 * @asType integer
 * @minimum 1
 * @maximum 9007199254740991
 */
export type Geometry = number;

/**
 * A number of terminal cells inside a view.
 * @asType integer
 * @minimum 0
 */
export type ViewCells = number;

/**
 * In the `_meta` of the `tools/call` with which the TUI opens one of the plugin's views, on the view's tool. A `reply`
 * view's row gets a `ReplyView` in its pushes instead, since its tool is the model's, which the TUI never calls.
 */
export interface ViewOpen {
  instance: ViewInstance;
  /** Where the view opens: a TUI placement, or `sidePanel` for the TUI's side pane. */
  placement: TuiPlacement | "sidePanel";
  /** The width inside the view. */
  columns: ViewCells;
  /** The height inside the view. */
  rows: ViewCells;
  geometry: Geometry;
}

/**
 * In the `_meta` of the result of a view's tool: the view's first tree. A result without it shows a placeholder in the
 * view.
 */
export interface FirstTree {
  version: 1;
  tree: Tree;
}

/**
 * `muse/tree`, from the server: the next tree of one of its open views. The TUI paints it on its next frame. It drops a
 * tree whose version isn't higher than the view's last one, and one for a view that isn't open.
 */
export interface TreeUpdate {
  instance: ViewInstance;
  version: TreeVersion;
  tree: Tree;
  /**
   * For the row of a `reply` view, with the proposal `views.reply@1`: set on the tree that answers
   * `ui/notifications/tool-result`, the row's last. A tree that answers `ui/notifications/tool-input` can still arrive
   * after the TUI sent the result, so only this mark ends the row: the TUI then closes the instance with the reason
   * `done` and drops a later tree.
   */
  final?: true;
}

/** `muse/view-close`, from the server: closes one of its open views. The close of a view that is closed does nothing. */
export interface ViewClose {
  instance: ViewInstance;
}

/**
 * `muse/status`, from the server, with the `status` capability: sets or clears one of its status items, which the TUI
 * shows in its status bar and Muse Code Desktop in a row under the composer.
 */
export interface StatusUpdate {
  /** The `id` of one of the manifest's `contributes.statusItems`. */
  id: ContributionId;
  /** What the item says after its title. An empty text clears the item. Each app shows its first 48 characters. */
  text: string;
  /** `warning` and `error` add a mark, `!` and `✗`, and a color. */
  severity: "info" | "warning" | "error";
  /**
   * How long the text stays current, in milliseconds. After it, the item shows as stale until the plugin sets or clears
   * it again, or stops. With no `ttlMs`, the text stays current.
   * @asType integer
   * @minimum 1000
   * @maximum 86400000
   */
  ttlMs?: number;
}

/** `muse/notifications/views/element-used`, from the TUI: the person used an element of one of the plugin's views. */
export interface ElementUsed {
  instance: ViewInstance;
  /** The version of the tree that holds the element. */
  version: TreeVersion;
  /** The element's `key`. */
  key: ElementKey;
  /**
   * What the person did: `press` a `Button`, `input` text in an `Input` that sends changes (`change: "debounced"`) or
   * in a `TextArea` (`textarea@1`), `submit` an `Input` with Enter, or `select` a row of a selectable `List` or
   * `Table`, a node of a selectable `Tree`, an option of a `Select` or a tab of `Tabs`. `cursor`: the cursor rested for
   * 150 ms on a row of a selectable `List`, or a node of a selectable `Tree`, with `cursorEvents`. `expand` or
   * `collapse`: the person opened or closed a node of a `Tree`, or a collapsible `Box`. `escape`: the person pressed
   * Esc on a screen whose root `Box` claims it, and `key` is the box's. `exit`, with the proposal `terminal@1`: the
   * command of a `Terminal` ended by itself, and `key` is the terminal's. `key`: the person pressed one of the root
   * `Box`'s `keys` (`keys@1`), and `key` is the box's. `change`, with the proposal `form@1`: the person ticked or
   * cleared a `Checkbox`.
   */
  kind: "press" | "input" | "submit" | "select" | "cursor" | "expand" | "collapse" | "escape" | "exit" | "key" | "change";
  /**
   * The text of the `Input`, or of the `TextArea` with an LF between its lines, the `key` of the `List` or `Table`
   * row, of the `Tree` node or of the tab, the `value` of the `Select` option, or the word that the screen claims Esc
   * as: `back`, `cancel` or `pause`. For `key`, the pressed root key: one digit or letter, where an upper case letter
   * is Shift and the letter. None for `press`, nor for a collapsible `Box`, whose `key` is the event's. For `exit`: the
   * command's exit status as decimal text, as a shell gives it in `$?`. That is the exit code, 128 plus the signal's
   * number when a signal ended the command, 127 when the program was not found, and 126 when it could not start. For
   * `change`: `true` when the box is now ticked, `false` when it is now clear.
   */
  value?: string;
}

/** `muse/notifications/views/closed`, from the TUI: one of the plugin's views closed. */
export interface ViewClosed {
  instance: ViewInstance;
  /**
   * Why: `person`, the person closed it. `replaced`, another view took its place. `stopped`, the plugin is stopping.
   * `session-changed`, the person went to another session. `done`, the call of a `reply` view's row ended, and the row
   * keeps the tree that it shows.
   */
  reason: "person" | "replaced" | "stopped" | "session-changed" | "done";
}

/**
 * `muse/notifications/views/resized`, from the TUI: one of the plugin's views has a new size, 250 ms after the size
 * stops changing.
 */
export interface ViewResized {
  instance: ViewInstance;
  /** The width inside the view. */
  columns: ViewCells;
  /** The height inside the view. */
  rows: ViewCells;
  geometry: Geometry;
}

/**
 * `muse/notifications/views/tree-refused`, from the TUI: it refused a tree of one of the plugin's views, and the view
 * keeps its last good tree.
 */
export interface TreeRefused {
  instance: ViewInstance;
  /** The version of the refused tree. */
  version: TreeVersion;
  /** Why, in words for the plugin's author. */
  reason: string;
}

/** The row of a `reply` view that a push concerns. */
export interface ReplyRowMeta {
  "muse/view": ReplyView;
}

/**
 * The row of the call of a `reply` view's tool, in the `_meta` of `ui/notifications/tool-input` and
 * `ui/notifications/tool-result`. A `tools/call`'s `ViewOpen` never names a row.
 */
export interface ReplyView {
  /** The `reply` view that the row shows: its `id` in the manifest. */
  view: ContributionId;
  instance: ViewInstance;
  /** Always `reply`: the view shows in the row of the call. */
  placement: "reply";
  /** The width inside the row. */
  columns: ViewCells;
  /** The height inside the row. */
  rows: ViewCells;
  geometry: Geometry;
}

/**
 * `ui/notifications/tool-input`, from the TUI, with the proposal `views.reply@1`: the model called the tool of one of the
 * plugin's `reply` views, and the TUI opened an instance of the view in the row of the call. `arguments` are the call's,
 * as MCP Apps gives them to a page. The server answers with `muse/tree` for the instance, and the TUI shows the newest
 * tree under its own header of the row. The row is static: it takes no focus or keys, and the TUI sends no
 * `muse/notifications/views/element-used` for it.
 */
export interface ReplyToolInput {
  arguments: { [key: string]: unknown };
  _meta: ReplyRowMeta;
}

/**
 * `ui/notifications/tool-result`, from the TUI, with the proposal `views.reply@1`: the call of a `reply` view's row ended
 * with this result, as MCP Apps gives it to a page. The server answers with a `muse/tree` that carries `final`, the
 * row's last tree: the TUI then closes the instance with the reason `done`. For a call that ends with no result, the TUI
 * sends none and closes the instance with `done`, and the row keeps the TUI's own view of the call.
 */
export interface ReplyToolResult {
  /** The result's content blocks, as MCP's `CallToolResult` holds them. */
  content: { type: string; [field: string]: unknown }[];
  structuredContent?: { [key: string]: unknown };
  isError?: boolean;
  _meta: ReplyRowMeta;
}

/**
 * Who wrote a message of a model call: `user` is the person, as the plugin speaks for them, and `assistant` is the
 * model.
 */
export type ModelRole = "user" | "assistant";

/** One message of a model call. */
export interface ModelMessage {
  role: ModelRole;
  text: string;
}

/**
 * `muse/model/complete`, from the server, with the capability `model` and the proposal `model@1`, which only some
 * builds of Muse Code serve: one completion of the person's model, on their model allowance. The model gets only
 * `system` and `messages`: no thread, no project, no file, no tool and no instructions of Muse Code's. `system` and the
 * messages' texts together hold at most 12,000 characters. The app refuses a request past a bound with the error
 * `tooLarge`, and a plugin that used its budget for the day with `budgetExceeded`.
 */
export interface ModelComplete {
  /**
   * The conversation so far, oldest first. The first and the last message are the person's (`user`).
   * @minItems 1
   * @maxItems 32
   */
  messages: ModelMessage[];
  /** The instructions for the model. */
  system?: string;
  /**
   * The most tokens that the completion may use. The model's hidden reasoning counts too, so ask for at least 256 for
   * a short answer.
   * @asType integer
   * @minimum 1
   * @maximum 1024
   */
  maxTokens: number;
  /** MCP's `_meta` of a request: the app reads none of its keys. */
  _meta?: { [key: string]: unknown };
}

/**
 * Why the completion stopped: `end`, the model ended it, or `maxTokens`, it reached the request's `maxTokens`. A
 * `maxTokens` stop with an empty `text` means that the model's reasoning used the whole budget.
 */
export type ModelStopReason = "end" | "maxTokens";

/** The tokens of one model call, as the model's provider counts them. */
export interface ModelUsage {
  /**
   * @asType integer
   * @minimum 0
   */
  inputTokens: number;
  /**
   * @asType integer
   * @minimum 0
   */
  outputTokens: number;
}

/** The answer to `muse/model/complete`: the completion. */
export interface ModelCompletion {
  text: string;
  stopReason: ModelStopReason;
  /** Absent when the model's provider counted no tokens for the call. */
  usage?: ModelUsage;
}

/** MCP's `_meta` of a request: the app reads none of its keys. */
export interface RequestMeta {
  [key: string]: unknown;
}

/** What a read or a subscription asks for, each with the capability of its name: `data.projects`, `data.turns` or `data.toolCalls`. */
export type DataResource = "projects" | "turns" | "toolCalls";

/** The members of a read: the records' version, and the page. */
interface PageRequest {
  /** The version of the records: 1. */
  version: 1;
  /** The `nextCursor` of the answer before, for the same request. */
  cursor?: string;
  /**
   * How many records the page holds at most: 50 when it is absent. The app refuses a `limit` outside 1 to 200.
   * @asType integer
   * @minimum 1
   * @maximum 200
   */
  limit?: number;
  _meta?: RequestMeta;
}

/** A filter of the picked projects: `projects` takes none, so the filter is empty. */
export interface ProjectFilter {}

/** Which turns: each member that the filter has must match. */
export interface TurnFilter {
  /** The `uri` of a picked project. */
  project?: string;
  /** A thread's opaque ID, as the `thread` of a record or the `thread.id` of a call. */
  thread?: string;
  /** An RFC 3339 time: the turns that started at it or after it. The app refuses a `since` in another form. */
  since?: string;
  outcome?: TurnOutcome;
}

/** Which tool calls: each member that the filter has must match. */
export interface ToolCallFilter {
  /** The `uri` of a picked project. */
  project?: string;
  /** A thread's opaque ID. */
  thread?: string;
  /** A turn's opaque ID, as the `id` of a turn record. */
  turn?: string;
  /** An RFC 3339 time: the tool calls that started at it or after it. The app refuses a `since` in another form. */
  since?: string;
  /** A tool's name. */
  tool?: string;
}

/**
 * `muse/data/read`, from the server, with the capability of its `resource`: one page of the records, newest first, from
 * the threads in the projects that the person picked on the plugin's card. These are projects on this computer and,
 * unless the manifest sets `connectedMachines` to `false`, on connected machines. A filter that names an unknown or
 * unpicked project, or an ID that the app didn't give, matches nothing.
 */
export type DataRead = ProjectsRead | TurnsRead | ToolCallsRead;

export interface ProjectsRead extends PageRequest {
  resource: "projects";
  filter?: ProjectFilter;
}

export interface TurnsRead extends PageRequest {
  resource: "turns";
  filter?: TurnFilter;
}

export interface ToolCallsRead extends PageRequest {
  resource: "toolCalls";
  filter?: ToolCallFilter;
}

/** The answer to `muse/data/read`: one page of the records of the resource that the read named. */
export interface DataPage {
  /** The version of the records: 1. */
  version: 1;
  records: DataProject[] | DataTurn[] | DataToolCall[];
  /** The cursor of the next page, for the same request; null after the last page. */
  nextCursor: string | null;
}

/**
 * `muse/data/subscribe`, from the server, with the capability of its `resource`: the changes of the records that the
 * filter matches, as `muse/notifications/data/changed` pushes. A plugin holds at most 8 subscriptions.
 */
export type DataSubscribe = ProjectsSubscribe | TurnsSubscribe | ToolCallsSubscribe;

export interface ProjectsSubscribe {
  resource: "projects";
  /** The version of the records: 1. */
  version: 1;
  filter?: ProjectFilter;
  _meta?: RequestMeta;
}

export interface TurnsSubscribe {
  resource: "turns";
  /** The version of the records: 1. */
  version: 1;
  filter?: TurnFilter;
  _meta?: RequestMeta;
}

export interface ToolCallsSubscribe {
  resource: "toolCalls";
  /** The version of the records: 1. */
  version: 1;
  filter?: ToolCallFilter;
  _meta?: RequestMeta;
}

/** The answer to `muse/data/subscribe`. */
export interface DataSubscription {
  /** The subscription's opaque ID, which its pushes and `muse/data/unsubscribe` name. */
  subscription: string;
}

/** `muse/data/unsubscribe`, from the server: ends a subscription. An unknown one answers `{}` too. */
export interface DataUnsubscribe {
  subscription: string;
  _meta?: RequestMeta;
}

/**
 * `muse/notifications/data/changed`, from the app: records of a subscription that changed, newest first, each one whole,
 * at most 4 pushes a second. With `reset`, `records` is empty, and the server reads again: more changes came than one
 * push holds, or the person changed the picked projects.
 */
export interface DataChanged {
  subscription: string;
  /**
   * @asType array
   * @maxItems 64
   */
  records: DataProject[] | DataTurn[] | DataToolCall[];
  reset?: true;
}

/** A project that the person picked on the plugin's card. */
export interface DataProject {
  /**
   * The folder as a URI, each part of the path percent-encoded: `file://` on this computer, and `ssh://<machine>/<path>`
   * on a connected machine, where `<machine>` is the machine's `id`, as in `Machine`.
   */
  uri: string;
  /** The folder's name: the last part of its path. */
  name: string;
  /** When a thread in it last did something, as an RFC 3339 time; null when the app doesn't know. */
  lastActivityAt: string | null;
}

/** How a turn stands: `running` until it ends. */
export type TurnOutcome = "running" | "completed" | "failed" | "cancelled";

/** A turn of a thread in a picked project, without what it says. */
export interface DataTurn {
  /** The turn's opaque ID. */
  id: string;
  /** Its thread's opaque ID, as the `thread.id` of a call. */
  thread: string;
  /** The `uri` of the picked project that holds the thread. */
  project: string;
  /** When it started, as an RFC 3339 time; null when the app doesn't know. */
  startedAt: string | null;
  /** When it ended, as an RFC 3339 time; null while it runs. */
  endedAt: string | null;
  outcome: TurnOutcome;
}

/** How a tool call stands: `running` until it ends, and `denied` when the person refused it. */
export type ToolCallOutcome = "running" | "succeeded" | "failed" | "cancelled" | "denied";

/** A tool call of a turn in a picked project, without what it reads or writes. */
export interface DataToolCall {
  /** The tool call's opaque ID. */
  id: string;
  /** Its turn's opaque ID. */
  turn: string;
  /** Its thread's opaque ID. */
  thread: string;
  /** The `uri` of the picked project that holds the thread. */
  project: string;
  /**
   * The tool's name.
   * @maxLength 128
   */
  tool: string;
  /** When it started, as an RFC 3339 time; null when the app doesn't know. */
  startedAt: string | null;
  /** When it ended, as an RFC 3339 time; null while it runs. */
  endedAt: string | null;
  outcome: ToolCallOutcome;
}

/** The hook and the event of a hook call, in the call's `_meta["muse/hook"]`. */
export interface HookCall {
  /** The hook's ID, its `contributes.hooks[].id`. */
  id: string;
  event: HookEvent;
}

/** A hook call's arguments at each event. */
export interface HookInputs {
  "session-start"?: SessionStartInput;
  "prompt-submit"?: PromptSubmitInput;
  "tool-pre"?: ToolPreInput;
  "tool-post"?: ToolPostInput;
  "turn-complete"?: TurnCompleteInput;
  "pre-compact"?: PreCompactInput;
  "post-compact"?: PostCompactInput;
}

/** A session started. */
export interface SessionStartInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /**
   * Why the session started: a new session, a session that the person resumed, a cleared session, the session after a
   * summary of the conversation, or a fork. Absent when the app does not say.
   */
  source?: "startup" | "resume" | "clear" | "compact" | "fork";
}

/** The person sent a prompt, before the agent reads it. */
export interface PromptSubmitInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /** The ID of the turn that the prompt starts. */
  turn: string;
  /** The prompt's text, as the person wrote it, or as the hook before this one wrote it. */
  prompt: string;
}

/** A tool call that the hook's `matcher` names, before the tool runs. */
export interface ToolPreInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /** The turn's ID. */
  turn: string;
  /** The tool's name. */
  tool: string;
  /** The tool's input, as the agent wrote it, or as the hook before this one wrote it. */
  input: { [key: string]: unknown };
}

/** A tool call that the hook's `matcher` names, after the tool ran. */
export interface ToolPostInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /** The turn's ID. */
  turn: string;
  /** The tool's name. */
  tool: string;
  /** The tool's input, as it ran. */
  input: { [key: string]: unknown };
  /** What the tool gave back, as the agent reads it. */
  result: unknown;
}

/** A turn ended. */
export interface TurnCompleteInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /** The turn's ID. */
  turn: string;
}

/** The conversation is about to be summarized to save space. */
export interface PreCompactInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /** The turn's ID. */
  turn: string;
  /** Who started the summary: the app, to save space, or the person. */
  source: "automatic" | "manual";
  /** The trigger of an automatic summary. Only when `source` is `automatic`. */
  trigger?: "soft" | "hard";
  /** The instructions that the person sent with the summary. Only when `source` is `manual` and the person sent text. */
  instructions?: string;
}

/** The conversation was summarized to save space. */
export interface PostCompactInput {
  /** The plugin's own ID for the session: the thread ID that its command calls carry, never the session's ID. */
  session: string;
  /** The turn's ID. */
  turn: string;
  /** Who started the summary: the app, to save space, or the person. */
  source: "automatic" | "manual";
  /** The trigger of an automatic summary. Only when `source` is `automatic`. */
  trigger?: "soft" | "hard";
}

/**
 * A hook call's answer at each event, in the tool result's `structuredContent`. A timeout, a failed call, an answer that
 * its event doesn't allow, and an answer longer than 128 KiB as JSON each count as `continue`.
 */
export interface HookAnswers {
  "session-start"?: SessionStartAnswer;
  "prompt-submit"?: PromptSubmitAnswer;
  "tool-pre"?: ToolPreAnswer;
  "tool-post"?: ToolPostAnswer;
  "turn-complete"?: TurnCompleteAnswer;
  "pre-compact"?: PreCompactAnswer;
  "post-compact"?: PostCompactAnswer;
}

/**
 * Text that the model reads with the turn. At one event, the plugin hooks' contexts together hold at most 256,000
 * characters, in the order that the hooks run: from the first hook whose context would pass that total, each hook that
 * adds a context counts as `continue`.
 * @maxLength 64000
 */
export type HookContext = string;

/**
 * Words that the person sees: why the hook stopped the call, the prompt, the summary or the turn, or what it asks.
 * @minLength 1
 * @maxLength 1000
 */
export type HookReason = string;

/** Go on. */
export interface ContinueAnswer {
  answer: "continue";
}

/** Go on, and add text that the model reads. */
export interface ContextAnswer {
  answer: "continue";
  context?: HookContext;
}

/** Don't run the tool call. */
export interface DenyAnswer {
  answer: "deny";
  reason: HookReason;
}

/** Ask the person whether the tool call runs. */
export interface AskAnswer {
  answer: "ask";
  reason: HookReason;
}

/** Run the tool call with this input, which the next hook gets and the approval rules check again. */
export interface RewriteInputAnswer {
  answer: "rewrite";
  input: { [key: string]: unknown };
}

/** Send this prompt in place of the person's, and add text that the model reads. */
export interface RewritePromptAnswer {
  answer: "rewrite";
  /**
   * The new prompt.
   * @maxLength 65536
   */
  prompt: string;
  context?: HookContext;
}

/** Don't send the prompt. */
export interface BlockAnswer {
  answer: "block";
  reason: HookReason;
}

/** Summarize the conversation, with advice for the summary or a note for the person. */
export interface PreCompactContinueAnswer {
  answer: "continue";
  /**
   * Advice for the summary, which the model reads. The app cuts a longer one at 64,000 characters, and the advice of
   * all hooks together, command hooks' advice first, at 256,000 characters, each cut with a truncation marker and a
   * warning. Blank text adds nothing.
   */
  context?: string;
  /**
   * A note that only the person sees. The app cleans and redacts it, and cuts a longer one inside 1,000 characters with
   * a truncation marker. Blank text shows nothing.
   */
  systemMessage?: string;
}

/** Go on after the summary, with a note for the person. */
export interface PostCompactContinueAnswer {
  answer: "continue";
  /**
   * A note that only the person sees. The app cleans and redacts it, and cuts a longer one inside 1,000 characters with
   * a truncation marker. Blank text shows nothing.
   */
  systemMessage?: string;
}

/** Don't summarize the conversation, or stop the rest of the turn after the summary. */
export interface CompactionBlockAnswer {
  answer: "block";
  reason: HookReason;
  /**
   * A note that only the person sees. The app cleans and redacts it, and cuts a longer one inside 1,000 characters with
   * a truncation marker. Blank text shows nothing.
   */
  systemMessage?: string;
}

/** At `session-start`: go on, with text that the model reads. */
export type SessionStartAnswer = ContextAnswer;
/** At `prompt-submit`: go on, change the prompt, or stop it. */
export type PromptSubmitAnswer = ContextAnswer | RewritePromptAnswer | BlockAnswer;
/** At `tool-pre`: go on, stop the call, ask the person, or change the call's input. A hook never approves a call. */
export type ToolPreAnswer = ContinueAnswer | DenyAnswer | AskAnswer | RewriteInputAnswer;
/** At `tool-post`: go on, with text that the model reads. */
export type ToolPostAnswer = ContextAnswer;
/** At `turn-complete`: go on. The hook only sees the event. */
export type TurnCompleteAnswer = ContinueAnswer;
/** At `pre-compact`: summarize the conversation, with advice for the summary, or stop the summary. */
export type PreCompactAnswer = PreCompactContinueAnswer | CompactionBlockAnswer;
/** At `post-compact`: go on, or stop the rest of the turn. */
export type PostCompactAnswer = PostCompactContinueAnswer | CompactionBlockAnswer;

/**
 * `muse/sessions/list`, from the server, with the capability `sessions.read`: the Muse sessions that run on this computer,
 * as the session registry has them, with the TUI's own session and its side chats. A TUI that can't read the session
 * registry answers -32603, and its message says how to see the error.
 */
export interface SessionsList {
  _meta?: RequestMeta;
}

/** The answer to `muse/sessions/list`. */
export interface SessionsListAnswer {
  sessions: SessionRecord[];
}

/**
 * `muse/sessions/subscribe`, from the server, with the capability `sessions.read`. With no `session`, it follows the list:
 * `muse/notifications/sessions/changed` gives the whole list as soon as a read has it, and again when a session starts or
 * ends, when a listed fact other than `lastActivityAt` changes, or when the TUI's own session changes. With a `session`,
 * it follows that session: `muse/notifications/sessions/events` gives its history from its newest compaction, then its
 * live events. A plugin holds at most 64 subscriptions, and one more gets `tooLarge` (-31801) with the limit 64.
 */
export interface SessionsSubscribe {
  /**
   * The ID of the session to follow, as `muse/sessions/list` gives it.
   * @minLength 1
   */
  session?: string;
  _meta?: RequestMeta;
}

/** The answer to `muse/sessions/subscribe`, which comes before the first push of the subscription. */
export interface SessionsSubscription {
  /** The subscription's opaque ID, which its pushes and `muse/sessions/unsubscribe` name. */
  subscription: string;
}

/** `muse/sessions/unsubscribe`, from the server: ends a subscription. An unknown or ended one answers `{}` too. */
export interface SessionsUnsubscribe {
  subscription: string;
  _meta?: RequestMeta;
}

/**
 * `muse/notifications/sessions/changed`, from the TUI, for a subscription that follows the list: the whole list, or a
 * read that failed while the TUI keeps no list. A push that the plugin's full event queue refuses does not come again:
 * the next read gives the subscription the list of that read.
 */
export type SessionsChanged = SessionsListed | SessionsListUnread;

/** A push with the whole list. */
export interface SessionsListed {
  subscription: string;
  /** The whole list. */
  sessions: SessionRecord[];
  error?: never;
}

/**
 * A push after a read whose scan of the session registry failed while the TUI keeps no list of an earlier read. Each
 * such read sends one. The subscription stays, and the next read that works sends the whole list.
 */
export interface SessionsListUnread {
  subscription: string;
  sessions: null;
  /**
   * The words of the -32603 error that a `muse/sessions/list` request gets for the same fault.
   * @minLength 1
   */
  error: string;
}

/**
 * `muse/notifications/sessions/events`, from the TUI, for a subscription of one session. The first pushes give each
 * dialog that waits, then the history from the session's newest compaction, and they end with a `state` event. Live
 * events follow, oldest first. A push holds at most 64 events and at most 262,144 UTF-16 code units of JSON, and a
 * larger event goes alone.
 */
export interface SessionsEvents {
  subscription: string;
  /**
   * The events of the push.
   * @maxItems 64
   */
  events: SessionEvent[];
  /** The first push of the history that the TUI reads again, after events came faster than the plugin took them. */
  reset?: true;
  /** The last push of the subscription, with no events: its feed couldn't start, or it stopped. */
  ended?: true;
  reason?: SessionFeedEnd;
}

/**
 * Why a subscription of one session ended: `unknown` when no running session has the ID, `unreachable` when the TUI
 * can't reach the session's host, and `refused` when that host refused the feed.
 */
export type SessionFeedEnd = "unknown" | "unreachable" | "refused";

/** An event of a session. Its `at` is when it happened, as an RFC 3339 time, or null when the TUI doesn't know. */
export type SessionEvent =
  | SessionTurnStarted
  | SessionTurnEnded
  | SessionMessage
  | SessionTool
  | SessionCompaction
  | SessionApproval
  | SessionApprovalSettled
  | SessionQuestion
  | SessionQuestionSettled
  | SessionUsage
  | SessionStateEvent;

/** A turn started. */
export interface SessionTurnStarted {
  type: "turnStarted";
  at: string | null;
  /** The turn's ID. */
  turn: string | null;
}

/** A turn ended. */
export interface SessionTurnEnded {
  type: "turnEnded";
  at: string | null;
  turn: string | null;
  /** How it ended, as MSP names it: `completed`, `failed` or `cancelled`. A newer host can send another word. */
  outcome: string | null;
}

/** A message of the person or of the agent, when it completes. */
export interface SessionMessage {
  type: "message";
  at: string | null;
  /** The ID of the message's item. */
  item: string | null;
  turn: string | null;
  role: "user" | "agent";
  /** The text, cut at 65,536 bytes as UTF-8. */
  text: string;
  truncated?: true;
}

/** A tool call, when it starts and when it ends. */
export interface SessionTool {
  type: "tool";
  at: string | null;
  item: string | null;
  turn: string | null;
  /** The tool's name. */
  tool: string | null;
  /** The input, cut at 8,192 bytes as UTF-8. */
  input: string;
  /** The output or the failure, cut at 8,192 bytes as UTF-8. Null while the call runs, or when it has none. */
  output: string | null;
  /** `unknown` stands for an MSP status that the TUI doesn't know. */
  outcome: "running" | "succeeded" | "failed" | "cancelled" | "denied" | "unknown";
  /** The input or the output was cut. */
  truncated?: true;
}

/** A compaction of the session's context. */
export interface SessionCompaction {
  type: "compaction";
  at: string | null;
  item: string | null;
}

/** An approval that waits for an answer. A dialog that the history holds too comes twice, and the newer one wins. */
export interface SessionApproval {
  type: "approval";
  at: string | null;
  /** The dialog's ID. */
  dialog: string;
  turn: string | null;
  tool: string | null;
  /** The tool's input, cut at 8,192 bytes as UTF-8. */
  input: string;
  choices: SessionApprovalChoice[];
  truncated?: true;
}

/** A choice of an approval. */
export interface SessionApprovalChoice {
  id: string | null;
  label: string | null;
  /** What the choice decides, as MSP names it, such as `approved` or `denied`. A newer host can send another word. */
  decision: string | null;
}

/** An approval settled. */
export interface SessionApprovalSettled {
  type: "approvalSettled";
  at: string | null;
  dialog: string | null;
  /** The decision, as MSP names it. */
  decision: string | null;
}

/** A question that waits for an answer. A dialog that the history holds too comes twice, and the newer one wins. */
export interface SessionQuestion {
  type: "question";
  at: string | null;
  dialog: string;
  turn: string | null;
  questions: SessionAskedQuestion[];
}

/** One question of a dialog. */
export interface SessionAskedQuestion {
  id: string | null;
  header: string | null;
  text: string | null;
  /** The person can choose more than one option. */
  multiple: boolean;
  options: SessionAskedOption[];
}

/** An option of a question. */
export interface SessionAskedOption {
  label: string | null;
  description: string | null;
}

/** A question settled. */
export interface SessionQuestionSettled {
  type: "questionSettled";
  at: string | null;
  dialog: string | null;
  /** How it settled, as MSP names it, such as `answered` or `cancelled`. A newer host can send another word. */
  outcome: string | null;
}

/** The session's token totals and its context use. */
export interface SessionUsage {
  type: "usage";
  at: string | null;
  input: SessionTokens;
  output: SessionTokens;
  cacheRead: SessionTokens;
  cacheWrite: SessionTokens;
  /** Null before the session's host gives it. */
  context: SessionContextUse | null;
}

/** The tokens in the context, and the size of the context window. */
export interface SessionContextUse {
  used: SessionTokens;
  /** The size of the context window in tokens, a whole number, or null when the session's host doesn't give it. */
  window: SessionTokens | null;
}

/**
 * A count of tokens.
 * @asType integer
 */
export type SessionTokens = number;

/** The session's state changed. The last push of the history ends with one. */
export interface SessionStateEvent {
  type: "state";
  at: string | null;
  state: SessionState;
}

/** How a session stands: `waiting` while a dialog waits for an answer, `running` while a turn runs, and `idle` after. */
export type SessionState = "idle" | "running" | "waiting";

/** The approval mode of a session, as MSP names it. */
export type ApprovalMode = "allowAll" | "onRequest" | "promptUnmatched" | "denyUnmatched";

/** A Muse session that runs on this computer. A fact that the TUI can't read is null. */
export interface SessionRecord {
  /**
   * The session's ID.
   * @minLength 1
   */
  id: string;
  /** The session's name. */
  name: string | null;
  /** The session's folder. */
  folder: string | null;
  /** The TUI's own session, or a side chat of it. */
  own: boolean;
  /** The session registry names a socket of the session's host, so the TUI can reach the session. */
  attachable: boolean;
  state: SessionState | null;
  /** The ID of the session's model. */
  model: string | null;
  /** The git branch of the session's folder. */
  branch: string | null;
  /** The folder of the session's worktree, when the session runs in one. */
  worktree: string | null;
  /** When the session last did something, as an RFC 3339 time. */
  lastActivityAt: string | null;
  mode: ApprovalMode | null;
}

/**
 * `muse/sessions/send`, from the server, with the capability `sessions.control`: sends `text` to the session as a
 * message. The session's transcript shows "From plugin <display name>: <text>", and its model gets only the text. A call
 * that names the TUI's own session, or a side chat of it, gets `sessionRefused` with the reason `own`. In any 60 s, a
 * plugin sends at most 60 messages and answers, and one more gets `rateLimited` (-31804). The answer is `{}`.
 */
export interface SessionsSend {
  /**
   * The session's ID, as `muse/sessions/list` gives it.
   * @minLength 1
   */
  session: string;
  /**
   * The message: at most 32,768 bytes as UTF-8. A longer one gets `tooLarge` (-31801) with the limit 32768.
   * @minLength 1
   * @maxLength 32768
   */
  text: string;
  /** While a turn runs: `queue`, the default, runs the message after that turn, and `steer` gives it to the running turn. */
  ifBusy?: "queue" | "steer";
  _meta?: RequestMeta;
}

/**
 * `muse/sessions/answer`, from the server, with the capability `sessions.control`: answers the questions of a dialog that
 * waits in the session. The first answer wins, and a later one gets `sessionRefused` with the reason `noDialog`. A plugin
 * can't answer an approval: only the person's press on a `Button` bound to it does, and an answer with a `choice`
 * gets -32602. An answer counts toward the 60 messages and answers of any 60 s. The answer is `{}`.
 */
export interface SessionsAnswer {
  /**
   * The session's ID.
   * @minLength 1
   */
  session: string;
  /**
   * The ID of the dialog that waits in the session.
   * @minLength 1
   */
  dialog: string;
  /**
   * The replies to the questions of the dialog.
   * @minItems 1
   */
  answers: QuestionReply[];
  _meta?: RequestMeta;
}

/** The reply to one question of a dialog: the labels of its chosen options, a free text, or both. */
export type QuestionReply = OptionsReply | TextReply;

/** A reply with one or more chosen options, and an optional free text. */
export interface OptionsReply {
  /**
   * The question's ID.
   * @minLength 1
   */
  question: string;
  /**
   * The labels of the chosen options: one or more.
   * @minItems 1
   */
  options: OptionLabel[];
  /**
   * A free reply: at most 500 Unicode code points, the bound of MSP. A longer one gets `tooLarge` (-31801) with the
   * limit 500.
   * @minLength 1
   * @maxLength 500
   */
  text?: string;
}

/** A reply with a free text, and the chosen options, if any. */
export interface TextReply {
  /**
   * The question's ID.
   * @minLength 1
   */
  question: string;
  /** The labels of the chosen options. */
  options?: OptionLabel[];
  /**
   * A free reply: at most 500 Unicode code points, the bound of MSP. A longer one gets `tooLarge` (-31801) with the
   * limit 500.
   * @minLength 1
   * @maxLength 500
   */
  text: string;
}

/**
 * The label of an option of a question, as the question gives it.
 * @minLength 1
 */
export type OptionLabel = string;

/**
 * `muse/sessions/start`, from the server, with the capability `sessions.control`: starts a session in a new host of its
 * own on this computer, and sends `prompt` as its first message. The host outlives the TUI, and any Muse app can open the
 * session. The host has 30 s to start, and then the rest of the start has 30 s. A start that fails gets
 * `sessionRefused`, and its message says what to do. In any 60 s, a plugin starts at most 8 sessions, and one more gets
 * `rateLimited` (-31804). The answer is `SessionsStarted`.
 */
export interface SessionsStart {
  /**
   * The first message: at most 32,768 bytes as UTF-8. A longer one gets `tooLarge` (-31801) with the limit 32768.
   * @minLength 1
   * @maxLength 32768
   */
  prompt: string;
  /**
   * The session's folder, as an absolute path. Without it, the folder of the TUI.
   * @minLength 1
   */
  folder?: string;
  /** The session's worktree: a new one, or one that exists. Without it, the session runs in no worktree. */
  worktree?: NewWorktree | ExistingWorktree;
  /**
   * The ID of the session's model. Without it, the default model.
   * @minLength 1
   */
  model?: string;
  /**
   * The session's approval mode. The new host refuses a mode that the person's settings or the managed policy don't
   * allow, with `sessionRefused` and the reason `refused`. Without it, the default mode.
   */
  mode?: ApprovalMode;
  _meta?: RequestMeta;
}

/** A new worktree for a started session, from the git ref `base`, or from HEAD without it. */
export interface NewWorktree {
  /** @minLength 1 */
  base?: string;
}

/** A worktree that exists, for a started session. */
export interface ExistingWorktree {
  /**
   * The worktree's folder, as an absolute path.
   * @minLength 1
   */
  path: string;
}

/** The answer to `muse/sessions/start`. */
export interface SessionsStarted {
  /**
   * The ID of the new session.
   * @minLength 1
   */
  session: string;
}

/**
 * `muse/sessions/stop`, from the server, with the capability `sessions.control`: stops the turn that runs in the
 * session, and the turns that sends of this TUI queued there. The turns that other apps queued stay, and the session
 * stays on this computer. A stop counts toward no rate. The answer is `{}`.
 */
export interface SessionsStop {
  /**
   * The session's ID.
   * @minLength 1
   */
  session: string;
  _meta?: RequestMeta;
}

/**
 * Why a session refuses an act, in `sessionRefused`. `own`: the TUI's own session, or a side chat of it. `unknown`: no
 * running session has the ID. `unreachable`: the TUI can't reach the session's host. `noDialog`: the dialog doesn't wait
 * now, so an earlier answer won. `refused`: the session's host refused the act. A plugin reads these as an open set.
 */
export type SessionRefusedReason = "own" | "unknown" | "unreachable" | "noDialog" | "refused";

/**
 * `muse/plugins/call`, from the server: one MSP plugin method that the TUI sends to the host of the session that it
 * shows. With the capability `plugins.read`: `plugin/list` and `plugin/marketplaceList`. With the capability
 * `plugins.manage`: `plugin/install` with a `marketplace` target, `plugin/setEnabled` and
 * `plugin/marketplaceUpdate`. No build serves `plugins.manage` yet, so the TUI sends no write. Where a build serves it, a
 * write needs the person's press in one of the plugin's views just before, else it gets `notPersonCaused`, and then the
 * person's confirm in the TUI. One confirm shows at a time: a write that comes while one shows gets `rateLimited`. The
 * answer is the method's MSP result, as the host sent it. A method off the list, a `sessionId` or a `commandId` in
 * `params`, or another install target gets -32602. A person who cancels the confirm gives `declined`, and a host that
 * refuses gives `hostRefused`. A request that waits when the person switches to another session, or that the TUI has no
 * MSP session for, gets -32603, whose message says why. The TUI never sends `plugin/approve`, `plugin/remove`, an
 * install from a folder or a package, or a marketplace add or remove.
 */
export interface PluginsCall {
  /**
   * The MSP method, such as `plugin/list`.
   * @minLength 1
   */
  method: string;
  /** The method's MSP params without `sessionId` and `commandId`, which the TUI fills: its session, and a new command for a write. */
  params?: { [key: string]: unknown };
  _meta?: RequestMeta;
}

/** The answer to `muse/plugins/call`: the method's MSP result, as the host sent it. */
export type PluginsCallAnswer = { [key: string]: unknown };

/**
 * `muse/plugins/review`, from the server, with the capability `plugins.read` and the person's press in one of the
 * plugin's views just before, else it gets `notPersonCaused`: opens the TUI's own review of the plugin `id`, its page in
 * `/plugins`, where the person approves or rejects it. The answer is `{}` once the page shows. The plugin hears nothing
 * of what the person decides.
 */
export interface PluginsReview {
  /**
   * The plugin, as a `plugin/list` row names it.
   * @minLength 1
   */
  id: string;
  _meta?: RequestMeta;
}

/**
 * `muse/notifications/plugins/changed`, from the TUI, to a plugin with the capability `plugins.read`: one plugin change
 * of the session that the TUI shows, as the host sent it. No build sends this push yet. A push with no `notice`, after a
 * session switch or a new host connection, asks the plugin to read again.
 */
export interface PluginsChanged {
  notice?: PluginsNotice;
}

/** One MSP notice of the host: `plugin/changed`, `plugin/removed` or `plugin/marketplaceChanged`, with its params. */
export interface PluginsNotice {
  /** @minLength 1 */
  method: string;
  params: { [key: string]: unknown };
}
