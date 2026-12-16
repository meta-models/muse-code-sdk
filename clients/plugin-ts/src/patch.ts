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
 * `entries` also has the items that an add or a remove of a list item moved, each node of a list's tree that an
 * operation visited, and the items that the end of the call wrote back to a list from its tree.
 */
export type CopyWork = { copies: number; entries: number };

/**
 * `ops` applied to `state`, which stays as it was: each changed object or list is a copy. A bad path throws. One call
 * copies an object or a list one time at most, and then writes to its copy. An add or a remove of a list item moves
 * each item after it, because RFC 6902 applies the index of each operation in turn. So when such an operation would
 * move items of a list that the call copied before, the list goes into an AVL tree by position, where each later
 * operation finds its place at a cost that grows with the logarithm of the length. The end of the call writes each
 * such list one time. So the copy work of k operations on a list of n items grows with (n + k) log(n + k), not with
 * k × n (Constitution XIV). A test of the growth passes `work` and reads the count.
 */
export function applyPatch(state: Json, ops: readonly PatchOp[], work?: CopyWork): Json {
  const own = new Set<Json>();
  // Each list of this call whose items a tree holds, until the end of the call.
  const trees = new Map<Json[], { root: ListTree | undefined }>();
  let doc = state;
  for (const op of ops) doc = applyOne(doc, op, own, trees, work);
  for (const [list, tree] of trees) {
    list.length = 0;
    writeItems(tree.root, list);
    if (work) work.entries += list.length;
  }
  return doc;
}

function applyOne(doc: Json, op: PatchOp, own: Set<Json>, trees: Map<Json[], { root: ListTree | undefined }>, work: CopyWork | undefined): Json {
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
      const tree = trees.get(node);
      const length = tree ? size(tree.root) : node.length;
      const index = token === "-" && op.op === "add" && last ? length : /^(0|[1-9]\d*)$/.test(token) ? Number(token) : -1;
      const bound = op.op === "add" && last ? length : length - 1;
      if (index < 0 || index > bound) throw new TypeError(`A patch path names no item of a list: ${op.path}`);
      if (tree) {
        if (!last) {
          const item = nodeAt(tree.root!, index, work);
          item.value = write(item.value, at + 1);
        } else if (op.op === "remove") tree.root = removeAt(tree.root!, index, work);
        else if (op.op === "add") tree.root = insertAt(tree.root, index, op.value, work);
        else nodeAt(tree.root!, index, work).value = op.value;
        return node;
      }
      // An add moves each item from its index on. A remove moves each item after its index.
      const moves = last && op.op !== "replace" ? length - index - (op.op === "remove" ? 1 : 0) : 0;
      if (moves > 0 && own.has(node)) {
        // The tree takes the items of the list, which this call copied before.
        trees.set(node, { root: treeOf(node, 0, node.length) });
        if (work) {
          work.copies += 1;
          work.entries += node.length;
        }
        return write(node, at);
      }
      const copy = mine(node);
      if (work) work.entries += moves;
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

// The items of a list in their order, in an AVL tree: the heights of the two sides of each node differ by 1 at most,
// so the height grows with the logarithm of the size. `size` is the count of items of the node and its two sides.
type ListTree = { value: Json; size: number; height: number; left?: ListTree; right?: ListTree };

const size = (tree: ListTree | undefined) => tree?.size ?? 0;
const height = (tree: ListTree | undefined) => tree?.height ?? 0;
const fix = (tree: ListTree): ListTree => {
  tree.size = size(tree.left) + 1 + size(tree.right);
  tree.height = Math.max(height(tree.left), height(tree.right)) + 1;
  return tree;
};
// A rotation: the child on `side` becomes the top of this part of the tree.
const rotate = (tree: ListTree, side: "left" | "right"): ListTree => {
  const other = side === "left" ? "right" : "left";
  const top = tree[side]!;
  tree[side] = top[other];
  top[other] = fix(tree);
  return fix(top);
};
// `tree` with sides whose heights differ by 1 at most again, after one add or remove below it.
const balance = (tree: ListTree): ListTree => {
  const lean = height(fix(tree).left) - height(tree.right);
  if (Math.abs(lean) < 2) return tree;
  const [high, low] = lean > 0 ? (["left", "right"] as const) : (["right", "left"] as const);
  if (height(tree[high]![high]) < height(tree[high]![low])) tree[high] = rotate(tree[high]!, low);
  return rotate(tree, high);
};
const treeOf = (items: readonly Json[], from: number, to: number): ListTree | undefined => {
  if (from === to) return undefined;
  const middle = (from + to) >>> 1;
  return fix({ value: items[middle], size: 0, height: 0, left: treeOf(items, from, middle), right: treeOf(items, middle + 1, to) });
};
const writeItems = (tree: ListTree | undefined, into: Json[]): void => {
  if (!tree) return;
  writeItems(tree.left, into);
  into.push(tree.value);
  writeItems(tree.right, into);
};
// The node of the item at `index`. `work` counts each node on the way as a visit, also in `insertAt` and `removeAt`.
const nodeAt = (tree: ListTree, index: number, work: CopyWork | undefined): ListTree => {
  if (work) work.entries += 1;
  const left = size(tree.left);
  return index === left ? tree : index < left ? nodeAt(tree.left!, index, work) : nodeAt(tree.right!, index - left - 1, work);
};
const insertAt = (tree: ListTree | undefined, index: number, value: Json, work: CopyWork | undefined): ListTree => {
  if (!tree) return { value, size: 1, height: 1 };
  if (work) work.entries += 1;
  const left = size(tree.left);
  if (index <= left) tree.left = insertAt(tree.left, index, value, work);
  else tree.right = insertAt(tree.right, index - left - 1, value, work);
  return balance(tree);
};
const removeAt = (tree: ListTree, index: number, work: CopyWork | undefined): ListTree | undefined => {
  if (work) work.entries += 1;
  const left = size(tree.left);
  if (index < left) tree.left = removeAt(tree.left!, index, work);
  else if (index > left) tree.right = removeAt(tree.right!, index - left - 1, work);
  else if (!tree.left || !tree.right) return tree.left ?? tree.right;
  else {
    // The next item takes the place of the removed one.
    tree.value = nodeAt(tree.right, 0, work).value;
    tree.right = removeAt(tree.right, 0, work);
  }
  return balance(tree);
};
