import type { Err, Ok, Result } from './result.ts';

/**
 * The time source of a run: the current time, a sleep, and an optional monotonic reading.
 * @see https://better-effect.dev/api/core/Clock
 */
export interface Clock {
  readonly now: () => number;
  readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
  readonly monotonic?: () => number;
}

/**
 * The context fields that a `runHook` can change for the op it runs around.
 * @see https://better-effect.dev/api/core/HookFields
 */
export type HookFields = Omit<
  RunContext,
  'runHook' | 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'
>;

/**
 * A function that runs around every named op and ends with the outcome of `next`.
 * @see https://better-effect.dev/api/core/RunHook
 */
export type RunHook = <A, E, R>(
  name: string,
  deps: R,
  ctx: RunContext,
  next: (deps: R, fields?: HookFields) => Promise<Ok<A> | Err<E>>,
) => Promise<Ok<A> | Err<E>>;

/**
 * The options of one run, which every op passes on to the ops that it uses.
 * @see https://better-effect.dev/api/core/RunContext
 */
export interface RunContext {
  readonly signal?: AbortSignal;
  readonly clock?: Clock;
  readonly random?: () => number;
  readonly attempt?: number;
  readonly waitUntil?: (work: Work) => void;
  readonly shutdown?: AbortSignal;
  readonly detachGraceMs?: number;
  readonly runHook?: RunHook;
  readonly dev?: { readonly stack?: boolean };
}

/**
 * A lazy async operation with a typed value, typed failures and typed deps.
 * @see https://better-effect.dev/api/core/Op
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type Op<A, E = never, R = {}> = (deps: R, ctx?: RunContext) => Promise<Result<A, E>>;

/**
 * An op of any value, failure and deps type, for use as a type constraint.
 * @see https://better-effect.dev/api/core/AnyOp
 */
export type AnyOp = Op<unknown, unknown, never>;
/**
 * An op of any value and failure type that needs no known deps, so any caller can start it.
 * @see https://better-effect.dev/api/kernel/RunnableOp
 */
export type RunnableOp = Op<unknown, unknown, unknown>;
/**
 * The promise of a detached op that a run hands to `waitUntil`.
 * @see https://better-effect.dev/api/core/Work
 */
export type Work = Promise<Result<unknown, unknown>>;
/**
 * The value type that an op ends with.
 * @see https://better-effect.dev/api/core/ValueOf
 */
export type ValueOf<O> = O extends Op<infer A, unknown, never> ? A : never;
/**
 * The failure type that an op declares.
 * @see https://better-effect.dev/api/core/ErrorOf
 */
export type ErrorOf<O> = O extends Op<unknown, infer E, never> ? E : never;
/**
 * The deps type that an op needs.
 * @see https://better-effect.dev/api/core/Deps
 */
export type Deps<O> = O extends Op<unknown, unknown, infer R> ? R : never;

/**
 * The type parameter of `op` that declares the failures and the deps of the op.
 * @see https://better-effect.dev/api/core/OpSpec
 */
export interface OpSpec {
  readonly errors?: unknown;
  readonly deps?: object;
}
/**
 * The failure type that an `OpSpec` declares.
 * @see https://better-effect.dev/api/core/SpecErrors
 */
export type SpecErrors<S> = S extends { readonly errors: infer E } ? E : never;
/**
 * The deps type that an `OpSpec` declares.
 * @see https://better-effect.dev/api/core/SpecDeps
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type SpecDeps<S> = S extends { readonly deps: infer R } ? R : {};

/**
 * The options of a `sleep` call: the signal that ends the wait early.
 * @see https://better-effect.dev/api/core/SleepOptions
 */
export interface SleepOptions {
  readonly signal?: AbortSignal | null | undefined;
}

/**
 * The argument of an op body: its deps, its signal, and the functions to use other ops and to fail.
 * @see https://better-effect.dev/api/core/OpContext
 */
export interface OpContext<E, R> {
  readonly deps: R;
  readonly signal: AbortSignal;
  readonly use: <A>(sub: Op<A, E, R>) => Promise<A>;
  readonly fail: (error: E) => never;
  readonly now: () => number;
  readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
  readonly random: () => number;
  readonly attempt: number;
  readonly waitUntil: (sub: Op<unknown, unknown, R>) => void;
}

/**
 * The arguments of `run` after the op: the deps are optional when the op needs none.
 * @see https://better-effect.dev/api/core/RunArgs
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type RunArgs<R> = {} extends R ? [deps?: R, ctx?: RunContext] : [deps: R, ctx?: RunContext];

/**
 * The intersection of the members of a union type.
 * @see https://better-effect.dev/api/core/Intersect
 */
export type Intersect<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void
  ? I
  : never;
/**
 * The value type of what a callback returns: the value of an op, or the awaited value.
 * @see https://better-effect.dev/api/core/ReturnedValue
 */
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
/**
 * The failure type of what a callback returns: the failures of an op, or `never`.
 * @see https://better-effect.dev/api/core/ReturnedError
 */
