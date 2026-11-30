// wire: lazy composition root. Stub: final signatures only (T-707 / T-710 RED-SPEC).
import type { AnyOp, Deps, Op, ReturnedError, ReturnedValue } from '@better-effect/core';

/** Context handed to every factory: the build signal. */
export interface FactoryContext {
  readonly signal: AbortSignal;
}

/** What a factory may return: a value, a promise of it, or an op that yields it. */
export type FactoryResult<V, E> = V | PromiseLike<V> | Op<V, E, never>;

/** Explicit factory map for a known deps type: one factory per key. */
export type Factories<D> = {
  readonly [K in keyof D]: (deps: D, context: FactoryContext) => FactoryResult<D[K], unknown>;
};

/** Any factory a map may hold; its first parameter says which keys it reads. */
export type AnyFactory = (deps: never, context: FactoryContext) => unknown;

/** The plain deps object that a factory map builds. */
export type WiredDeps<F> = {
  readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R ? ReturnedValue<R> : never;
};

/** The union of the typed failures of every factory in the map. */
export type WireErrors<F> = {
  [K in keyof F]: F[K] extends (...args: never[]) => infer R ? ReturnedError<R> : never;
}[keyof F];

/** Compile-time check: a factory op may only need keys that the map provides. */
export type CheckedFactories<F> = {
  readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R
    ? [R] extends [AnyOp]
      ? [WiredDeps<F>] extends [Deps<R>]
        ? unknown
        : `wire: a factory op needs deps the map does not provide: ${K & string}`
      : unknown
    : unknown;
};

export interface WireOptions {
  readonly signal?: AbortSignal;
}

export interface Wired<D, E = never> extends AsyncDisposable {
  readonly deps: Op<D, E>;
}

/* eslint-disable @typescript-eslint/no-unused-vars -- stub: the signature is final, the body is GREEN's */
export function wire<F extends Record<string, AnyFactory>>(
  _factories: F & CheckedFactories<F>,
  _options?: WireOptions,
): Wired<WiredDeps<F>, WireErrors<F>> {
  throw new Error('not implemented');
}
