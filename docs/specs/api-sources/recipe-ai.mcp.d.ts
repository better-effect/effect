/**
 * MCP recipe surface of @better-effect/recipe-ai (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/recipe-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-08 MCP client calls, `airlocks/mcp-client.ts`, and R-19 MCP tool, `airlocks/mcp-server.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification of RECIPE code, not package exports. ⚑ D-14 / Q-C07-02 (user-owned,
 * recommended, not decided): MCP is a recipe first, on the split v2 SDK packages
 * (`@modelcontextprotocol/server`, `@modelcontextprotocol/client`); it is promoted to a
 * `@better-effect/labs-mcp` package only if the pilot needs `toMcpTool` (DL-06 labs tier). The
 * declarations below are the contract of the recipe code on the page "MCP: serve and call tools"
 * and, if promoted, the export list of that labs package. They are NOT exports of
 * `@better-effect/recipe-ai` and do not count toward its budget.
 *
 * If promoted: 3 functions (`toMcpTool`, `toMcpFailure`, `elicit`) + 7 classes (6 `McpFailure`
 * classes + `ElicitationDeclined`) = 10 runtime exports (⚑ Q-API-ai-10).
 *
 * Verified against the installed type declarations of `@modelcontextprotocol/server` and
 * `@modelcontextprotocol/client` 2.4.0 (Apache-2.0) and by a runtime probe
 * (phase2/scripts/api-ai/probe-mcp.mjs). Clean room (ST-46). Erasable syntax only (C-09).
 */
