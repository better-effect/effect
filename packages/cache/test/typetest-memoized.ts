import type { Op } from '@better-effect/core';
import { memo } from '../src/index.ts';
import type { Memoized } from '../src/index.ts';
// @ts-expect-error -- [PC-106] the British spelling is not exported
import type { Memoised } from '../src/index.ts';

export type Exact =
  Memoized<[id: number], string, never, never> extends (id: number) => Op<string, never, never>
    ? true
    : false;

export const assignable = (
  factory: (id: number) => Op<string, never, never>,
): Memoized<[id: number], string, never, never> => memo(factory, { key: (id) => id });

export type Gone = Memoised<[], string, never, never>;
