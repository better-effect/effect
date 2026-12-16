import { notImplemented } from '@better-effect/kernel';
import type { BenchError } from './errors.ts';
import type { Measure, PairName } from './model.ts';
import type { SyncResult } from '@better-effect/kernel';

export const readFunction: (
  owner: string,
  value: unknown,
  name: string,
) => SyncResult<(...args: readonly unknown[]) => unknown, BenchError> = notImplemented;

export const readCount: (
  owner: string,
  value: unknown,
  name: string,
) => SyncResult<number, BenchError> = notImplemented;

export const readText: (
  owner: string,
  value: unknown,
  name: string,
) => SyncResult<string, BenchError> = notImplemented;

export const failedMeasure: (pair: PairName, error: BenchError) => Measure = notImplemented;
