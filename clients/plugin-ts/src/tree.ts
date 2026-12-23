// @muse-code/sdk/plugin/tree, the widget trees of the Muse terminal app: one function for each of the 24 elements, which returns the JSON
// element of the schema's type, and `h` and `Fragment`, which JSX calls with `"jsx": "react"`, `"jsxFactory": "h"` and
// `"jsxFragmentFactory": "Fragment"`. A tree is data: the TUI paints it, and no code of the plugin runs in the TUI. An
// element's handlers, such as `onPress`, stay in the plugin: the SDK leaves them out of the tree that it sends. The
// composite states `EmptyState`, `LoadingState` and `ErrorState` expand to those elements. `router` keeps the screens
// of one view as a stack, with a breadcrumb line and Esc as back.

import type { BarChartElement, BoxElement, ButtonElement, CheckboxElement, CodeElement, DiffElement, DividerElement, ElementKey, GaugeElement, InputElement, LinkElement, ListElement, LogViewElement, MarkdownElement, MeterElement, ProgressElement, SelectElement, SparklineElement, SplitElement, TableElement, TabsElement, TerminalElement, TextAreaElement, TextElement, TextSpan, ToolName, Tree, TreeElement, TreeViewElement } from "./manifest.generated.ts";

/** What a box holds: an element, a list of children, or nothing (`null`, `undefined`, `true` or `false`). */
export type Child = TreeElement | readonly Child[] | null | undefined | boolean;

/** An element's props: its fields, less `type`. */
type Props<E> = Omit<E, "type">;

/**
 * A box's props: `children` takes what JSX gives it, which the box flattens. A collapsible box needs a `title` and a
 * `key`, and its `onExpand` and `onCollapse` run when the person opens or closes it. A root box that claims Esc with
 * `escape` needs a `key`, and its `onEscape` gets the word. A root box with `keys` (`keys@1`) needs a `key`, and its
 * `onKey` gets the pressed key.
 */
export type BoxProps = Omit<BoxElement, "type" | "children"> & { children?: Child } & ({ collapsible: true; key: ElementKey; title: string; onExpand?(): unknown; onCollapse?(): unknown } | { collapsible?: false; onExpand?: undefined; onCollapse?: undefined }) & ({ escape: NonNullable<BoxElement["escape"]>; key: ElementKey; onEscape?(word: NonNullable<BoxElement["escape"]>): unknown } | { escape?: undefined; onEscape?: undefined }) & ({ log: NonNullable<BoxElement["log"]>; key: ElementKey } | { log?: undefined }) & ({ keys: NonNullable<BoxElement["keys"]>; key: ElementKey; onKey?(key: string): unknown } | { keys?: undefined; onKey?: undefined });
/**
 * A list's props. A selectable list needs a `key`, as the schema says, and its `onSelect` gets the row's `key`. With
 * `cursorEvents: true`, its `onCursor` gets the `key` of the row that the cursor rests on.
 */
export type ListProps = Props<ListElement> & ({ selectable: true; key: ElementKey; onSelect?(key: string): unknown; onCursor?(key: string): unknown } | { selectable?: false; onSelect?: undefined; onCursor?: undefined });
/** A table's props. A selectable table needs a `key`, as a selectable list does, and its `onSelect` gets the row's `key`. */
export type TableProps = Props<TableElement> & ({ selectable: true; key: ElementKey; onSelect?(key: string): unknown } | { selectable?: false; onSelect?: undefined });
/**
 * A button's props. A button with a `command` runs that command, so it takes no `onPress`. Muse Code runs the command
 * only in a view that a `views.show` action opened, so a button of a view that the person
 * opens takes an `onPress` instead. A button with `copy` copies that text and sends no press, so it takes neither.
 */
