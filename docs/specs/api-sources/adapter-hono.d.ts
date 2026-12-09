/**
 * @better-effect/adapter-hono — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-12 HTTP route (Hono), `airlocks/hono.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every ⚑ marks a recommended answer from
 * R5 (reconcile/R5-decision-list.md) or a new Q-API-adapter-* question; none is decided.
 * Clean room (ST-46). Erasable syntax only (C-09).
 *
 * Runtime exports: 1 (`opRoute`; budget 1 per ⚑ D-54 option a / Q-C22-04).
 * Verified against hono 4.13.23 type declarations (`Context`, `Handler`, `Env`, `Input`).
 * Peer dependencies: hono ^4.13, @better-effect/core, @better-effect/schema.
 */
import type { Context, Env, Handler, Input } from "hono";
import type { Op, NameOf } from "./core.js";
import type { InferOutput, ParseError, StandardSchema } from "./schema.js";

// ─────────────────────────────────────────────────────────────────────────────
// Shared op → handler contract (identical in adapter-fastify; see adapter-http.md §A)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A response described as data, for `failures` entries that want status and headers without
 * building a `Response` (⚑ Q-B-http02-08, recommended, not decided).
 * - `headers`: string values only; an entry whose value is `undefined` is not sent.
 *   Declared headers are written after the ones `body` implies, so a declared
 *   `content-type` wins.
 * - `body`: any platform `BodyInit` or `null`. Strings get `text/plain; charset=utf-8`
 *   unless `content-type` is declared.
 */
export interface Reply {
  readonly status: number;
  readonly headers?: { readonly [name: string]: string | undefined };
  readonly body?: BodyInit | null;
}

/**
 * How one typed failure becomes an HTTP response.
 * - `number`: that status with body `JSON.stringify(failure)` (the `NamedError` wire form
 *   `{ name, ...fields }`, never `stack` or `cause`) and `content-type: application/json`
 *   (⚑ Q-B-http03-01, recommended: `name` plus fields).
 * - function: called once with the failure; returns a `Response` or a `Reply`, possibly async.
 *   A throw or rejection inside it is a defect (framework error handler).
 */
export type FailureEntry<F> = number | ((failure: F) => Response | Reply | PromiseLike<Response | Reply>);

/**
 * The exhaustive failure record: exactly one entry per `name` of `E` (⚑ D-54 option a).
 * A missing tag is a compile error ("property is missing"); an extra key is a compile error
 * (excess property / `never`). `ParseError` is part of `E` whenever the route decodes input.
 * When `E` is `never`, the record is `{}`.
 */
export type Failures<E> = { readonly [T in NameOf<E>]: FailureEntry<Extract<E, { readonly name: T }>> };

/**
 * Where deps come from, per request.
 * - an object: used as is for every request;
 * - a function: called once per request with the request signal and the framework context
 *   (here the Hono `Context`); may be async. a `wire({ … })` wiring from `@better-effect/wire`, run once per request (lazy and shared, DL-32),
 *   fits directly (it ignores the second argument); on Workers, `(_signal, c) => c.env.deps` reads
 *   the per-invocation deps view that `workerHandler` passes to `app.fetch` (S-workers-04).
 * A throw or rejection from the function is a defect. The integration never disposes deps.
 * Same shape as adapter-fastify (`FastifyRequest`) and adapter-orpc `ProcedureDeps` (oRPC context)
 * (consistency pass, 29 Nov; ⚑ Q-API-adapter-workers-07, recommended, not decided).
 */
export type DepsSource<R, C = unknown> = R | ((signal: AbortSignal, context: C) => R | PromiseLike<R>);

/**
 * Request input slots that the integration decodes before the op starts. Each value is a Standard
 * Schema validator. A failed check becomes `ParseError` (from `@better-effect/schema`) with every
 * issue's path prefixed by the slot name: `['body', 'email']`, `['query', 'page']`
 * (⚑ Q-API-schema-08; replaces the `slot` field assumed by Q-B-http02-07).
 */
export interface InputSchemas {
  /** Route parameters as the framework decoded them (strings). */
  readonly params?: StandardSchema;
  /** Query string as a record; a repeated key is an array of strings. */
  readonly query?: StandardSchema;
  /** Request headers as a record with lower-case names. */
  readonly headers?: StandardSchema;
  /**
   * JSON request body. The integration reads the body only when this slot is given; without it
   * the body stream is left unread for the op (B-HttpApiBuilder-http02-21).
   */
  readonly body?: StandardSchema;
}

/** The decoded input handed to `make`: one field per declared slot, typed by the validator's output. */
export type DecodedInput<I extends InputSchemas> = {
  readonly [K in keyof I]: I[K] extends StandardSchema ? InferOutput<I[K]> : never;
};

/** `ParseError` joins the failures only when at least one input slot is declared. */
export type WithInputFailure<E, I> = [keyof I] extends [never] ? E : E | ParseError;

// ─────────────────────────────────────────────────────────────────────────────
// opRoute
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Options of `opRoute`. `input` is optional; when it declares at least one slot, `ParseError`
 * joins the failures that `failures` must map (⚑ D-54 option a: "including ParseError when input is decoded").
 */
export interface RouteOptions<E, R, I extends InputSchemas, C = unknown> {
  readonly input?: I;
  readonly deps: DepsSource<R, C>;
  readonly failures: NoInfer<Failures<WithInputFailure<E, I>>>;
}

/**
 * Turns an op into a Hono handler (⚑ D-54 option a / Q-C21-01, Q-C22-04).
 *
 *     app.get('/users/:id', opRoute((c) => getUser(c.req.param('id')!), { deps, failures: { UserNotFound: 404 } }))
 *
 * Per request, in this order:
 * 1. If `input` is given: decode each declared slot (params, query, headers, then body); the
 *    first slot that fails ends the request through `failures.ParseError`; the op is not built.
 * 2. Resolve deps (`DepsSource`, called with the request signal and `c`), call `make(c, input)` once, run the op with
 *    `{ signal: c.req.raw.signal }`.
 * 3. Map the ending:
 *    - ok: the returned `Response`, untouched except the no-body rule (S-http-07).
 *    - failure: `failures[e.name]`.
 *    - defect: rethrown unchanged, so `app.onError` sees it exactly once (DL-27).
 *    - aborted: an empty `Response` with status 499 (⚑ Q-B-http01-03); `onError` is not called.
 *
 * Building the handler runs nothing (B-HttpApiBuilder-http02-05).
 * The op's value must be a `Response`; anything else is a defect (`TypeError`) (⚑ Q-B-http01-02).
 * Typing note: Hono's path-parameter types do not flow through a generic handler; read
 * parameters through `input.params` (typed by the validator) or `c.req.param(name)!`.
 */
export declare function opRoute<E, R, const I extends InputSchemas = {}, HE extends Env = any, P extends string = any, HI extends Input = {}>(
  make: (c: Context<HE, P, HI>, input: DecodedInput<I>) => Op<Response, E, R>,
  options: RouteOptions<E, R, I, Context<HE, P, HI>>,
): Handler<HE, P, HI>;
