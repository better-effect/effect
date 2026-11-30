/*
# Feature: memoized spelling (packages/cache, src/memo.ts, src/index.ts)

The package uses US English for public names (PC-057, V-23). The type describing what `memo(...)` returns is `Memoized`; the old British spelling is gone with no alias (PC-106).
This feature is type-only: there is no runtime behaviour to exercise.

@PC-057 @V-23
Scenario: Memoized is exported and describes the return of memo
  Given the package entry point of `@better-effect/cache`
  When `Memoized<Args, A, E, R>` is imported as a type
  Then it is the function type `(...args: Args) => Op<A, E, R>`
  And the value returned by `memo(factory, options)` is assignable to it

@PC-106
Scenario: the British spelling is not exported
  Given the package entry point of `@better-effect/cache`
  When the type `Memoised` is imported
  Then compilation fails because the name is not exported

@PC-057
Scenario: exceptional: nothing at runtime
  Given the rename touches only a type
  Then no runtime scenario exists; the check is a typecheck of the typetest file

Unit tests are generated from this BDD description.
*/
import type { Op } from '@better-effect/core';
import { memo } from '../src/index.ts';
import type { Memoized } from '../src/index.ts';
// @ts-expect-error [PC-106] the British spelling is not exported
import type { Memoised } from '../src/index.ts';

// [PC-057] Memoized is the function type of Op-returning calls
export type Exact =
  Memoized<[id: number], string, never, never> extends (id: number) => Op<string, never, never>
    ? true
    : false;

// [V-23] the value returned by memo is assignable to Memoized
export const assignable = (
  factory: (id: number) => Op<string, never, never>,
): Memoized<[id: number], string, never, never> => memo(factory, { key: (id) => id });

export type Gone = Memoised<[], string, never, never>;