export type ButtonProps = Props<ButtonElement> & ({ command?: undefined; copy?: undefined; onPress?(): unknown } | { command: ToolName; copy?: undefined; onPress?: undefined } | { copy: string; command?: undefined; onPress?: undefined });
/** An input's props: `onSubmit` gets the text at Enter, and `onInput` as the person types, with `change: "debounced"`. */
export type InputProps = Props<InputElement> & { onInput?(text: string): unknown; onSubmit?(text: string): unknown };
/** A select's props: `onSelect` gets the `value` of the option that the person picked. */
export type SelectProps = Props<SelectElement> & { onSelect?(value: string): unknown };
/** A tab strip's props: `onSelect` gets the `key` of the tab that the person picked, which the next tree names. */
export type TabsProps = Props<TabsElement> & { onSelect?(key: string): unknown };
/**
 * A `Tree`'s props. `onExpand` and `onCollapse` get the `key` of the node that the person opened or closed. Only a
 * selectable tree takes `onSelect`, which gets the picked node's `key`, and, with `cursorEvents: true`, `onCursor`, which
 * gets the `key` of the node that the cursor rests on.
 */
export type TreeViewProps = Props<TreeViewElement> & { onExpand?(key: string): unknown; onCollapse?(key: string): unknown } & ({ selectable: true; onSelect?(key: string): unknown; onCursor?(key: string): unknown } | { selectable?: false; onSelect?: undefined; onCursor?: undefined });

/** The children in order: nested lists joined, and `null`, `undefined`, `true` and `false` left out. */
function flat(child: Child, into: TreeElement[] = []): TreeElement[] {
  if (Array.isArray(child)) for (const each of child as readonly Child[]) flat(each, into);
  else if (typeof child === "object" && child !== null) into.push(child as TreeElement);
  else if (child !== null && child !== undefined && typeof child !== "boolean") throw new TypeError(`A child must be an element, not ${typeof child}: put text in a Text.`);
  return into;
}

/** A box: its children in a column or a row. Only a box and a split take children. */
export function Box({ children, ...props }: BoxProps): BoxElement {
  return children === undefined ? { type: "Box", ...props } : { type: "Box", ...props, children: flat(children) };
}
export const Text = (props: Props<TextElement>): TextElement => ({ type: "Text", ...props });
export const List = (props: ListProps): ListElement => ({ type: "List", ...props });
export const Button = (props: ButtonProps): ButtonElement => ({ type: "Button", ...props });
export const Divider = (props: Props<DividerElement> = {}): DividerElement => ({ type: "Divider", ...props });
export const Table = (props: TableProps): TableElement => ({ type: "Table", ...props });
export const Input = (props: InputProps): InputElement => ({ type: "Input", ...props });
export const Select = (props: SelectProps): SelectElement => ({ type: "Select", ...props });
export const Tabs = (props: TabsProps): TabsElement => ({ type: "Tabs", ...props });
export const Link = (props: Props<LinkElement>): LinkElement => ({ type: "Link", ...props });
export const Markdown = (props: Props<MarkdownElement>): MarkdownElement => ({ type: "Markdown", ...props });
export const Code = (props: Props<CodeElement>): CodeElement => ({ type: "Code", ...props });
export const Progress = (props: Props<ProgressElement> = {}): ProgressElement => ({ type: "Progress", ...props });
export const Meter = (props: Props<MeterElement>): MeterElement => ({ type: "Meter", ...props });
/** A small chart of recent values, oldest first. */
export const Sparkline = (props: Props<SparklineElement>): SparklineElement => ({ type: "Sparkline", ...props });
/** The `Tree` element: a tree of nodes. Its function is `TreeView`, as `Tree` names a whole widget tree. */
export const TreeView = (props: TreeViewProps): TreeViewElement => ({ type: "Tree", ...props });
/** A split's props: `children` takes what JSX gives it, the panes, which the split flattens as a box does. */
export type SplitProps = Omit<SplitElement, "type" | "children"> & { children: Child };
/**
 * Two to four panes side by side, or one over another, each with its weight's share of the room. A pane that is nothing
 * (`null`, `undefined`, `true` or `false`) drops out, as a box's child does, but its weight in `sizes` stays: give
 * `sizes` only for the panes that the split shows. Stable: the plugin does not need to list `split@1` in its manifest's
 * `proposals`, and `host.supports("split@1")` says whether the app draws it.
 */
export function Split({ children, ...props }: SplitProps): SplitElement {
  return { type: "Split", ...props, children: flat(children) };
}
/** A terminal's props: `onExit` gets the command's exit status as decimal text, such as `"0"`, when it ends by itself. */
export type TerminalProps = Props<TerminalElement> & { onExit?(status: string): unknown };
/**
 * A live terminal: the TUI runs `command` in a pseudo-terminal in the element's box, and sends it the keys that the
 * person types while the element has the focus. A tree holds at most 4. Stable, with the `terminal` capability: the
 * plugin does not need to list `terminal@1` in its manifest's `proposals`, and `host.supports("terminal@1")` says
 * whether the app runs it.
 */
