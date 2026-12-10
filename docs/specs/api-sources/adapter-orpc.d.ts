/**
 * @better-effect/adapter-orpc — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-14 oRPC procedure, `airlocks/orpc-server.ts`, and R-06 oRPC client, `airlocks/orpc-client.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. ⚑ marks recommended, not decided answers.
 * Clean room (ST-46). Erasable syntax only (C-09).
 *
 * Runtime exports: 3 — `opHandler` (stable candidate), `clientOps` (beta, ⚑ D-56 option a),
 * `RpcUnavailable` (⚑ Q-B-http03-06). Budget: 2 functions per D-54/D-56, +1 failure class
 * if Q-B-http03-06 is accepted.
 * Verified against @orpc/server, @orpc/contract, @orpc/client 1.16.7 type declarations.
 * Peer dependencies: @orpc/server ^1.16 (server side), @orpc/client ^1.16 (client side),
 * @better-effect/core.
 */
import type { Client, ORPCError } from "@orpc/client";
import type { ErrorMap, InferSchemaInput, Meta, Schema } from "@orpc/contract";
import type { Context, ORPCErrorConstructorMap, ProcedureHandler, ProcedureHandlerOptions } from "@orpc/server";
import type { Err, Op, Result, NameOf, NamedError } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Server: opHandler
// ─────────────────────────────────────────────────────────────────────────────

/** Fields of a NamedError failure as they go on the wire: everything but `Error` members and `name`. */
export type WireFields<F> = Omit<F, keyof Error | "name" | "toJSON">;

/** Input type of the `data` schema of one error-map item; `undefined` when it declares none. */
export type ErrorDataInput<Item> = Item extends { readonly data?: infer S }
  ? S extends Schema<any, any>
    ? InferSchemaInput<S>
    : undefined
  : undefined;

/**
 * Codes of the procedure's error map that a failure may use by name: codes without a `data`
 * schema, and codes whose `data` input accepts the failure's wire fields.
 */
export type CodeFor<F, M extends ErrorMap> = {
  [K in keyof M & string]: undefined extends ErrorDataInput<M[K]>
    ? K
    : WireFields<F> extends ErrorDataInput<M[K]>
      ? K
      : never;
}[keyof M & string];

/**
 * How one typed failure becomes a defined oRPC error of this procedure.
 * - a code (`'NOT_FOUND'`): `errors[code]({ data })` with `data` = the failure's wire fields
 *   (omitted when the code declares no `data` schema). Only codes the contract lists for this
 *   procedure, and whose data schema accepts those fields, type-check.
 * - a function: receives the failure and the procedure's error constructors; returns the
 *   `ORPCError` to throw. A throw inside it is a defect.
 */
export type ProcedureFailureEntry<F, M extends ErrorMap> =
  | CodeFor<F, M>
  | ((failure: F, errors: ORPCErrorConstructorMap<M>) => ORPCError<any, any>);

/** Exactly one entry per `name` of `E` (⚑ D-54 option a). `ParseError` appears only if the op decodes. */
export type ProcedureFailures<E, M extends ErrorMap> = {
  readonly [T in NameOf<E>]: ProcedureFailureEntry<Extract<E, { readonly name: T }>, M>;
};

/** Deps per call: an object, or a function of the call signal and the oRPC context. */
export type ProcedureDeps<R, C> = R | ((signal: AbortSignal, context: C) => R | PromiseLike<R>);

export interface OpHandlerOptions<E, R, C, M extends ErrorMap> {
  readonly deps: ProcedureDeps<R, C>;
  readonly failures: NoInfer<ProcedureFailures<E, M>>;
}

/**
 * Streaming results (⚑ D-56 option a, D-06): an op whose value is an async iterable answers
 * with an oRPC event iterator. Items are plain values. To end the stream with an expected
 * failure after items were sent, the generator *returns* `err(failure)` (core `err`); the
 * integration maps it through the same `failures` record and the client receives one terminal
 * defined error. A throw from the iterable is a defect (generic error event, no detail, DL-27).
 * ⚑ Q-API-adapter-orpc-02 (return-value convention; new, not decided).
 */
export type StreamEnd<E> = void | undefined | Err<E>;

/**
 * Implements one contract procedure with an op (⚑ D-54 option a / Q-C21-01).
 *
 *     os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps, failures: { UserNotFound: 'NOT_FOUND' } }))
 *
 * Per call: resolve deps; call `make(options)` once; run the op with oRPC's `signal`
 * (a never-aborting signal when oRPC gives none); then
 * - ok: return the value (oRPC validates it against the contract's output schema; a mismatch is
 *   oRPC's internal error, i.e. a defect: generic code, detail server-side only, ⚑ Q-B-http02-04);
 * - failure: throw the `ORPCError` built from `failures[e.name]`;
 * - defect: rethrow the original value; oRPC answers its generic internal error and passes the
 *   original to interceptors (`onError`) once (DL-27);
 * - aborted: rethrow `signal.reason`.
 */
export declare function opHandler<
  A,
  E,
  R,
  TCtx extends Context = Context,
  TInput = unknown,
  M extends ErrorMap = ErrorMap,
  TMeta extends Meta = Meta,
