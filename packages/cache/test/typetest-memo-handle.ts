import type { Op, Result } from '@better-effect/core';
import { memo } from '../src/index.ts';
import type { Memoized } from '../src/index.ts';
import type { Equal } from './support/expect-type.ts';

declare const byString: (id: string) => Op<number, 'gone', never>;
declare const noArguments: () => Op<number, never, never>;

const keyed = memo(byString);
const single = memo(noArguments);

export const invalidateKeyed: Equal<Parameters<typeof keyed.invalidate>, [key: string]> = true;
export const invalidateSingle: Equal<
  Parameters<typeof single.invalidate>,
  [key?: undefined]
> = true;
export const peeked: Equal<
  ReturnType<typeof keyed.peek>,
  Result<number, 'gone'> | undefined
> = true;
export const size: Equal<(typeof keyed)['size'], number> = true;
export const refreshed: Equal<ReturnType<typeof keyed.refresh>, Op<number, 'gone', never>> = true;
export const refreshArguments: Equal<Parameters<typeof keyed.refresh>, [id: string]> = true;

export const judged = (): void => {
  keyed.invalidateIf((key, result) => {
    const typedKey: Equal<typeof key, string> = true;
    const typedResult: Equal<typeof result, Result<number, 'gone'>> = true;
    return typedKey && typedResult;
  });
};

export const written = (handle: Memoized<[id: string], number, 'gone', never>): void => {
  handle.set('a', 1);
  // @ts-expect-error -- [memo-handle-types:1] the key of set is the key type of the memo
  handle.set(1, 1);
  // @ts-expect-error -- [memo-handle-types:2] the value of set is the success type
  handle.set('a', 'one');
  // @ts-expect-error -- [memo-handle-types:3] size is read only
  handle.size = 1;
};

// @ts-expect-error -- [PC-106] a memo handle has no clear
export const cleared = (): unknown => keyed.clear;
// @ts-expect-error -- [DL-112] a memo handle lists no keys
export const listed = (): unknown => keyed.keys;