export const Terminal = (props: TerminalProps): TerminalElement => ({ type: "Terminal", ...props });
/**
 * A chart of 1 to 50 bars that compare values from 0. Proposed: the plugin lists `charts@1` in its manifest's
 * `proposals`, and `host.supports("charts@1")` says whether the app draws it.
 */
export const BarChart = (props: Props<BarChartElement>): BarChartElement => ({ type: "BarChart", ...props });
/**
 * One bar that shows a value between `min` and `max`, with the color of each zone that its thresholds start. Proposed:
 * the plugin lists `charts@1` in its manifest's `proposals`, and `host.supports("charts@1")` says whether the app draws
 * it.
 */
export const Gauge = (props: Props<GaugeElement>): GaugeElement => ({ type: "Gauge", ...props });
/** A check box's props: `onChange` gets the box's new state, true when the person ticked it and false when they cleared it. */
export type CheckboxProps = Props<CheckboxElement> & { onChange?(checked: boolean): unknown };
/**
 * A unified diff, such as the output of `git diff`, which the app draws with a title row for each file and its own
 * colors. Proposed: the plugin lists `diff@1` in its manifest's `proposals`, and `host.supports("diff@1")` says whether
 * the app draws it.
 */
export const Diff = (props: Props<DiffElement>): DiffElement => ({ type: "Diff", ...props });
/**
 * A box with a label that the person ticks and clears. The app keeps the person's state: raise `revision` to put
 * `checked` in its place. Proposed: the plugin lists `form@1` in its manifest's `proposals`, and
 * `host.supports("form@1")` says whether the app draws it.
 */
export const Checkbox = (props: CheckboxProps): CheckboxElement => ({ type: "Checkbox", ...props });
/**
 * A window on log lines, such as the output of a build, with a find line on `/`. With `follow`, the window keeps the
 * last line in view. Proposed: the plugin lists `logview@1` in its manifest's `proposals`, and
 * `host.supports("logview@1")` says whether the app draws it.
 */
export const LogView = (props: Props<LogViewElement>): LogViewElement => ({ type: "LogView", ...props });
/** A text area's props: `onInput` gets the whole text, with an LF between its lines, as the person types. */
export type TextAreaProps = Props<TextAreaElement> & { onInput?(text: string): unknown };
/**
 * A text field with many lines, such as the first message of a session. Enter adds a line break and sends nothing, so
 * a `Button` sends the text. The app keeps the draft: raise `revision` to put `value` in its place. Proposed: the
 * plugin lists `textarea@1` in its manifest's `proposals`, and `host.supports("textarea@1")` says whether the app draws
 * it; where it is false, use an `Input`.
 */
export const TextArea = (props: TextAreaProps): TextAreaElement => ({ type: "TextArea", ...props });

/** An empty state's props: its `title`, a `detail` under it, and an `action`, a button's props. The plugin writes every word. */
export type EmptyStateProps = { title: string; detail?: string; action?: ButtonProps };
/** A loading state's props: a `label`, and a `value` from 0 to 1 once the end is known. */
export type LoadingStateProps = { label?: string; value?: number };
/** An error state's props: its `title`, a `detail` under it, and a `retry`, a button's props. The plugin writes every word. */
export type ErrorStateProps = { title: string; detail?: string; retry?: ButtonProps };

/** An empty state, as a box: its title in bold, its detail in `subtle`, and its action's button, which runs as a button does. */
export function EmptyState({ title, detail, action }: EmptyStateProps): BoxElement {
  return Box({ children: [Text({ spans: [{ text: title, bold: true }] }), detail !== undefined && Text({ spans: [{ text: detail, role: "subtle" }] }), action && Button(action)] });
}

/** A loading state, as a `Progress`: indeterminate without a `value`, with its label. */
export function LoadingState({ label, value }: LoadingStateProps = {}): ProgressElement {
  return Progress({ ...(value === undefined ? { indeterminate: true } : { value }), ...(label === undefined ? {} : { label }) });
}

