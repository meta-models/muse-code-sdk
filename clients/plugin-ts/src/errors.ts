// The SDK's JSON-RPC errors: what a plugin's server
// answers in place of a tool result, and what a view's verb rejects with when the app refuses it. Every entry exports
// these same classes, so one `instanceof` works wherever a plugin's code catches one.

import type { Json } from "./index.ts";
import type { ServiceCallReason } from "./manifest.generated.ts";

/**
 * A JSON-RPC error: its code, its message and its data. When a tool handler, a command handler or a resource reader
 * throws one, the request gets this error, not a tool result. When the app refuses a view's verb, the verb rejects with
 * one that holds the app's code, message and data. A tool's own failure stays a result with `isError: true`.
 */
export class ProtocolError extends Error {
  /** The JSON-RPC code. */
  readonly code: number;
  /** More facts about the error, such as the limit that a value went over. */
  readonly data?: Json;

  constructor(code: number, message: string, data?: Json) {
    super(message);
    this.name = "ProtocolError";
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}

/**
 * What a tool handler throws for arguments outside its contract: the call answers JSON-RPC's -32602 (Invalid params)
 * with the error's message, as an unknown tool does, and not a tool error.
 */
export class InvalidParams extends ProtocolError {
  constructor(message: string) {
    super(-32602, message);
    this.name = "InvalidParams";
  }
}

/**
 * Why `host.services.call` gave no answer: the app's `serviceCallFailed` error (-31809), with its reason, the service
 * that the call named and, for `SERVICE_ERROR`, the error body: the service's own body as the service sent it, or
 * `{ code, message }` with the app's message when the error named only a code.
 */
export class ServiceCallError extends ProtocolError {
  /** Why the call gave no answer. */
  readonly reason: ServiceCallReason;
  /** The service that the call named. */
  readonly service: string;
  /** For `SERVICE_ERROR`: the service's own error body, unchanged. */
  readonly body?: Json;

  constructor(reason: ServiceCallReason, service: string, message: string, body?: Json) {
    super(-31809, message, { reason, service, ...(body === undefined ? {} : { body }) });
    this.name = "ServiceCallError";
    this.reason = reason;
    this.service = service;
    if (body !== undefined) this.body = body;
  }
}
