// Minimal typings of @better-effect/schedule's `retry` for typed rule fixtures. Option names, parameter positions
// and the `RetrySafe` branches mirror packages/schedule/src/retry.ts.
declare module '@better-effect/schedule' {
  import type { Deps, ErrorOf, Idempotent, Op, NameOf, ValueOf } from '@better-effect/core';

  export type RetryInfo<A, E> =
    | { readonly attempt: number; readonly error: E }
    | { readonly attempt: number; readonly value: A };

  export type Policy<A, E> = (info: RetryInfo<A, E>) => number | undefined;

  export type RetryOnError<E> =
    | NameOf<E>
    | readonly NameOf<E>[]
    | ((error: E) => boolean | Promise<boolean>);

  interface RetryBase<A, E> {
    readonly retryOnError?: RetryOnError<E>;
    readonly retryIf?: (value: A) => boolean | Promise<boolean>;
    readonly onAttempt?: (info: RetryInfo<A, E>) => void;
  }

  export type RetryOptions<A, E> = RetryBase<A, E> &
    (
      | { readonly times: number; readonly delay?: number; readonly policy?: Policy<A, E> }
      | { readonly times?: number; readonly delay?: number; readonly policy: Policy<A, E> }
    );

  export type RetrySafe<O> = 0 extends 1 & ErrorOf<O>
    ? []
    : [Extract<ErrorOf<O>, { readonly name: 'TimeoutLimitError' }>] extends [never]
      ? []
      : O extends Idempotent
        ? []
        : [markTheOpIdempotent: never];

  export function retry<O extends Op<unknown, unknown>>(
    target: O,
    options: RetryOptions<ValueOf<O>, ErrorOf<O>>,
    ..._idempotency: RetrySafe<O>
  ): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
}

// The umbrella subpath hands out schedule's `retry` under its own specifier.
declare module '@better-effect/kit/schedule' {
  export { retry } from '@better-effect/schedule';
}

// Fixture only: the real @better-effect/wire exports no `retry`. This re-export gives an import from another
// @better-effect package the same signature, so only the package check of a rule can tell the two apart.
declare module '@better-effect/wire' {
  export { retry } from '@better-effect/schedule';
}

// What core-shim.d.ts lacks for the types above; ambient module blocks merge.
declare module '@better-effect/core' {
  export type NameOf<E> = E extends { readonly name: infer T extends string } ? T : never;
  export interface Idempotent {
    readonly idempotent: true;
  }
  export interface TimeoutLimitError extends Error {
    readonly name: 'TimeoutLimitError';
  }
}