/** An error state, as a box: its title in `error` and bold, its detail in `subtle`, and its retry's button. */
export function ErrorState({ title, detail, retry }: ErrorStateProps): BoxElement {
  return Box({ children: [Text({ spans: [{ text: title, role: "error", bold: true }] }), detail !== undefined && Text({ spans: [{ text: detail, role: "subtle" }] }), retry && Button(retry)] });
}

/** The elements that take no children, by their functions: every element but a box, and the composite states. */
const LEAVES = new Map<unknown, string>([[Text, "Text"], [List, "List"], [Button, "Button"], [Divider, "Divider"], [Table, "Table"], [Input, "Input"], [Select, "Select"], [Tabs, "Tabs"], [Link, "Link"], [Markdown, "Markdown"], [Code, "Code"], [Progress, "Progress"], [Meter, "Meter"], [TreeView, "Tree"], [Sparkline, "Sparkline"], [Terminal, "Terminal"], [BarChart, "BarChart"], [Gauge, "Gauge"], [Diff, "Diff"], [Checkbox, "Checkbox"], [LogView, "LogView"], [TextArea, "TextArea"], [EmptyState, "EmptyState"], [LoadingState, "LoadingState"], [ErrorState, "ErrorState"]]);

/**
 * Makes no element: its children join its parent box, in their place. JSX calls it for `<>…</>`. A tree's `root` is one
 * element, so a `Fragment` can't be the root.
 */
export function Fragment({ children }: { children?: Child }): TreeElement[] {
  return flat(children);
}

/**
 * What JSX calls for each tag: `type(props)`, with the tag's children as `props.children`. `type` is an element's
 * function, `Fragment`, or the plugin's own function that returns an element. Only a box and a split take children, so a
 * child of any other element throws.
 */
export function h<P extends object>(type: (props: P) => TreeElement | TreeElement[], props: Omit<P, "children"> | null, ...children: Child[]): TreeElement {
  const leaf = LEAVES.get(type);
  if (leaf && flat(children).length) throw new TypeError(`${leaf} takes no children: only a Box and a Split do.`);
  // As TypeScript types JSX: one child is the child itself, and more children are a list.
  const given = leaf || !children.length ? {} : { children: children.length === 1 ? children[0] : children };
  return type({ ...props, ...given } as P) as TreeElement;
}

/** TypeScript reads the types of JSX from the factory `h`. */
export declare namespace h {
  namespace JSX {
    /** What a tag makes: one element. A `Fragment`'s children join their parent box. */
    type Element = TreeElement;
    /** The prop that takes a tag's children, which only a box's props have. */
    interface ElementChildrenAttribute {
      children: unknown;
    }
    /** No lowercase tags: each element is a function, such as `Box`. */
    interface IntrinsicElements {}
  }
}

/** The handlers that get the key of the row that the person picked or rested on, by the type of a selectable element. */
const ROW_EVENTS: Partial<Record<string, readonly string[]>> = { List: ["onSelect", "onCursor"], Table: ["onSelect"], Tree: ["onSelect", "onCursor"] };

/** The first row that the person can pick in a selectable list, table or tree. A list's cursor skips its headings and notes. */
const firstRow = (element: Record<string, unknown>): string | undefined => {
  const rows = (element.items ?? element.rows ?? element.nodes) as { key: string; kind?: string }[] | undefined;
  return rows?.find((row) => (row.kind ?? "row") === "row")?.key;
};

/**
 * One screen of a `router`: its title in the breadcrumb line, and its elements under that line. A screen with no `keys`
 * gets no key event, so it takes no `onKey`, as a `Box` with no `keys` takes none.
 */
export type Screen = {
  /** The screen's name in the breadcrumb line, such as "Deploys" or a deploy's ID. */
  title: string;
  /** The screen's elements under the breadcrumb line. The router calls it for each tree while the screen shows. */
  render(): Child;
  /** The tree's `fallback` while the screen shows. The text of the breadcrumb line when absent. */
  fallback?: string;
} & (
  | {
      /**
       * The screen's keys (`keys@1`, Stable): the router puts them on the tree's root box while the screen shows.
       * `host.supports("keys@1")` says whether the app binds them. The manifest does not need to list `keys@1`.
       */
      keys: NonNullable<BoxElement["keys"]>;
      /** Runs at a press of one of the screen's `keys`, with the pressed key, while the screen shows. */
      onKey?(key: string): unknown;
    }
  | { keys?: undefined; onKey?: undefined }
);

