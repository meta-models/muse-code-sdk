// The rules that the TUI holds a widget tree to, which Muse Code holds the
// tree for its pages to as well; and Muse Code's size limit for the tree of a `muse/view-state`, over which
// it drops the whole push. Not every rule: the SDK doesn't check each element's props, which the TUI's decode does,
// or the TUI's reserved labels (a `Box` title, a `List` row label or a `Button` label that reads as a reserved name or
// an approval word), and it counts text and compares keys before the TUI's cleaning. It finds a word of the view-key
// word lists in the label of a screen's key as the catalog reads a label, and it reads each word as the TUI's
// `name_key` reads a word of the lists: in its compatibility form, with no marks and in lowercase. The TUI also reads
// the whole label in its compatibility form with look-alikes of Latin letters, so it finds a word in some labels that
// the SDK lets through. So a tree can show in Muse Code that the TUI refuses, which the SDK then writes to stderr.
// Like the TUI's decode, it drops each bar span where the app does not serve the bar, before it counts.

import type { Tree } from "./manifest.generated.ts";
import { APPROVAL_LIKE_WORDS, DESTRUCTIVE_WORDS } from "./key-words.generated.ts";

/** Element nesting, with the root at depth 1, in which each level of a `Tree`'s nodes counts as one more. */
const DEPTH_MAX = 16;
/** Each element, span, list item, table column, row and cell, tree node, select option, tab and key of a screen's root box. */
const ELEMENTS_MAX = 2_000;
/** The UTF-8 bytes of every string value in the tree, but enum words. */
const TEXT_MAX = 65_536;
/** The lines of each `Markdown` and `Code` element. */
const LINES_MAX = 400;
/** The lines of a `Diff`'s text, as the host counts them. */
const DIFF_LINES_MAX = 1_000;
/** The lines of a `LogView`. */
const LOG_LINES_MAX = 1_000;
/** The longest tree that Muse Code sends on, in UTF-16 code units of JSON text. */
const JSON_MAX = 262_144;
/** The `Terminal` elements of one tree: each running terminal costs the TUI a process and a reader thread. */
const TERMINALS_MAX = 4;

