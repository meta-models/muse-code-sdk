// A view state's patches: RFC 6902 JSON Patch with only `add`, `remove` and `replace`. The server makes them with
// `diff`, key by key through objects, with a list replaced whole, and applies a patch of the plugin with `applyPatch`.
// A view's page in Muse Code, which is not in this package, applies a patch with its own copy of these rules.

import type { Json } from "./index.ts";

/** One change: a JSON Pointer `path` (RFC 6901), and the value for `add` and `replace`. "" is the whole state. */
export type PatchOp = { op: "add" | "replace"; path: string; value: Json } | { op: "remove"; path: string };

type JsonObject = { [key: string]: Json };

const isObject = (value: Json | undefined): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);
const pointer = (key: string) => `/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
const unpointer = (token: string) => token.replaceAll("~1", "/").replaceAll("~0", "~");

/** A count of the compare work of one `diff` call: the pairs of values that it compared. */
export type CompareWork = { pairs: number };

/** Whether two JSON values are the same: an object's key order doesn't count. */
export function sameJson(a: Json, b: Json, work?: CompareWork): boolean {
  // A list holds the pairs that wait, not the call stack. So a deep value does not use the call stack up.
  const pairs: [Json, Json][] = [[a, b]];
  for (let pair = pairs.pop(); pair; pair = pairs.pop()) {
    const [x, y] = pair;
    if (work) work.pairs += 1;
    if (x === y) continue;
    if (Array.isArray(x)) {
      if (!Array.isArray(y) || x.length !== y.length) return false;
      for (let i = 0; i < x.length; i++) pairs.push([x[i], y[i]]);
    } else if (isObject(x) && isObject(y)) {
      const keys = Object.keys(x);
      if (keys.length !== Object.keys(y).length) return false;
      for (const key of keys) {
        if (!Object.hasOwn(y, key)) return false;
        pairs.push([x[key], y[key]]);
      }
    } else return false;
  }
  return true;
}

/**
 * The changes that turn `from` into `to`: none when they are the same. It is one walk, which compares a value of `from`
 * with its value of `to` one time at most. So the compare work grows with the size of the two states, not with their
 * size times their depth. A test of that growth passes `work` and reads the count.
 */
export function diff(from: Json, to: Json, work?: CompareWork): PatchOp[] {
  const ops: PatchOp[] = [];
  // The objects that the walk is in, from the state to the object of this step: each with its path token, its keys of
  // `to`, and the place of the next key. A list holds them, not the call stack, as in `sameJson`.
  const open: { token: string; from: JsonObject; keys: [string, Json][]; next: number }[] = [];
  // The path of the object of this step, or of its `key`. Only a change makes its path.
  const pathOf = (key?: string) => open.map((each) => each.token).join("") + (key === undefined ? "" : pointer(key));
  // Compares the value at `key` of the object of this step, or the two states. Two objects have no compare of their
  // own: the walk goes into them, and they are the same when it adds no change.
  const compare = (a: Json, b: Json, key?: string) => {
    if (!isObject(a) || !isObject(b)) {
      if (!sameJson(a, b, work)) ops.push({ op: "replace", path: pathOf(key), value: b });
      return;
    }
    if (work) work.pairs += 1;
    if (a === b) return;
    open.push({ token: key === undefined ? "" : pointer(key), from: a, keys: Object.entries(b), next: 0 });
    for (const gone of Object.keys(a)) if (!Object.hasOwn(b, gone)) ops.push({ op: "remove", path: pathOf(gone) });
  };
  compare(from, to);
  for (let top = open.at(-1); top; top = open.at(-1)) {
    if (top.next === top.keys.length) {
      open.pop();
      continue;
    }
    const [key, value] = top.keys[top.next++];
    if (Object.hasOwn(top.from, key)) compare(top.from[key], value, key);
    else ops.push({ op: "add", path: pathOf(key), value });
  }
  return ops;
}

/**
 * A count of the copy work of one `applyPatch` call: the copies that it made, and the keys and items that they took.
 * `entries` also has the items that each add or remove of a list item moved.
 */
export type CopyWork = { copies: number; entries: number };

/**
 * `ops` applied to `state`, which stays as it was: each changed object or list is a copy. A bad path throws. One call
 * copies an object or a list one time at most, and then writes to its copy. So the copy work grows with the size of the
 * state plus the count of `ops`, not with their product. An add or a remove of a list item is the exception: it also
 * moves each item after the added or removed one, because RFC 6902 applies the index of each operation in turn. So k
 * of them at the start of a list of n items move about k × n items. `diff` makes no such operation: only a patch that
 * a plugin writes can have them. A test of the growth passes `work` and reads the count, which has those moves in
 * `entries`. A plugin that changes many items of a list can set the state, and `diff` then replaces the list as one
 * value.
 */
export function applyPatch(state: Json, ops: readonly PatchOp[], work?: CopyWork): Json {
  // The k × n moves of list adds and removes are a known cost under Constitution XIV, tracked in #121917. No check
  // limits the count of operations, so the product has no bound. A design that applies a sequence of adds and removes
  // on one list in one pass removes it: that design translates each index to a position in the first list, and it
  // must still refuse a bad index in the middle of the sequence.
  const own = new Set<Json>();
  let doc = state;
  for (const op of ops) doc = applyOne(doc, op, own, work);
  return doc;
}

function applyOne(doc: Json, op: PatchOp, own: Set<Json>, work: CopyWork | undefined): Json {
  if (op.path === "") {
    if (op.op === "remove") throw new TypeError("A patch can't remove the whole state.");
    return op.value;
  }
  if (!op.path.startsWith("/")) throw new TypeError(`A patch path starts with "/": ${op.path}`);
  // RFC 6901 knows no other escape, so a path with one names nothing.
  if (/~(?![01])/.test(op.path)) throw new TypeError(`A patch path escapes ~ only as ~0 or ~1: ${op.path}`);
  const tokens = op.path.slice(1).split("/").map(unpointer);
  // `node` itself when this call made it, and a copy of it when the caller's state or an operation's value holds it.
  const mine = <T extends Json[] | JsonObject>(node: T): T => {
    if (own.has(node)) return node;
    const copy = (Array.isArray(node) ? [...node] : { ...node }) as T;
    own.add(copy);
    if (work) {
      work.copies += 1;
      work.entries += Array.isArray(node) ? node.length : Object.keys(node).length;
    }
    return copy;
  };
  const write = (node: Json, at: number): Json => {
    const token = tokens[at];
    const last = at === tokens.length - 1;
    if (Array.isArray(node)) {
      const index = token === "-" && op.op === "add" && last ? node.length : /^(0|[1-9]\d*)$/.test(token) ? Number(token) : -1;
      const bound = op.op === "add" && last ? node.length : node.length - 1;
      if (index < 0 || index > bound) throw new TypeError(`A patch path names no item of a list: ${op.path}`);
      const copy = mine(node);
      // An add moves each item from its index on. A remove moves each item after its index.
      if (work && last && op.op !== "replace") work.entries += copy.length - index - (op.op === "remove" ? 1 : 0);
      if (!last) copy[index] = write(node[index], at + 1);
      else if (op.op === "remove") copy.splice(index, 1);
      else if (op.op === "add") copy.splice(index, 0, op.value);
      else copy[index] = op.value;
      return copy;
    }
    if (!isObject(node)) throw new TypeError(`A patch path goes through a value that isn't an object or a list: ${op.path}`);
    if ((!last || op.op !== "add") && !Object.hasOwn(node, token)) throw new TypeError(`A patch path names no key: ${op.path}`);
    const copy = mine(node);
    if (!last) copy[token] = write(node[token], at + 1);
    else if (op.op === "remove") delete copy[token];
    // A plain assignment to the key `__proto__` calls the inherited setter, and the copy does not get the key.
    else Object.defineProperty(copy, token, { value: op.value, writable: true, enumerable: true, configurable: true });
    return copy;
  };
  return write(doc, 0);
}