/**
 * The screens of one view, as a stack: home first, and last the screen that shows. Each tree starts with a breadcrumb
 * line, the titles of the screens on the stack. Below home, the tree's root box claims Esc as back, so Esc shows the
 * screen before. At home it claims nothing, so Esc closes the view. A screen keeps its own state while it is on the
 * stack, so a screen that shows again starts from the state that it had. Its selectable lists, tables and trees select
 * again the row that the person last picked or rested on, unless the element sets its own `revision`. Before the person
 * picks a row, each of them that sets neither `selected` nor `revision` selects its first row, so the first Enter on a
 * new screen picks that row. A list whose first tree has no row to pick gets its first row in the first tree that has
 * one, with a `revision` of the router's own that rises once, so the TUI takes the row and the person's later moves
 * still win. If the plugin later sets that list's own `revision`, the router sends it plus one, so its rises still
 * count. A first row that leaves the list before the person moves takes the selection with it. The handlers of a
 * screen's elements, such as a list's `onSelect` or a button's `onPress`, run only while that screen shows, so Enter or
 * a cursor move on the tree of a screen that left does nothing. Esc belongs to the router: each Esc goes back one step
 * from the screen that shows. Once the router is at home, an Esc on the tree of a screen that left does nothing: it
 * does not go back, and it does not close the view.
 */
export interface Router {
  /** How many screens are on the stack: 1 at home. */
  readonly depth: number;
  /** The screen that shows. */
  current(): Screen;
  /** Shows `screen` on top of the stack: from a handler, such as a selectable list's `onSelect`, which runs at Enter. */
  push(screen: Screen): void;
  /** Takes the screen that shows off the stack, and shows the one before it. At home it does nothing and returns false. */
  back(): boolean;
  /**
   * Takes every screen but home off the stack, and forgets the rows that home kept and which of its lists got their
   * rows late: from the view's `afterClose`, which runs after each close, so that the next opening starts at home with
   * the plugin's own `selected`, or with the first row.
   */
  reset(): void;
  /** The tree of the screen that shows, for the view's `tui`. */
  tree(): Tree;
}

/** What a router runs beside its screens. */
export interface RouterOptions {
  /**
   * Runs each time `push`, `back` or `reset` changes the stack. Send the new tree here, with the view's `update`. When it
   * throws, as when the next screen fails to draw, the stack and the rows that home kept go back to what they were, so
   * the stack holds the screen that the TUI still shows, and the error goes on to the caller.
   */
  onChange?(): void;
}

/**
 * A router of the screens of one view in the terminal app (TUI), with `home` as its first screen. The view's `tui` gives
 * the router's tree, and `onChange` sends the next tree:
 *
 * ```ts
 * const screens = router(deploys, { onChange: () => view.update() });
 * const view = host.views.register("deploys", { tool: "deploys.view", tui: () => screens.tree(), afterClose: () => screens.reset() });
 * ```
 *
 * The root box of each screen's tree has a key of its own, `screens.<n>`, so that the TUI can tell one screen from the
 * next. Give the elements of each screen keys of their own too: the TUI keeps what the person typed or selected by key.
 */
