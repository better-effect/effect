import type { Op, Result } from '@better-effect/core';
import { batch, memo } from '../src/index.ts';
import type { BatchLoader, BatchLoaderContext, BatchLoaderResult } from '../src/index.ts';
import type { Equal } from './support/expect-type.ts';

declare const rows: (keys: readonly number[]) => Promise<readonly Result<string, RangeError>[]>;
declare const wrapped: (
  keys: readonly number[],
  context: BatchLoaderContext,
) => Promise<Result<readonly Result<string, RangeError>[], RangeError>>;
declare const bare: (keys: readonly number[]) => Promise<readonly string[]>;

const byRow = batch(rows);
const byWhole = batch(wrapped);

export const rowTypes: Equal<typeof byRow, (key: number) => Op<string, RangeError>> = true;
export const wholeTypes: Equal<typeof byWhole, (key: number) => Op<string, RangeError>> = true;
export const loader: BatchLoader<number, string, RangeError> = wrapped;
export const wrappedResult = (
  result: Result<readonly Result<string, RangeError>[], RangeError>,
): BatchLoaderResult<string, RangeError> => result;
export const cached: (key: number) => Op<string, RangeError> = memo(byRow);
export const cachedWhole: (key: number) => Op<string, RangeError> = memo(byWhole);

// @ts-expect-error -- [batch-types:1] a loader returns results, not bare values
export const bareValues = (): unknown => batch(bare);