import type { CallToolResult, ServerContext, StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import type { Op, NamedError } from "./core.js";
import type { DepsOption, FailureTexts, FailuresOption } from "./recipe-ai.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Failures of MCP calls (client side and server-to-client requests)
// ─────────────────────────────────────────────────────────────────────────────

/** Common rules: as `AiFailureBase` — `cause` is non-enumerable and never serialised (⚑ D-24). */
export interface McpFailureBase<Tag extends string> extends NamedError<Tag> {
  readonly cause: unknown;
}

/**
 * The peer could not be reached or refused at transport level, or the SDK refused locally.
 * `code` is the SDK error code (`SEND_FAILED`, `NOT_CONNECTED`, `CONNECTION_CLOSED`,
 * `CAPABILITY_NOT_SUPPORTED`, `LIST_PAGINATION_EXCEEDED`, `INVALID_RESULT`, `CLIENT_HTTP_…`, …).
 * An HTTP status stays readable on `cause` only.
 */
export declare class McpUnavailable extends Error implements McpFailureBase<"McpUnavailable"> {
  constructor(fields: { readonly code: string; readonly cause?: unknown });
  readonly name: "McpUnavailable";
  readonly code: string;
  readonly cause: unknown;
  toJSON(): { readonly name: "McpUnavailable"; readonly code: string };
}

/** The SDK's own request timeout (`REQUEST_TIMEOUT`). Core `timeout(op, ms)` gives core `TimeoutLimitError` instead. */
export declare class McpTimeout extends Error implements McpFailureBase<"McpTimeout"> {
  constructor(fields?: { readonly cause?: unknown });
  readonly name: "McpTimeout";
  readonly cause: unknown;
  toJSON(): { readonly name: "McpTimeout" };
}

/** HTTP 401 / 403 from the server (`CLIENT_HTTP_AUTHENTICATION`, `CLIENT_HTTP_FORBIDDEN`, or a 403 Origin refusal). */
export declare class McpUnauthorized extends Error implements McpFailureBase<"McpUnauthorized"> {
  constructor(fields?: { readonly cause?: unknown });
  readonly name: "McpUnauthorized";
  readonly cause: unknown;
  toJSON(): { readonly name: "McpUnauthorized" };
}

/** A JSON-RPC error answer. `code`, `message` and `data` unchanged (⚑ Q-B-ai02-04: `data` adopted, `method` not). */
export declare class McpProtocolError extends Error implements McpFailureBase<"McpProtocolError"> {
  constructor(fields: { readonly code: number; readonly message: string; readonly data?: unknown; readonly cause?: unknown });
  readonly name: "McpProtocolError";
  readonly code: number;
  readonly message: string;
  readonly data: unknown;
  readonly cause: unknown;
  toJSON(): { readonly name: "McpProtocolError"; readonly code: number; readonly message: string; readonly data?: unknown };
}

/**
 * A remote tool answered with `isError: true`. Never produced by `toMcpFailure`: a raw `callTool`
 * returns such a result as a value; the op raises it explicitly with
 * `if (r.isError) return fail(new McpToolError({ result: r }))` (⚑ Q-B-ai01-13: value by default, no helper).
 */
export declare class McpToolError extends Error implements McpFailureBase<"McpToolError"> {
  constructor(fields: { readonly result: CallToolResult; readonly cause?: unknown });
  readonly name: "McpToolError";
  readonly result: CallToolResult;
  readonly cause: unknown;
  toJSON(): { readonly name: "McpToolError"; readonly result: CallToolResult };
}

/** Catch-all: anything else that was thrown (including plain `Error`s from transports). */
export declare class McpError extends Error implements McpFailureBase<"McpError"> {
  constructor(fields: { readonly cause: unknown });
  readonly name: "McpError";
  readonly cause: unknown;
  toJSON(): { readonly name: "McpError" };
}

/** Typed failure union of MCP calls. */
export type McpFailure = McpUnavailable | McpTimeout | McpUnauthorized | McpProtocolError | McpToolError | McpError;

/**
 * Classifier for rejected SDK promises (`client.callTool`, `listTools`, `ctx.mcpReq.elicitInput`, …).
 * Use as `airlock({ classify: toMcpFailure })((signal) => deps.mcp.callTool(params, { signal }))`.
 *
 * - An `McpFailure` (by `name`, also across module copies) is returned unchanged (same reference).
 * - `ProtocolError` → `McpProtocolError { code, message, data }`.
 * - SDK error `REQUEST_TIMEOUT` → `McpTimeout`; `CLIENT_HTTP_AUTHENTICATION` / `CLIENT_HTTP_FORBIDDEN`,
 *   or an SDK HTTP error with status 401 / 403 → `McpUnauthorized`; any other SDK error code →
 *   `McpUnavailable { code }`.
 * - Anything else → `McpError { cause }`. Unlike `toAiFailure`, nothing is rethrown: transports reject
 *   with plain `Error`s (⚑ Q-API-ai-11).
 */
export declare function toMcpFailure(cause: unknown): McpFailure;

// ─────────────────────────────────────────────────────────────────────────────
// 2. toMcpTool (server side)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `toMcpTool` besides `deps` and `failures`. */
export interface McpToolExtras<A> {
  /**
   * Called once with the original thrown value and the call's context when the op ends in a defect
   * (or rendering fails). Without it the defect is recorded as an exception on the active span.
   * A throw from `onDefect` is ignored (⚑ Q-B-ai03-01).
   */
  readonly onDefect?: (defect: unknown, ctx: ServerContext) => void;
  /** Maps a success value to content blocks. Default: one text block (⚑ Q-B-ai02-05). A throw is a defect. */
  readonly render?: (value: A) => CallToolResult["content"];
  /**
   * The same output schema given to `registerTool`. When present, the success value is validated
   * against it before it is sent; a mismatch is a defect (⚑ Q-B-ai02-07).
   */
  readonly outputSchema?: StandardSchemaWithJSON;
  /** Tool name for the call span `tools/call <name>` (via `withSpan`); no span without it (⚑ Q-B-ai03-01). */
  readonly name?: string;
  /** Record the JSON of the input as `gen_ai.tool.call.arguments` on the span. Default `false`. */
  readonly recordArguments?: boolean;
}

/** Second argument of `toMcpTool`. */
export type McpToolOptions<A, E, R, F> = DepsOption<R> & FailuresOption<E, F> & McpToolExtras<A>;

/**
 * Builds the callback for `McpServer.registerTool(name, config, cb)` from an op factory (N-C07-06).
 *
 * Per call (rules S-mcp-01..S-mcp-14):
 * - `makeOp(input, ctx)` gets the SDK-validated input and the call's `ServerContext` (⚑ Q-B-ai02-01);
 *   the op runs with `options.deps` and `ctx.mcpReq.signal`.
 * - `ok`: `undefined` → `{ content: [] }`; a string → one text block with the raw string
 *   (⚑ Q-B-ai02-08); a plain object → `structuredContent` (a JSON copy) plus a text block with its JSON;
 *   anything else → one text block with its JSON. `render` replaces the content. JSON-unsafe values
 *   (bigint, symbol, function, cycle, `Map`/`Set`, non-finite number) are a defect (⚑ Q-B-ai03-05).
 * - Declared failure: `{ isError: true, content: [{ type: 'text', text: failures[name](e) }] }`;
 *   never a JSON-RPC protocol error, on every protocol revision (⚑ Q-B-ai03-03).
 * - Defect: `{ isError: true, content: [{ type: 'text', text: 'Internal error' }] }`; the thrown value
 *   goes to `onDefect` (or the active span), never to the client (⚑ D-58 / Q-C07-04).
 * - Abort (client cancel, connection loss): the op settles `aborted`, its cleanup runs once, the
 *   promise rejects with the abort reason so that the SDK writes nothing for the call.
 * - Keeps no state between calls.
 */
export declare function toMcpTool<I, A>(
  makeOp: (input: I, ctx: ServerContext) => Op<A, never, {}>,
  options?: McpToolOptions<A, never, {}, {}>,
): (input: I, ctx: ServerContext) => Promise<CallToolResult>;
export declare function toMcpTool<I, A, E, R, F extends FailureTexts<E> = FailureTexts<E>>(
  makeOp: (input: I, ctx: ServerContext) => Op<A, E, R>,
  options: McpToolOptions<A, E, R, F>,
): (input: I, ctx: ServerContext) => Promise<CallToolResult>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. elicit (⚑ Q-B-ai02-02, legacy request path only)
// ─────────────────────────────────────────────────────────────────────────────

/** The user declined the elicitation form. A normal outcome the op may recover from. */
export declare class ElicitationDeclined extends Error implements NamedError<"ElicitationDeclined"> {
  constructor();
  readonly name: "ElicitationDeclined";
  toJSON(): { readonly name: "ElicitationDeclined" };
}

/**
 * Asks the client for a flat form and decodes the answer (⚑ Q-B-ai02-02, Q-B-ai02-03).
 *
 * - Sends `message` and the schema's JSON Schema (draft 2020-12 input side); a schema that is not a flat
 *   object of primitive properties is a defect before anything is sent.
 * - `accept`: the content is validated with the schema's own `~standard.validate`; a mismatch is a defect
 *   (the client broke the contract). `decline` → `ElicitationDeclined`. `cancel` → the op settles
 *   `aborted` (reason: an `AbortError` naming the cancel).
 * - SDK refusal (capability not advertised, a 2026-07-28-era request, where the SDK requires
 *   `inputRequired(…)` instead) → `McpFailure` through `toMcpFailure`.
 * - The pending request is cancelled with the call's signal.
 */
export declare function elicit<S extends StandardSchemaWithJSON>(
  ctx: ServerContext,
  request: { readonly message: string; readonly schema: S },
): Op<StandardSchemaWithJSON.InferOutput<S>, ElicitationDeclined | McpFailure, {}>;
