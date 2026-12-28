import type { Op, Result } from '@better-effect/core';
import { memo } from '../src/index.ts';
import type { DefaultKey, KeyArg, MemoKey, MemoOptions, Memoized } from '../src/index.ts';
import type { Equal } from './support/expect-type.ts';

declare const byNumber: (id: number) => Op<number, never, never>;
declare const byString: (id: string) => Op<number, never, never>;
declare const byObject: (input: { readonly id: string }) => Op<number, never, never>;
declare const byTwo: (prefix: string, suffix: string) => Op<number, never, never>;
declare const noArguments: () => Op<number, never, never>;

export const memoKey: Equal<MemoKey, string | number | bigint | boolean | null | undefined> = true;
export const noArgumentKey: Equal<DefaultKey<[]>, undefined> = true;
export const argumentKey: Equal<DefaultKey<[id: string]>, string> = true;
export const requiredKeyArg: Equal<KeyArg<string>, [key: string]> = true;
export const optionalKeyArg: Equal<KeyArg<string | undefined>, [key?: string | undefined]> = true;
// @ts-expect-error -- [memo-keys-types:1] a symbol is not a memo key
export const symbolKey: MemoKey = Symbol('k');

// @ts-expect-error -- [memo-keys-types:2] an object argument needs `key`
export const objectArgument = (): unknown => memo(byObject);
// @ts-expect-error -- [memo-keys-types:2] two arguments need `key`
export const twoArguments = (): unknown => memo(byTwo);
// @ts-expect-error -- [memo-keys-types:2] a `key` cannot return an object
export const objectResult = (): unknown => memo(byString, { key: (id) => ({ id }) });
// @ts-expect-error -- [memo-keys-types:2] a `key` cannot return a symbol
export const symbolResult = (): unknown => memo(byString, { key: (id) => Symbol(id) });

export const byArgument = (): Memoized<[id: number], number, never, never> => memo(byNumber);

const timed: MemoOptions<[], number, never> = { ttl: 60_000 };
export const withTimed = (): Memoized<[], number, never, never> => memo(noArguments, timed);

const computed: MemoOptions<[], number, never> = {
  ttl: (result: Result<number, never>, key: MemoKey) =>
    result.kind === 'ok' && key === undefined ? 1 : 0,
  capacity: 2,
};
export const withComputed = (): Memoized<[], number, never, never> => memo(noArguments, computed);

const keyed: MemoOptions<[id: string], number, never> = { key: (id) => id };
export const withKeyed = (): Memoized<[id: string], number, never, never, MemoKey> =>
  memo(byString, keyed);

// @ts-expect-error -- [memo-keys-types:4] zero-argument options have no key function
export const withKeyFunction: MemoOptions<[], number, never> = { key: () => 'x' };

// @ts-expect-error -- [memo-keys-types:4] options for a factory with arguments require `key`
export const keyless: MemoOptions<[id: string], number, never> = { ttl: 5 };

// @ts-expect-error -- [memo-keys-types:5] annotated zero-argument options cannot hold a key
export const annotated: MemoOptions<[], number, never> = { key: () => 'fixed' };

export const inline = (): Memoized<[], number, never, never, string> =>
  memo(noArguments, { key: () => 'fixed' });

const inferred = { key: (): string => 'fixed', ttl: 60_000 };
export const withInferred = (): Memoized<[], number, never, never, string> =>
  memo(noArguments, inferred);
