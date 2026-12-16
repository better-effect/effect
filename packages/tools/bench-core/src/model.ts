import type { op, run } from '@better-effect/core';
import type { SyncResult } from '@better-effect/kernel';
import type { BenchError } from './errors.ts';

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
  op: typeof op;
  run: typeof run;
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
