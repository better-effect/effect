import type { op, run } from '@better-effect/core';
import type { SyncResult } from '@better-effect/kernel';
import type { BenchError } from './errors.ts';

export const IO_LIMIT = 1.1;
export const LOOP_LIMIT = 2;
export const SPREAD_LIMIT = 0.05;
export const MAX_RERUNS = 2;
export const LOOP_OPS = 1_000_000;
export const LOOP_SAMPLES = 5;
export const IO_READS = 200;
export const IO_SAMPLES = 20;
export const IO_FILE_BYTES = 4096;
export const TINY_VALUE = 1;
export const PAIRS = Object.freeze(['io', 'loop'] as const);
export const EXIT_PASS = 0;
export const EXIT_OVER = 1;
export const EXIT_USAGE = 2;
export const EXIT_NOISY = 3;

export type PairName = 'io' | 'loop';

export type Verdict = 'pass' | 'over' | 'noisy';

export interface Sample {
  readonly median: number;
  readonly spread: number;
}

export interface PairSamples {
  readonly ours: Sample;
  readonly baseline: Sample;
}

export interface PairResult extends PairSamples {
  readonly pair: PairName;
  readonly ratio: number;
  readonly limit: number;
  readonly verdict: Verdict;
  readonly runs: number;
}

export type Measure = (pair: PairName) => Promise<SyncResult<PairSamples, BenchError>>;

export interface TaskOutcome {
  readonly state: string;
  readonly latency?: {
    readonly p50: number;
    readonly mean: number;
    readonly sd: number;
  };
  readonly error?: unknown;
}

export interface CoreRuntime {
  readonly op: typeof op;
  readonly run: typeof run;
}

export type CoreOp = Parameters<CoreRuntime['run']>[0];

export interface MeasureOptions {
  readonly core: CoreRuntime;
  readonly loopOps?: number;
  readonly loopSamples?: number;
  readonly ioReads?: number;
  readonly ioSamples?: number;
  readonly tmpRoot?: string;
}

export interface ReportFiles {
  mkdtemp: (prefix: string) => Promise<string>;
  writeFile: (path: string, data: string) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  rm: (
    path: string,
    options: { readonly recursive: boolean; readonly force: boolean },
  ) => Promise<void>;
}

export interface MainOptions {
  readonly measure: Measure;
  readonly files?: ReportFiles;
}