export type ReturnedError<X> = X extends AnyOp ? ErrorOf<X> : never;
/**
 * The deps type of what a callback returns: the deps of an op, or no deps.
 * @see https://better-effect.dev/api/core/ReturnedDeps
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type ReturnedDeps<X> = Intersect<X extends AnyOp ? Deps<X> : {}>;

/**
 * The literal `name` type of an error type.
 * @see https://better-effect.dev/api/core/NameOf
 */
export type NameOf<E> = E extends { readonly name: infer T extends string } ? T : never;
/**
 * The handlers of `recover`: one optional function for each error name.
 * @see https://better-effect.dev/api/core/Handlers
 */
export type Handlers<E> = {
  readonly [T in NameOf<E>]?: (error: Extract<E, { readonly name: T }>) => unknown;
};
/**
 * A compile error for each handler key that is no error name of the op.
 * @see https://better-effect.dev/api/core/UnknownTags
 */
export type UnknownTags<E, H> = [Exclude<keyof H, NameOf<E>>] extends [never]
  ? []
  : [unknownTag: Exclude<keyof H, NameOf<E>>];
/**
 * The handlers of `recover` with a compile error on each handler that returns an op.
 * @see https://better-effect.dev/api/kernel/ValueHandlers
 */
export type ValueHandlers<H> = {
  readonly [K in keyof H]: H[K] extends (error: never) => infer X
    ? [Extract<Awaited<X>, AnyOp>] extends [never]
      ? H[K]
      : 'recover handler returns an op; use orElse for an op or mapError for a new failure'
    : H[K];
};
/**
 * The union of the values that the handlers of `recover` return.
 * @see https://better-effect.dev/api/core/HandlerReturn
 */
export type HandlerReturn<H> = {
  [K in keyof H]: H[K] extends (error: never) => infer X ? Awaited<X> : never;
}[keyof H];
/**
 * The type of an op after `recover`, without the failures that the handlers take.
 * @see https://better-effect.dev/api/core/Recovered
 */
export type Recovered<O, H> = Op<
  ValueOf<O> | HandlerReturn<H>,
  Exclude<ErrorOf<O>, { readonly name: keyof H }>,
  Deps<O>
>;

/**
 * The options of `spawn` in a scope: a key for the child and a signal that aborts it.
 * @see https://better-effect.dev/api/core/SpawnOptions
 */
export interface SpawnOptions {
  readonly key?: PropertyKey;
  readonly signal?: AbortSignal;
}
/**
 * A child that a scope started: the promise of its result and a function that aborts it.
 * @see https://better-effect.dev/api/core/Task
 */
export interface Task<A, E> {
  readonly done: Promise<Result<A, E>>;
  readonly abort: (reason?: unknown) => void;
}
/**
 * The argument of a `scope` body: it starts children and aborts them.
 * @see https://better-effect.dev/api/core/Scope
 */
export interface Scope<E, R> {
  readonly spawn: <A>(op: Op<A, E, R>, options?: SpawnOptions) => Task<A, E>;
  readonly abort: (reason?: unknown) => Promise<void>;
  readonly size: number;
  readonly signal: AbortSignal;
}

/**
 * A list or a record of ops, the input of `all` and `allSettled`.
 * @see https://better-effect.dev/api/core/OpCollection
 */
export type OpCollection = readonly AnyOp[] | Readonly<Record<string | symbol, AnyOp>>;
/**
 * The union of the ops in a list or a record.
 * @see https://better-effect.dev/api/core/MemberOf
 */
export type MemberOf<T> = T extends readonly AnyOp[] ? T[number] : T[keyof T];
/**
 * The deps that all ops of a list or a record need together.
 * @see https://better-effect.dev/api/core/DepsOfAll
 */
export type DepsOfAll<T> = Intersect<Deps<MemberOf<T>>>;
/**
 * The values of the ops of a list or a record, in the same shape.
 * @see https://better-effect.dev/api/core/ValuesOf
 */
export type ValuesOf<T> = { -readonly [K in keyof T]: ValueOf<T[K]> };
/**
 * The results of the ops of a list or a record, in the same shape.
 * @see https://better-effect.dev/api/core/ResultsOf
 */
export type ResultsOf<T> = { -readonly [K in keyof T]: Result<ValueOf<T[K]>, ErrorOf<T[K]>> };
/**
 * The options of `all` and `allSettled`: how many ops run at the same time.
 * @see https://better-effect.dev/api/core/AllOptions
 */
export interface AllOptions {
  readonly concurrency?: number | 'unbounded';
}
/**
 * The options of `timeout`: the op to run when the time limit passes.
 * @see https://better-effect.dev/api/core/TimeoutOptions
 */
export interface TimeoutOptions<X extends AnyOp> {
  readonly orElse: () => X;
}

/**
 * A value that is released when its `await using` block ends.
 * @see https://better-effect.dev/api/core/Resource
 */
export interface Resource<T> extends AsyncDisposable {
  readonly value: T;
}
/**
 * The options of `resource`: how long the release may take.
 * @see https://better-effect.dev/api/core/ResourceOptions
 */
export interface ResourceOptions {
  readonly releaseDeadline?: number;
}
