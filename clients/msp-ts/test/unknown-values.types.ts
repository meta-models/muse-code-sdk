// The tolerance this package can honestly check: the committed
// declarations it re-exports still let a consumer hold the values a newer
// host may send. The Rust tests guard the build-time embed, and the
// declarations typecheck in CI reads a fresh export, so neither notices if
// the committed copy loses an open arm. This file would, because a future
// kind would stop being assignable.
//
// Unknown notification names and unknown fields aren't here, and they
// can't be: the notification list is closed on purpose, and the interfaces
// name known fields only. Reading an incoming method as a string and
// ignoring what it doesn't know is the consumer's job, as the README says.

import type {
  ErrorKind,
  Item,
  ItemDeltaParams,
  SchemaInfo,
  SessionStatus,
  StreamRef,
  TurnCompletedParams,
  TurnTerminal,
} from "../index.js";

/** An item whose kind and status didn't exist when these types were made. */
export const unknownItem: Item = {
  itemId: "item-1",
  kind: "futureKindFromANewerHost",
  revision: 1,
  status: "futureStatus",
  fallbackText: "Something happened.",
};

/** A delta aimed at a field path these types have never heard of. */
export const unknownDelta: ItemDeltaParams = {
  delta: "more text",
  field: "future.nested.path",
  itemId: "item-1",
  sessionId: "session-1",
  viewCursor: "cursor-1",
};

export const unknownStream: StreamRef = { id: "stream-1", kind: "future.stream" };
export const unknownTerminal: TurnTerminal = "futureTerminal";
export const unknownFinishReason: TurnCompletedParams["finishReason"] = "futureFinishReason";
export const unknownErrorKind: ErrorKind = "futureErrorKind";
export const unknownSessionStatus: SessionStatus = "futureSessionStatus";

/** A host that predates the compatibility epoch simply leaves it out. */
export const schemaWithoutEpoch: SchemaInfo = { fingerprint: "sha256:abc", version: 1 };
