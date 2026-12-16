import { notImplemented } from '@better-effect/kernel';
import type { BenchError } from './errors.ts';
import type { PairName, PairResult, Sample, TaskOutcome } from './model.ts';
import type { SyncResult } from '@better-effect/kernel';

export const judge: (
  pair: PairName,
  ours: Sample,
  baseline: Sample,
  limit: number,
) => SyncResult<PairResult, BenchError> = notImplemented;

export const sampleOf: (side: string, outcome: TaskOutcome) => SyncResult<Sample, BenchError> =
  notImplemented;

export const checkOk: (
  pair: PairName,
  result: { readonly kind: string; readonly value?: unknown },
  expected: number,
) => BenchError | undefined = notImplemented;

export const checkValue: (
  pair: PairName,
  value: number,
  expected: number,
) => BenchError | undefined = notImplemented;