/** The 24 element types. The TUI keeps only an unknown element's `type`, `key` and `fallback`. */
const KNOWN = new Set(["Box", "Text", "List", "Button", "Divider", "Table", "Input", "Select", "Link", "Markdown", "Code", "Progress", "Meter", "Tree", "Tabs", "Sparkline", "Split", "Terminal", "BarChart", "Gauge", "Diff", "Checkbox", "LogView", "TextArea"]);
/** The props whose values the text limit leaves out: enum words, and the children, which count as elements. */
const UNCOUNTED = new Set(["type", "direction", "border", "escape", "sticky", "role", "variant", "change", "kind", "truncate", "align", "orientation", "children"]);
/** The lists of an element whose entries count as elements. */
const PARTS: Record<string, readonly string[]> = { Box: ["keys"], Text: ["spans"], List: ["items"], Table: ["columns", "rows"], Tree: ["columns"], Select: ["options"], Tabs: ["tabs"], BarChart: ["bars"] };
/** The served entry of the bar span: an app that does not list it drops each bar span before it counts. */
const BARS = "Text.spans.bar@1";
/** The TUI's line split. */
const LINE_END = /\r\n|\n|\u2028|\u2029/;
/** The words of the view-key word lists, which no label of a screen's key holds. */
const LISTED = new Set([...APPROVAL_LIKE_WORDS, ...DESTRUCTIVE_WORDS]);
/** The characters that a terminal shows as nothing, which the word split leaves out. */
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;
/** A character that a terminal shows: neither white space nor one that shows as nothing (TUI: `shows_something`). */
const SHOWN = /[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u;
/** What ends a word: a word is a run of letters, digits and marks, so `DeleteAll` is one word. */
const NOT_WORD = /[^\p{L}\p{N}\p{M}]+/u;
/** The marks, which the word fold leaves out. */
const MARK = /\p{M}/gu;

const encoder = new TextEncoder();
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const counted = (n: number) => n.toLocaleString("en-US");

/** The elements of a row's or a node's cells: each cell, and each span of a cell that is a list of spans. */
const cellsOf = (cells: unknown): number => (Array.isArray(cells) ? cells.reduce((n: number, cell) => n + 1 + (Array.isArray(cell) ? cell.length : 0), 0) : 0);

/**
 * The spans that the TUI's `Text` in a `LogView` holds: one for a line of text, and each span of a list of spans. A line
 * after the first that starts with a bar span gets one more, a plain span that starts the row.
 */
const logSpansOf = (lines: readonly unknown[]): number =>
  lines.reduce((n: number, line, index) => n + (Array.isArray(line) ? line.length + (index > 0 && isObject(line[0]) && "bar" in line[0] ? 1 : 0) : 1), 0);

/** A bar span. */
const isBar = (span: unknown): boolean => isObject(span) && "bar" in span;
/** A list of spans without its bar spans. */
const noBars = (spans: unknown): unknown => (Array.isArray(spans) ? spans.filter((span) => !isBar(span)) : spans);
/** The cells of a row or a node: a cell that is one bar span is an empty text, and a list of spans loses its bar spans. */
const noBarCells = (cells: unknown): unknown => (Array.isArray(cells) ? cells.map((cell) => (isBar(cell) ? "" : noBars(cell))) : cells);
/** `object` with `change` applied to its prop `prop`, when it has that prop. */
const changed = (object: Record<string, unknown>, prop: string, change: (value: unknown) => unknown): Record<string, unknown> =>
  prop in object ? { ...object, [prop]: change(object[prop]) } : object;
/** The nodes of a `Tree`, their children too, each without the bar spans of its spans and cells. */
const noBarNodes = (nodes: unknown): unknown =>
  Array.isArray(nodes) ? nodes.map((node) => (isObject(node) ? changed(changed(changed(node, "spans", noBars), "cells", noBarCells), "children", noBarNodes) : node)) : nodes;

/**
 * `element` as the TUI's decode reads it at an app that does not serve the bar: each list of spans loses its bar spans,
 * and a cell of a `Table` row or a `Tree` node that is one bar span is an empty text. A `LogView` line that the drop
 * empties keeps one plain span that starts its row, so it reads as an empty line of text.
 */
function barless(element: Record<string, unknown>): Record<string, unknown> {
  const each = (prop: string, change: (entry: Record<string, unknown>) => Record<string, unknown>) =>
    changed(element, prop, (list) => (Array.isArray(list) ? list.map((entry) => (isObject(entry) ? change(entry) : entry)) : list));
  switch (element.type) {
    case "Text":
      return changed(element, "spans", noBars);
    case "List":
      return each("items", (item) => changed(item, "spans", noBars));
    case "Table":
      return each("rows", (row) => changed(row, "cells", noBarCells));
    case "Tree":
      return changed(element, "nodes", noBarNodes);
    case "LogView":
      return changed(element, "lines", (lines) =>
        Array.isArray(lines) ? lines.map((line) => (Array.isArray(line) && line.length > 0 && line.every(isBar) ? "" : noBars(line))) : lines,
      );
    default:
      return element;
  }
}

/** The UTF-8 bytes of the string values in `value`, but those of the props in `UNCOUNTED`. */
function textOf(value: unknown): number {
  if (typeof value === "string") return encoder.encode(value).length;
  if (Array.isArray(value)) return value.reduce((n: number, each) => n + textOf(each), 0);
  if (!isObject(value)) return 0;
  return Object.entries(value).reduce((n, [prop, each]) => (UNCOUNTED.has(prop) ? n : n + textOf(each)), 0);
}

/**
 * A word as the TUI's `name_key` reads a word of the lists: its compatibility form, with no marks, in lowercase.
 * `name_key` keeps the marks of some scripts, but a word with such a mark is never a word of the lists, which hold
 * only ASCII letters. The fold reads each word alone, after the split, as `name_key` does: a fold of the whole label
 * can join two words, and then the SDK refuses a label that the TUI accepts.
 */
const folded = (word: string): string => word.normalize("NFKD").replace(MARK, "").toLowerCase();

/** Whether `label` holds a whole word of the view-key word lists, in any case, compatibility form or accent. */
const holdsListedWord = (label: string): boolean => label.replace(IGNORABLE, "").split(NOT_WORD).some((word) => LISTED.has(folded(word)));

/** A text's lines: a separator at its end starts no new one. */
function linesOf(text: string): number {
  const parts = text.split(LINE_END);
  return parts.at(-1) === "" ? parts.length - 1 : parts.length;
}

/**
 * Why the TUI would refuse `tree`, or Muse Code drop it with its push, as the end of a sentence about it; null when neither
 * would. `json` is the tree's JSON text. `serves` says whether the app serves a member, such as `Text.spans.bar@1`; without
 * it, the SDK counts as an app that serves each member.
 */
export function treeProblem(tree: Tree, json: string, serves: (name: string) => boolean = () => true): string | null {
  if (json.length > JSON_MAX) return `is over ${counted(JSON_MAX)} UTF-16 code units of JSON text`;
  let elements = 0;
  let terminals = 0;
  let text = textOf(tree.fallback);
  const keys = new Set<string>();
  const accessKeys = new Set<string>();
  const rootKeys = new Set<string>();
  const bars = serves(BARS);
  const walk = (node: unknown, depth: number): string | null => {
    if (depth > DEPTH_MAX) return `nests elements deeper than ${DEPTH_MAX}`;
    if (!isObject(node)) return null;
    const element = bars ? node : barless(node);
    const { type, key } = element;
    const known = typeof type === "string" && KNOWN.has(type);
    for (const list of known ? (PARTS[type] ?? []) : []) {
      const entries = element[list];
      if (Array.isArray(entries)) elements += entries.length;
    }
    // Each table cell counts, and so does each span of a list-of-spans cell or of a List row.
    if (type === "Table" && Array.isArray(element.rows)) for (const row of element.rows) if (isObject(row)) elements += cellsOf(row.cells);
    if (type === "List" && Array.isArray(element.items)) for (const item of element.items) if (isObject(item) && Array.isArray(item.spans)) elements += item.spans.length;
    // The TUI reads a `LogView` as a box that holds one `Text` of its lines, one level deeper.
    if (type === "LogView" && Array.isArray(element.lines)) {
      if (depth + 1 > DEPTH_MAX) return `nests elements deeper than ${DEPTH_MAX}`;
      elements += 1 + logSpansOf(element.lines);
      // Each line after the first starts with a line break in that Text, and the break counts as one byte of text.
      text += Math.max(0, element.lines.length - 1);
    }
    elements += 1;
    if (elements > ELEMENTS_MAX) return `has more than ${counted(ELEMENTS_MAX)} elements`;
    if (type === "Terminal" && ++terminals > TERMINALS_MAX) return `has more than ${TERMINALS_MAX} Terminal elements`;
    text += known ? textOf(element) : textOf([type, key, element.fallback]);
    if (text > TEXT_MAX) return `has more than ${counted(TEXT_MAX)} bytes of text`;
    if (typeof key === "string") {
      if (keys.has(key)) return `has two elements with the key ${JSON.stringify(key)}`;
      keys.add(key);
    } else if (type === "Button" || type === "Input" || type === "Select" || type === "Tree" || type === "Tabs" || type === "Split" || type === "Terminal" || type === "Checkbox" || type === "LogView" || type === "TextArea") return `has a ${type} with no key`;
    else if ((type === "List" || type === "Table") && element.selectable === true) return `has a selectable ${type} with no key`;
    else if (type === "Box" && element.collapsible === true) return "has a collapsible Box with no key";
    // A view key is unique in its tree, as an element's key is.
    if (known && typeof element.accessKey === "string") {
      if (accessKeys.has(element.accessKey)) return `has two elements with the view key ${JSON.stringify(element.accessKey)}`;
      accessKeys.add(element.accessKey);
    }
    // A view key on a box binds only where the box is a section, and the TUI's decode refuses it elsewhere.
    if (type === "Box" && typeof element.accessKey === "string" && element.collapsible !== true) return "has an accessKey on a Box that is not collapsible";
    // The keys of a screen sit only on the root box with a key, each key once, each label not empty, showing a
    // character, and with no word of the lists (TUI prepare: root_keys).
    if (type === "Box" && Array.isArray(element.keys)) {
      if (depth !== 1 || typeof key !== "string") return "has keys on a Box that is not the root Box with a key";
      for (const entry of element.keys) {
        if (!isObject(entry) || typeof entry.key !== "string" || typeof entry.label !== "string") continue;
        const named = JSON.stringify(entry.key);
        if (entry.label === "") return `has the root key ${named} with an empty label`;
        if (!SHOWN.test(entry.label)) return `has the root key ${named} with a label that shows as nothing`;
        if (rootKeys.has(entry.key)) return `has the root key ${named} twice`;
        if (holdsListedWord(entry.label)) return `has the root key ${named} with a label that holds a word of the view-key word lists`;
        rootKeys.add(entry.key);
      }
    }
    if (type === "Tree" && Array.isArray(element.nodes)) {
      // Each node is an element, at one level deeper than its parent, and its key is unique in its Tree. The
      // text above counted the top nodes, less their `children`, which count here.
      const nodes = new Set<string>();
      const climb = (list: readonly unknown[], at: number, top: boolean): string | null => {
        for (const each of list) {
          if (!isObject(each)) continue;
          if (at > DEPTH_MAX) return `nests elements deeper than ${DEPTH_MAX}`;
          // A node counts, and so does each of its spans and cells.
          elements += 1 + (Array.isArray(each.spans) ? each.spans.length : 0) + cellsOf(each.cells);
          if (elements > ELEMENTS_MAX) return `has more than ${counted(ELEMENTS_MAX)} elements`;
          if (!top) text += textOf(each);
          if (text > TEXT_MAX) return `has more than ${counted(TEXT_MAX)} bytes of text`;
          if (typeof each.key === "string") {
            if (nodes.has(each.key)) return `has two nodes with the key ${JSON.stringify(each.key)} in one Tree`;
            nodes.add(each.key);
          }
          const problem = Array.isArray(each.children) ? climb(each.children, at + 1, false) : null;
          if (problem) return problem;
        }
        return null;
      };
      const problem = climb(element.nodes, depth + 1, true);
      if (problem) return problem;
    }
    // A List's row keys are unique in it, and so are the keys of a Tabs' tabs.
    const [entries, noun] = type === "List" ? [element.items, "rows"] : type === "Tabs" ? [element.tabs, "tabs"] : [];
    if (Array.isArray(entries)) {
      const seen = new Set<string>();
      for (const entry of entries) {
        const entryKey = isObject(entry) ? entry.key : undefined;
        if (typeof entryKey !== "string") continue;
        if (seen.has(entryKey)) return `has two ${noun} with the key ${JSON.stringify(entryKey)} in one ${type}`;
        seen.add(entryKey);
      }
    }
    if (type === "Table" || type === "Tree") {
      // A Table's or a Tree's column keys are unique in it, and so are a Table's row keys (TUI tree prepare:
      // DuplicateKey).
      for (const list of type === "Table" ? (["columns", "rows"] as const) : (["columns"] as const)) {
        const seen = new Set<string>();
        for (const entry of Array.isArray(element[list]) ? element[list] : []) {
          const entryKey = isObject(entry) ? entry.key : undefined;
          if (typeof entryKey !== "string") continue;
          if (seen.has(entryKey)) return `has two ${list} with the key ${JSON.stringify(entryKey)} in one ${type}`;
          seen.add(entryKey);
        }
      }
    }
    // A split has one weight for each pane, as its schema says: `Split` drops a pane that is `false`, not its weight.
    if (type === "Split" && Array.isArray(element.sizes) && Array.isArray(element.children) && element.sizes.length !== element.children.length) return "has a Split whose sizes do not give one weight for each pane";
    const lines = type === "Markdown" ? element.text : type === "Code" ? element.source : undefined;
    if (typeof lines === "string" && linesOf(lines) > LINES_MAX) return `has a ${type} of more than ${LINES_MAX} lines`;
    if (type === "Diff" && typeof element.text === "string" && linesOf(element.text) > DIFF_LINES_MAX) return `has a Diff of more than ${counted(DIFF_LINES_MAX)} lines`;
    if (type === "LogView" && Array.isArray(element.lines) && element.lines.length > LOG_LINES_MAX) return `has a LogView of more than ${counted(LOG_LINES_MAX)} lines`;
    // A split's panes are its children, one level deeper, as a box's are.
    if ((type !== "Box" && type !== "Split") || !Array.isArray(element.children)) return null;
    for (const child of element.children) {
      const problem = walk(child, depth + 1);
      if (problem) return problem;
    }
    return null;
  };
  const problem = walk(tree.root, 1);
  if (problem) return problem;
  // After the walk, as the TUI's prepare does: no key of the screen repeats a view key of the tree.
  for (const rootKey of rootKeys) if (accessKeys.has(rootKey)) return `has the root key ${JSON.stringify(rootKey)}, which is also a view key`;
  return null;
}