export function router(home: Screen, options: RouterOptions = {}): Router {
  // Each screen on the stack, with the key of its tree's root box, and the row that the person last picked or rested on
  // in each selectable list, table and tree, by the element's key. `firsts` says, by key, whether the element's first
  // tree gave a row, is still waiting for one, or got it late. `shown` counts the screens that the router took.
  type Entry = { screen: Screen; key: ElementKey; rows: Map<string, string>; firsts: Map<string, "shown" | "waiting" | "late"> };
  const stack: Entry[] = [];
  let shown = 0;
  const add = (screen: Screen) => void stack.push({ screen, key: `screens.${++shown}`, rows: new Map(), firsts: new Map() });
  const top = () => stack[stack.length - 1];
  // Edits the stack and sends the next tree. A send that throws puts the stack back, so it matches the tree that shows.
  const change = (edit: () => void) => {
    const before = [...stack];
    edit();
    try {
      options.onChange?.();
    } catch (error) {
      stack.splice(0, stack.length, ...before);
      throw error;
    }
  };
  /** A copy of `element` and its children for the screen of `entry`: its handlers run only while that screen shows. */
  const own = (entry: Entry, element: TreeElement): TreeElement => {
    const given = element as unknown as Record<string, unknown>;
    const copy = { ...given };
    for (const [prop, handler] of Object.entries(given)) {
      if (typeof handler === "function") copy[prop] = (...args: unknown[]) => (top() === entry ? handler(...args) : undefined);
    }
    const { type, key, selectable, revision, selected } = given;
    const events = ROW_EVENTS[type as string];
    if (events && selectable === true && typeof key === "string") {
      // The TUI forgot the row when the element left the tree, so the row comes back as `selected`. Before any pick,
      // the first row comes as `selected`, because Enter sends only a selected row.
      const row = entry.rows.get(key) ?? selected ?? firstRow(given);
      if (row !== undefined && revision === undefined) copy.selected = row;
      if (revision === undefined && selected === undefined) {
        // The TUI takes `selected` only when the element first shows or when its `revision` rises. So a list whose first
        // tree had no row gets its first row later with a `revision` of the router's own, which then stays the same,
        // so the person's own moves win.
        const before = entry.firsts.get(key);
        const now = before === undefined ? (row === undefined ? "waiting" : "shown") : before === "waiting" && row !== undefined ? "late" : before;
        entry.firsts.set(key, now);
      }
      // Once late, the router's `revision` stays one above the plugin's own, so the plugin's first own `revision` is
      // still a rise for the TUI.
      if (entry.firsts.get(key) === "late") copy.revision = ((revision as number | undefined) ?? 0) + 1;
      for (const prop of events) {
        const handler = given[prop] as ((row: string) => unknown) | undefined;
        copy[prop] = (row: string) => (top() === entry ? (entry.rows.set(key, row), handler?.(row)) : undefined);
      }
    }
    if (Array.isArray(copy.children)) copy.children = (copy.children as TreeElement[]).map((child) => own(entry, child));
    return copy as unknown as TreeElement;
  };
  add(home);
  const screens: Router = {
    get depth() {
      return stack.length;
    },
    current: () => top().screen,
    push(screen) {
      change(() => add(screen));
    },
    back() {
      if (stack.length === 1) return false;
      change(() => void stack.pop());
      return true;
    },
    reset() {
      const home = stack[0];
      // The next opening starts fresh: the TUI forgets the old selection, so a late list must be late again.
      if (stack.length === 1) return void (home.rows.clear(), home.firsts.clear());
      // The rows of home and their first-row states go inside the edit, so a send that throws gives them back with the
      // stack.
      const rows = new Map(home.rows);
      const firsts = new Map(home.firsts);
      try {
        change(() => {
          home.rows.clear();
          home.firsts.clear();
          stack.length = 1;
        });
      } catch (error) {
        for (const [key, row] of rows) home.rows.set(key, row);
        for (const [key, first] of firsts) home.firsts.set(key, first);
        throw error;
      }
    },
    tree() {
      const entry = top();
      const { screen, key } = entry;
      const titles = stack.map((each) => each.screen.title);
      // The titles before the last are muted, and the title of the screen that shows is bold: "Deploys › prod-42".
      const spans = titles.flatMap((title, i): TextSpan[] => (i === titles.length - 1 ? [{ text: title, bold: true }] : [{ text: title, role: "muted" }, { text: " › ", role: "muted" }]));
      // The breadcrumb line stays at the top of the view while the screen scrolls.
      const children = [Box({ sticky: "top", children: [Text({ spans }), Divider()] }), flat(screen.render()).map((element) => own(entry, element))];
      // The screen's keys run its `onKey` only while it shows, as the handlers of its elements do.
      const keys = screen.keys?.length ? { keys: screen.keys, onKey: (pressed: string) => (top() === entry ? screen.onKey?.(pressed) : undefined) } : {};
      const root = stack.length === 1 ? Box({ key, ...keys, children }) : Box({ key, escape: "back", onEscape: () => void screens.back(), ...keys, children });
      return { root, fallback: screen.fallback ?? titles.join(" › ") };
    },
  };
  return screens;
}