>(
  make: (options: ProcedureHandlerOptions<TCtx, TInput, ORPCErrorConstructorMap<M>, TMeta>) => Op<A, E, R>,
  options: OpHandlerOptions<E, R, TCtx, M>,
): ProcedureHandler<TCtx, TInput, A, M, TMeta>;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Client: clientOps (beta)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The failure of a lifted call whose transport failed: no answer, a refused connection, an empty
 * or cut-off body (⚑ Q-B-http03-06, recommended: shipped as the default `toFailure`).
 * `procedure` is the dotted procedure path. `cause` is kept on the instance, never on the wire
 * (⚑ D-24 / Q-C11-09). `message` is `<procedure> unavailable: <cause message>`.
 */
export declare class RpcUnavailable extends Error implements NamedError<"RpcUnavailable"> {
  constructor(fields: { readonly procedure: string; readonly cause: unknown });
  readonly name: "RpcUnavailable";
  readonly procedure: string;
  readonly cause: unknown;
  toJSON(): { readonly name: "RpcUnavailable"; readonly [field: string]: unknown };
}

/** Defined error codes of one procedure client's error type. */
export type CodeOfError<Err> = Err extends ORPCError<infer K extends string, any> ? K : never;

/** `data` type of code `K` in one procedure client's error type. */
export type DataOfError<Err, K extends string> = Err extends ORPCError<K, infer D> ? D : never;

/** Every defined code of every procedure of a (nested) client. */
export type ClientCodes<C> = C extends Client<any, any, any, infer Err>
  ? CodeOfError<Err>
  : C extends object
    ? { [K in keyof C]: ClientCodes<C[K]> }[keyof C]
    : never;

/** `data` type for code `K` anywhere in a (nested) client. */
export type ClientData<C, K extends string> = C extends Client<any, any, any, infer Err>
  ? DataOfError<Err, K>
  : C extends object
    ? { [P in keyof C]: ClientData<C[P], K> }[keyof C]
    : never;

/** One mapper per defined code: turns the error's `data` into a typed failure (usually a `NamedError`). */
export type ClientFailures<C> = {
  readonly [K in ClientCodes<C>]: (data: ClientData<C, K>, error: ORPCError<K, ClientData<C, K>>) => unknown;
};

/** Failures a set of codes maps to. */
export type MappedFailure<M, K> = K extends keyof M ? (M[K] extends (...args: any) => infer F ? F : never) : never;

/**
 * Value of a lifted call: a streaming procedure gives an async iterable of `Result` items:
 * `ok(item)` per item, then at most one terminal `err(failure)` for a defined error or a
 * transport failure after the head (⚑ D-56 option a, D-06; ⚑ Q-API-adapter-orpc-03).
 */
export type LiftedValue<O, F> = O extends AsyncIterable<infer T> ? AsyncIterable<Result<T, F>> : O;

/** Arguments of a lifted call: the procedure's input, then the client context when it has one. */
export type LiftedArgs<Ctx, I> = undefined extends I ? [input?: I, context?: Ctx] : [input: I, context?: Ctx];

/** The client with each procedure replaced by a function returning an op. */
export type ClientOps<C, M, U> = C extends Client<infer Ctx, infer I, infer O, infer Err>
  ? (...args: LiftedArgs<Ctx, I>) => Op<LiftedValue<O, MappedFailure<M, CodeOfError<Err>> | U>, MappedFailure<M, CodeOfError<Err>> | U, {}>
  : { readonly [K in keyof C]: ClientOps<C[K], M, U> };

export interface ClientOpsOptions<C, M extends ClientFailures<C>, U> {
  /** Exhaustive: one mapper per defined code of the client (⚑ D-56 option a, D-54 rule). */
  readonly failures: M;
  /** Transport failure mapper. Default: `(cause, procedure) => new RpcUnavailable({ procedure, cause })`. */
  readonly toFailure?: (cause: unknown, procedure: string) => U;
}

/**
 * Lifts an oRPC client into ops (beta, ⚑ D-56 option a / Q-C21-02).
 *
 *     const api = clientOps(client, { failures: { NOT_FOUND: (d) => new UserNotFound(d) } })
 *     const user = await use(api.users.get({ id }))
 *
 * Per call: the op passes its own `signal` to the client call and waits for the answer.
 * - answer → `ok` (no input or output check of its own, ⚑ Q-B-http02-09 / Q-B-http02-04);
 * - defined `ORPCError` (`defined === true`) → `failures[code](data, error)` as typed failure;
 * - `ORPCError` that is not defined (undeclared status, generic internal error) → defect
 *   (⚑ Q-B-http02-16);
 * - abort of the op's signal → aborted (the late answer is discarded);
 * - anything else thrown by the link (network, empty or cut body) → `toFailure(cause, path)`.
 * Building the lifted object calls nothing; procedures are looked up on first property access.
 */
export declare function clientOps<C extends object, const M extends ClientFailures<C>>(
  client: C,
  options: { readonly failures: M },
): ClientOps<C, M, RpcUnavailable>;
export declare function clientOps<C extends object, const M extends ClientFailures<C>, U>(
  client: C,
  options: ClientOpsOptions<C, M, U> & { readonly toFailure: (cause: unknown, procedure: string) => U },
): ClientOps<C, M, U>;
