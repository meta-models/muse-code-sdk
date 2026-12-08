// The rules that the TUI holds a widget tree to, which Muse Code holds the
// tree for its pages to as well; and Muse Code's size limit for the tree of a `muse/view-state`, over which
// it drops the whole push. Not every rule: the SDK doesn't check each element's props, which the TUI's decode does,
// or the TUI's reserved labels (a `Box` title, a `List` row label or a `Button` label that reads as a reserved name or
// an approval word), and it counts text and compares keys before the TUI's cleaning. So a tree can show in Muse Code
// that the TUI refuses, which the SDK then writes to stderr.

import type { Tree } from "./manifest.generated.ts";

/** Element nesting, with the root at depth 1, in which each level of a `Tree`'s nodes counts as one more. */
const DEPTH_MAX = 16;
/** Each element, span, list item, table column, row and cell, tree node, select option and tab. */
const ELEMENTS_MAX = 2_000;
/** The UTF-8 bytes of every string value in the tree, but enum words. */
const TEXT_MAX = 65_536;
/** The lines of each `Markdown` and `Code` element. */
const LINES_MAX = 400;
/** The longest tree that Muse Code sends on, in UTF-16 code units of JSON text. */
const JSON_MAX = 262_144;
/** The `Terminal` elements of one tree: each running terminal costs the TUI a process and a reader thread. */
const TERMINALS_MAX = 4;

/** The 18 element types. The TUI keeps only an unknown element's `type`, `key` and `fallback`. */
const KNOWN = new Set(["Box", "Text", "List", "Button", "Divider", "Table", "Input", "Select", "Link", "Markdown", "Code", "Progress", "Meter", "Tree", "Tabs", "Sparkline", "Split", "Terminal"]);
/** The props whose values the text limit leaves out: enum words, and the children, which count as elements. */
const UNCOUNTED = new Set(["type", "direction", "border", "escape", "sticky", "role", "variant", "change", "kind", "truncate", "align", "children"]);
/** The lists of an element whose entries count as elements. */
const PARTS: Record<string, readonly string[]> = { Text: ["spans"], List: ["items"], Table: ["columns", "rows"], Tree: ["columns"], Select: ["options"], Tabs: ["tabs"] };
/** The TUI's line split. */
const LINE_END = /\r\n|\n|\u2028|\u2029/;

const encoder = new TextEncoder();
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const counted = (n: number) => n.toLocaleString("en-US");

/** The elements of a row's or a node's cells: each cell, and each span of a cell that is a list of spans. */
const cellsOf = (cells: unknown): number => (Array.isArray(cells) ? cells.reduce((n: number, cell) => n + 1 + (Array.isArray(cell) ? cell.length : 0), 0) : 0);

/** The UTF-8 bytes of the string values in `value`, but those of the props in `UNCOUNTED`. */
function textOf(value: unknown): number {
  if (typeof value === "string") return encoder.encode(value).length;
  if (Array.isArray(value)) return value.reduce((n: number, each) => n + textOf(each), 0);
  if (!isObject(value)) return 0;
  return Object.entries(value).reduce((n, [prop, each]) => (UNCOUNTED.has(prop) ? n : n + textOf(each)), 0);
}

/** A text's lines: a separator at its end starts no new one. */
function linesOf(text: string): number {
  const parts = text.split(LINE_END);
  return parts.at(-1) === "" ? parts.length - 1 : parts.length;
}

/**
 * Why the TUI would refuse `tree`, or Muse Code drop it with its push, as the end of a sentence about it; null when neither
 * would. `json` is the tree's JSON text.
 */
export function treeProblem(tree: Tree, json: string): string | null {
  if (json.length > JSON_MAX) return `is over ${counted(JSON_MAX)} UTF-16 code units of JSON text`;
  let elements = 0;
  let terminals = 0;
  let text = textOf(tree.fallback);
  const keys = new Set<string>();
  const accessKeys = new Set<string>();
  const walk = (element: unknown, depth: number): string | null => {
    if (depth > DEPTH_MAX) return `nests elements deeper than ${DEPTH_MAX}`;
    if (!isObject(element)) return null;
    const { type, key } = element;
    const known = typeof type === "string" && KNOWN.has(type);
    for (const list of known ? (PARTS[type] ?? []) : []) {
      const entries = element[list];
      if (Array.isArray(entries)) elements += entries.length;
    }
    // Each table cell counts, and so does each span of a list-of-spans cell or of a List row.
    if (type === "Table" && Array.isArray(element.rows)) for (const row of element.rows) if (isObject(row)) elements += cellsOf(row.cells);
    if (type === "List" && Array.isArray(element.items)) for (const item of element.items) if (isObject(item) && Array.isArray(item.spans)) elements += item.spans.length;
    elements += 1;
    if (elements > ELEMENTS_MAX) return `has more than ${counted(ELEMENTS_MAX)} elements`;
    if (type === "Terminal" && ++terminals > TERMINALS_MAX) return `has more than ${TERMINALS_MAX} Terminal elements`;
    text += known ? textOf(element) : textOf([type, key, element.fallback]);
    if (text > TEXT_MAX) return `has more than ${counted(TEXT_MAX)} bytes of text`;
    if (typeof key === "string") {
      if (keys.has(key)) return `has two elements with the key ${JSON.stringify(key)}`;
      keys.add(key);
    } else if (type === "Button" || type === "Input" || type === "Select" || type === "Tree" || type === "Tabs" || type === "Split" || type === "Terminal") return `has a ${type} with no key`;
    else if ((type === "List" || type === "Table") && element.selectable === true) return `has a selectable ${type} with no key`;
    else if (type === "Box" && element.collapsible === true) return "has a collapsible Box with no key";
    // Spec 13100 FR-030: a view key is unique in its tree, as an element's key is.
    if (known && typeof element.accessKey === "string") {
      if (accessKeys.has(element.accessKey)) return `has two elements with the view key ${JSON.stringify(element.accessKey)}`;
      accessKeys.add(element.accessKey);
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
    // A split's panes are its children, one level deeper, as a box's are.
    if ((type !== "Box" && type !== "Split") || !Array.isArray(element.children)) return null;
    for (const child of element.children) {
      const problem = walk(child, depth + 1);
      if (problem) return problem;
    }
    return null;
  };
  return walk(tree.root, 1);
}
