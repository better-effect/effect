import { notImplemented } from '@better-effect/kernel';
import type { BenchError } from './errors.ts';
import type { Measure, MeasureOptions, PairName, PairResult } from './model.ts';
import type { SyncResult } from '@better-effect/kernel';

export const measurePair: (
  pair: PairName,
  measure: Measure,
  limit: number,
  maxReruns: number,
) => Promise<SyncResult<PairResult, BenchError>> = notImplemented;

export const measureCore: (options: MeasureOptions) => Measure = notImplemented;
