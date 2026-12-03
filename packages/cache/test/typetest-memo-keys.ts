/*
@cache @D-H7-12 @EA-11 @Q85
Feature: memo key types (packages/cache, compile time)
  The key types of `memo` are checked by the compiler only, so every scenario says that code compiles or fails to
  compile. There is no run-time step.

  @D-H7-12
  Scenario: [memo-keys-types:1] the key family (valid and invalid)
    Given the types `MemoKey`, `DefaultKey` and `KeyArg` from the package entry
    Then it compiles that `MemoKey` is exactly string, number, bigint, boolean, null or undefined
    And it compiles that `DefaultKey<[]>` is undefined and `DefaultKey<[id: string]>` is string
    And it compiles that `KeyArg<string>` is `[key: string]` and `KeyArg<string | undefined>` is `[key?: string | undefined]`
    And assigning a symbol to a `MemoKey` fails to compile

  @EA-11
  Scenario: [memo-keys-types:2] keys that are not primitive memo keys are rejected (invalid)
    Then a factory with one object argument and no `key` fails to compile
    And a factory with two arguments and no `key` fails to compile
    And a `key` that returns an object fails to compile
    And a `key` that returns a symbol fails to compile

  @PC-106
  Scenario: [memo-keys-types:3] one primitive argument needs no key (valid)
    Given `memo((id: number) => op)`
    Then it compiles, and the result is assignable to `Memoized<[id: number], A, E, R>`

  @Q85
  Scenario: [memo-keys-types:4] options typed on their own follow the arguments of the factory (valid and invalid)
    Then `MemoOptions<[], A, E>` holding only a numeric `ttl` compiles and is accepted by `memo(() => op, options)`
    And `MemoOptions<[], A, E>` holding a `ttl` function of the result and a `MemoKey`, and a `capacity`, compiles and is accepted
    And `MemoOptions<[id: string], A, E>` holding a `key` compiles and is accepted by `memo((id: string) => op, options)`
    And `MemoOptions<[], A, E>` holding a `key` function fails to compile
    And `MemoOptions<[id: string], A, E>` without `key` fails to compile

  @Q102 @DL-180
  Scenario: [memo-keys-types:5] zero-argument options with a key are written inline or inferred (invalid and valid)
    Given the options `{ key: () => 'fixed' }` for a factory with no arguments
    Then annotating them as `MemoOptions<[], A, E>` fails to compile
    And the same options written inline in the `memo` call compile
    And options with a `key` and a `ttl`, held in a variable without annotation, compile in the `memo` call

Unit tests are generated from this BDD description.
*/
import type { Op, Result } from '@better-effect/core';
import { memo } from '../src/index.ts';
import type { DefaultKey, KeyArg, MemoKey, MemoOptions, Memoized } from '../src/index.ts';
import type { Equal } from './support/expect-type.ts';

declare const byNumber: (id: number) => Op<number, never, never>;
declare const byString: (id: string) => Op<number, never, never>;
declare const byObject: (input: { readonly id: string }) => Op<number, never, never>;
declare const byTwo: (prefix: string, suffix: string) => Op<number, never, never>;
declare const noArguments: () => Op<number, never, never>;

// [memo-keys-types:1] the key family
export const memoKey: Equal<MemoKey, string | number | bigint | boolean | null | undefined> = true;
export const noArgumentKey: Equal<DefaultKey<[]>, undefined> = true;
export const argumentKey: Equal<DefaultKey<[id: string]>, string> = true;
export const requiredKeyArg: Equal<KeyArg<string>, [key: string]> = true;
export const optionalKeyArg: Equal<KeyArg<string | undefined>, [key?: string | undefined]> = true;
// @ts-expect-error [memo-keys-types:1] a symbol is not a memo key
export const symbolKey: MemoKey = Symbol('k');

// [memo-keys-types:2] keys that are not primitive memo keys
// @ts-expect-error [memo-keys-types:2] an object argument needs `key`
export const objectArgument = () => memo(byObject);
// @ts-expect-error [memo-keys-types:2] two arguments need `key`
export const twoArguments = () => memo(byTwo);
// @ts-expect-error [memo-keys-types:2] a `key` cannot return an object
export const objectResult = () => memo(byString, { key: (id) => ({ id }) });
// @ts-expect-error [memo-keys-types:2] a `key` cannot return a symbol
export const symbolResult = () => memo(byString, { key: (id) => Symbol(id) });

// [memo-keys-types:3] one primitive argument needs no key
export const byArgument = (): Memoized<[id: number], number, never, never> => memo(byNumber);

// [memo-keys-types:4] options typed on their own
const timed: MemoOptions<[], number, never> = { ttl: 60_000 };
export const withTimed = () => memo(noArguments, timed);

const computed: MemoOptions<[], number, never> = {
  ttl: (result: Result<number, never>, key: MemoKey) =>
    result.kind === 'ok' && key === undefined ? 1 : 0,
  capacity: 2,
};
export const withComputed = () => memo(noArguments, computed);

const keyed: MemoOptions<[id: string], number, never> = { key: (id) => id };
export const withKeyed = () => memo(byString, keyed);

// @ts-expect-error [memo-keys-types:4] zero-argument options have no key function
export const withKeyFunction: MemoOptions<[], number, never> = { key: () => 'x' };

// @ts-expect-error [memo-keys-types:4] options for a factory with arguments require `key`
export const keyless: MemoOptions<[id: string], number, never> = { ttl: 5 };

// [memo-keys-types:5] the annotated zero-argument form with a key is the allowed break (Q102)
// @ts-expect-error [memo-keys-types:5] annotated zero-argument options cannot hold a key
export const annotated: MemoOptions<[], number, never> = { key: () => 'fixed' };

export const inline = () => memo(noArguments, { key: () => 'fixed' });

const inferred = { key: (): string => 'fixed', ttl: 60_000 };
export const withInferred = () => memo(noArguments, inferred);
