import type { Err, Ok, Result } from './result.ts';

export interface Clock {
  readonly now: () => number;
  readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
  readonly monotonic?: () => number;
}

export type HookFields = Omit<
  RunContext,
  'runHook' | 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'
>;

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
  readonly attempt?: number;
  readonly waitUntil?: (work: Work) => void;
  readonly shutdown?: AbortSignal;
  readonly detachGraceMs?: number;
  readonly runHook?: RunHook;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type Op<A, E = never, R = {}> = (deps: R, ctx?: RunContext) => Promise<Result<A, E>>;

export type AnyOp = Op<unknown, unknown, never>;
export type RunnableOp = Op<unknown, unknown, unknown>;
export type Work = Promise<Result<unknown, unknown>>;
export type ValueOf<O> = O extends Op<infer A, unknown, never> ? A : never;
export type ErrorOf<O> = O extends Op<unknown, infer E, never> ? E : never;
export type Deps<O> = O extends Op<unknown, unknown, infer R> ? R : never;

export interface OpSpec {
  readonly errors?: unknown;
  readonly deps?: object;
}
export type SpecErrors<S> = S extends { readonly errors: infer E } ? E : never;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type SpecDeps<S> = S extends { readonly deps: infer R } ? R : {};

export interface SleepOptions {
  readonly signal?: AbortSignal | null | undefined;
}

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

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type RunArgs<R> = {} extends R ? [deps?: R, ctx?: RunContext] : [deps: R, ctx?: RunContext];

export type Intersect<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void
  ? I
  : never;
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
export type ReturnedError<X> = X extends AnyOp ? ErrorOf<X> : never;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export type ReturnedDeps<X> = Intersect<X extends AnyOp ? Deps<X> : {}>;

export type NameOf<E> = E extends { readonly name: infer T extends string } ? T : never;
export type Handlers<E> = {
  readonly [T in NameOf<E>]?: (error: Extract<E, { readonly name: T }>) => unknown;
};
export type UnknownTags<E, H> = [Exclude<keyof H, NameOf<E>>] extends [never]
  ? []
  : [unknownTag: Exclude<keyof H, NameOf<E>>];
export type ValueHandlers<H> = {
  readonly [K in keyof H]: H[K] extends (error: never) => infer X
    ? [Extract<Awaited<X>, AnyOp>] extends [never]
      ? H[K]
      : 'recover handler returns an op; use orElse for an op or mapError for a new failure'
    : H[K];
};
export type HandlerReturn<H> = {
  [K in keyof H]: H[K] extends (error: never) => infer X ? Awaited<X> : never;
}[keyof H];
export type Recovered<O, H> = Op<
  ValueOf<O> | HandlerReturn<H>,
  Exclude<ErrorOf<O>, { readonly name: keyof H }>,
  Deps<O>
>;

export interface SpawnOptions {
  readonly key?: PropertyKey;
  readonly signal?: AbortSignal;
}
export interface Task<A, E> {
  readonly done: Promise<Result<A, E>>;
  readonly abort: (reason?: unknown) => void;
}
export interface Scope<E, R> {
  readonly spawn: <A>(op: Op<A, E, R>, options?: SpawnOptions) => Task<A, E>;
  readonly abort: (reason?: unknown) => Promise<void>;
  readonly size: number;
  readonly signal: AbortSignal;
}

export type OpCollection = readonly AnyOp[] | Readonly<Record<string | symbol, AnyOp>>;
export type MemberOf<T> = T extends readonly AnyOp[] ? T[number] : T[keyof T];
export type DepsOfAll<T> = Intersect<Deps<MemberOf<T>>>;
export type ValuesOf<T> = { -readonly [K in keyof T]: ValueOf<T[K]> };
export type ResultsOf<T> = { -readonly [K in keyof T]: Result<ValueOf<T[K]>, ErrorOf<T[K]>> };
export interface AllOptions {
  readonly concurrency?: number | 'unbounded';
}
export interface TimeoutOptions<X extends AnyOp> {
  readonly orElse: () => X;
}

export interface Resource<T> extends AsyncDisposable {
  readonly value: T;
}
export interface ResourceOptions {
  readonly releaseDeadline?: number;
}
