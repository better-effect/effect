/* eslint-disable @typescript-eslint/no-empty-object-type -- `{}` is the intended "no deps" type: neutral element of intersection, and `{} extends R` detects optional deps */
import type { Err, Ok, Result } from './result.ts';

export interface Clock {
  now(): number;
  sleep(ms: number, options?: SleepOptions): Promise<void>;
  monotonic?(): number;
}

/** The context fields a run hook may set when it calls `next`. @see https://better-effect.dev/api/core/HookFields */
export type HookFields = Omit<
  RunContext,
  'runHook' | 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'
>;

/** A hook on the context that runs around every run of a named op. @see https://better-effect.dev/api/core/RunHook */
export type RunHook = <A, E, R>(
  name: string,
  deps: R,
  ctx: RunContext,
  next: (deps: R, fields?: HookFields) => Promise<Ok<A> | Err<E>>,
) => Promise<Ok<A> | Err<E>>;

export interface RunContext {
  readonly signal?: AbortSignal;
  readonly clock?: Clock;
  readonly random?: () => number;
  /** Which try of a retried op this is, counting from 1 (a whole number, 1 or more). */
  readonly attempt?: number;
  /** The host's sink for detached work: it gets one promise per `waitUntil` call; the promise never rejects. */
  readonly waitUntil?: (work: Promise<Result<unknown, unknown>>) => void;
  /** The owner's shutdown signal. With a host sink, detached work runs on this very signal (the host's own limits apply). */
  readonly shutdown?: AbortSignal;
  /** Without a host sink: how long detached work may keep running after the run is cancelled, in ms. Default 30_000; `Infinity` waits. */
  readonly detachGraceMs?: number;
  readonly runHook?: RunHook;
}

export interface Op<A, E = never, R = {}> {
  (deps: R, ctx?: RunContext): Promise<Result<A, E>>;
}

export type AnyOp = Op<unknown, unknown, never>;
export type ValueOf<O> = O extends Op<infer A, unknown, never> ? A : never;
export type ErrorOf<O> = O extends Op<unknown, infer E, never> ? E : never;
export type Deps<O> = O extends Op<unknown, unknown, infer R> ? R : never;

export interface OpSpec {
  readonly errors?: unknown;
  readonly deps?: object;
}
export type SpecErrors<S> = S extends { readonly errors: infer E } ? E : never;
export type SpecDeps<S> = S extends { readonly deps: infer R } ? R : {};

export interface SleepOptions {
  readonly signal?: AbortSignal | null | undefined;
}

export interface OpContext<E, R> {
  readonly deps: R;
  readonly signal: AbortSignal;
  use<A, E2, R2>(sub: UseArg<A, E2, R2, E, R>): Promise<A>;
  fail(error: E): never;
  now(): number;
  sleep(ms: number, options?: SleepOptions): Promise<void>;
  random(): number;
  readonly attempt: number;
  /** Starts an op at once, detached from this one: not aborted with it, its Result goes to the host's sink. */
  waitUntil(sub: Op<unknown, unknown, R>): void;
}

// Parameter of `use`. When the sub-op does not fit, the parameter type becomes a message literal,
// so tsc prints one line that names the offending error tag or dep key.
export type UseArg<A, E2, R2, E, R> = [Exclude<E2, E>] extends [never]
  ? [R] extends [R2]
    ? Op<A, E2, R2>
    : `use: dep not declared: ${Exclude<keyof R2, keyof R> & string}`
  : `use: error not declared: ${TagOf<Exclude<E2, E>>}`;

export type RunArgs<R> = {} extends R ? [deps?: R, ctx?: RunContext] : [deps: R, ctx?: RunContext];

export type Intersect<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void
  ? I
  : never;
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
export type ReturnedError<X> = X extends AnyOp ? ErrorOf<X> : never;
export type ReturnedDeps<X> = Intersect<X extends AnyOp ? Deps<X> : {}>;

export type TagOf<E> = E extends { readonly name: infer T extends string } ? T : never;
export type Handlers<E> = {
  readonly [T in TagOf<E>]?: (error: Extract<E, { readonly name: T }>) => unknown;
};
export type UnknownTags<E, H> = [Exclude<keyof H, TagOf<E>>] extends [never]
  ? []
  : [unknownTag: Exclude<keyof H, TagOf<E>>];
export type HandlerReturn<H> = {
  [K in keyof H]: H[K] extends (error: never) => infer X ? X : never;
}[keyof H];
export type Recovered<O, H> = Op<
  ValueOf<O> | ReturnedValue<HandlerReturn<H>>,
  Exclude<ErrorOf<O>, { readonly name: keyof H }> | ReturnedError<HandlerReturn<H>>,
  Deps<O> & ReturnedDeps<HandlerReturn<H>>
>;

export interface SpawnOptions {
  readonly key?: PropertyKey;
  readonly signal?: AbortSignal;
}
export interface Task<A, E> {
  readonly done: Promise<Result<A, E>>;
  abort(reason?: unknown): void;
}
export interface Scope<E, R> {
  spawn<A>(op: Op<A, E, R>, options?: SpawnOptions): Task<A, E>;
  abort(reason?: unknown): Promise<void>;
  readonly size: number;
  readonly signal: AbortSignal;
}

export type OpCollection = readonly AnyOp[] | { readonly [key: string | symbol]: AnyOp };
export type MemberOf<T> = T extends readonly AnyOp[] ? T[number] : T[keyof T];
export type DepsOfAll<T> = Intersect<Deps<MemberOf<T>>>;
export type ValuesOf<T> = { -readonly [K in keyof T]: ValueOf<T[K]> };
export type ResultsOf<T> = { -readonly [K in keyof T]: Result<ValueOf<T[K]>, ErrorOf<T[K]>> };
export interface AllOptions {
  readonly concurrency?: number | 'unbounded';
}
export interface TimeoutOptions<X> {
  readonly orElse: () => X;
}

export interface Resource<T> extends AsyncDisposable {
  readonly value: T;
}
export interface ResourceOptions {
  readonly releaseDeadline?: number;
}
