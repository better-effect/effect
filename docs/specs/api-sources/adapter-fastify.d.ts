/**
 * @better-effect/adapter-fastify — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-13 HTTP route (Fastify), `airlocks/fastify.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. ⚑ marks recommended, not decided answers.
 * Admission: Fastify is one of the eight integrations of G2 §5.1, which ⚑ D-14 option b keeps
 * (recommended, not decided); RISK-05 caps core-owned integrations at six, so its owner/labs
 * status is open (Q-API-adapter-http-08).
 * Clean room (ST-46). Erasable syntax only (C-09).
 *
 * Runtime exports: 1 (`opRoute`; budget 1 per ⚑ D-54 option a / Q-C22-04).
 * Verified against fastify 5.12.8 type declarations (`FastifyRequest.signal`,
 * `RouteHandlerMethod`, `RouteGenericInterface`; `reply.send(Response)` is supported).
 * Peer dependencies: fastify ^5.12, @better-effect/core, @better-effect/schema.
 */
import type {
  FastifyReply,
  FastifyRequest,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
  RouteGenericInterface,
  RouteHandlerMethod,
} from "fastify";
import type { Op, NameOf } from "./core.js";
import type { InferOutput, ParseError, StandardSchema } from "./schema.js";

// ── Shared op → handler contract (identical to adapter-hono; see adapter-http.md §A) ──

/** A response described as data (⚑ Q-B-http02-08). Same rules as in adapter-hono. */
export interface Reply {
  readonly status: number;
  readonly headers?: { readonly [name: string]: string | undefined };
  readonly body?: BodyInit | null;
}

/** `number` (JSON wire form of the failure, ⚑ Q-B-http03-01) or a mapper to `Response | Reply`. */
export type FailureEntry<F> = number | ((failure: F) => Response | Reply | PromiseLike<Response | Reply>);

/** Exactly one entry per `name` of `E` (⚑ D-54 option a). */
export type Failures<E> = { readonly [T in NameOf<E>]: FailureEntry<Extract<E, { readonly name: T }>> };

/**
 * Deps per request: an object, or a function called once per request with the request signal
 * and the framework context (here the `FastifyRequest`). Same shape as adapter-hono and
 * adapter-orpc (consistency pass, 29 Nov; ⚑ Q-API-adapter-workers-07, recommended, not decided).
 */
export type DepsSource<R, C = unknown> = R | ((signal: AbortSignal, context: C) => R | PromiseLike<R>);

/**
 * Input slots decoded before the op starts; `ParseError` issue paths start with the slot name
 * (⚑ Q-API-schema-08). Fastify has already parsed the body with its content-type parser, so
 * `body` validates `request.body` (whatever that parser produced).
 */
export interface InputSchemas {
  readonly params?: StandardSchema;
  readonly query?: StandardSchema;
  readonly headers?: StandardSchema;
  readonly body?: StandardSchema;
}

export type DecodedInput<I extends InputSchemas> = {
  readonly [K in keyof I]: I[K] extends StandardSchema ? InferOutput<I[K]> : never;
};

/** Ends with `ParseError` only when at least one input slot is declared. */
export type WithInputFailure<E, I> = [keyof I] extends [never] ? E : E | ParseError;

/** Options of `opRoute`; see adapter-hono `RouteOptions`. */
export interface RouteOptions<E, R, I extends InputSchemas, C = unknown> {
  readonly input?: I;
  readonly deps: DepsSource<R, C>;
  readonly failures: NoInfer<Failures<WithInputFailure<E, I>>>;
}

/** The Fastify handler type `opRoute` returns, for one route generic. */
export type OpRouteHandler<RG extends RouteGenericInterface> = RouteHandlerMethod<
  RawServerDefault,
  RawRequestDefaultExpression<RawServerDefault>,
  RawReplyDefaultExpression<RawServerDefault>,
  RG
>;

/**
 * Turns an op into a Fastify route handler (⚑ D-54 option a / Q-C21-01, Q-C22-04).
 *
 *     app.get('/users/:id', opRoute((req) => getUser(req.params.id), { deps, failures: { UserNotFound: 404 } }))
 *
 * Same per-request contract as adapter-hono `opRoute` (adapter-http.md §A), with Fastify's
 * names: the signal is `request.signal`; a defect is rethrown so `setErrorHandler` sees it once;
 * the result is sent with `reply.send(response)`; an abort sends an empty 499 unless the
 * connection is already gone.
 */
export declare function opRoute<E, R, const I extends InputSchemas = {}, RG extends RouteGenericInterface = RouteGenericInterface>(
  make: (request: FastifyRequest<RG>, reply: FastifyReply<RG>, input: DecodedInput<I>) => Op<Response, E, R>,
  options: RouteOptions<E, R, I, FastifyRequest<RG>>,
): OpRouteHandler<RG>;
