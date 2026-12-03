// Regression benchmark for core ops against the same work as hand-written async (QG-09, QS-37).

/** A measured pair: a small file read, or many tiny calls in a tight loop. */
export type PairName = 'io' | 'loop';

export type Verdict = 'pass' | 'over' | 'noisy';

/** One side of a measurement: median milliseconds per sample, and standard deviation over mean. */
export interface Sample {
  readonly median: number;
  readonly spread: number;
}

export interface PairSamples {
  readonly ours: Sample;
  readonly baseline: Sample;
}

export interface PairResult {
  readonly pair: PairName;
  readonly ours: Sample;
  readonly baseline: Sample;
  readonly ratio: number;
  readonly limit: number;
  readonly verdict: Verdict;
  /** How often the pair was measured; the kept result is the last one. */
  readonly runs: number;
}

export type Measure = (pair: PairName) => Promise<PairSamples>;

/** The part of a tinybench task result that is read. */
export interface TaskOutcome {
  readonly state: string;
  readonly latency?: { readonly p50: number; readonly mean: number; readonly sd: number };
  readonly error?: unknown;
}

export type CoreOp = object;

/** The part of the built core package that is measured. */
export interface CoreRuntime {
  op(name: string): (body: (ctx: { readonly signal: AbortSignal }) => Promise<number>) => CoreOp;
  run(target: CoreOp): Promise<{ readonly kind: string; readonly value?: unknown }>;
}

export interface MeasureOptions {
  readonly core: CoreRuntime;
  readonly loopOps?: number;
  readonly loopSamples?: number;
  readonly ioReads?: number;
  readonly ioSamples?: number;
  /** Folder that holds the temporary file of the io pair. */
  readonly tmpRoot?: string;
}

/** The file calls that publish the report; `node:fs/promises` satisfies it. */
export interface ReportFiles {
  mkdtemp(prefix: string): Promise<string>;
  writeFile(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  rm(
    path: string,
    options: { readonly recursive: boolean; readonly force: boolean },
  ): Promise<void>;
}

export interface MainOptions {
  readonly measure?: Measure;
  readonly coreFile?: string;
  readonly cwd?: string;
  readonly files?: ReportFiles;
}

export const judge: (
  pair: PairName,
  ours: Sample,
  baseline: Sample,
  limit: number,
) => PairResult = () => {
  throw new Error('not implemented');
};

export const sampleOf: (name: string, outcome: TaskOutcome) => Sample = () => {
  throw new Error('not implemented');
};

export const okValue: (
  pair: PairName,
  result: { readonly kind: string; readonly value?: unknown },
  expected: number,
) => number = () => {
  throw new Error('not implemented');
};

export const expectValue: (pair: PairName, value: number, expected: number) => number = () => {
  throw new Error('not implemented');
};

export const measurePair: (
  pair: PairName,
  measure: Measure,
  limit: number,
  maxReruns: number,
) => Promise<PairResult> = () => {
  throw new Error('not implemented');
};

export const measureCore: (options: MeasureOptions) => Measure = () => {
  throw new Error('not implemented');
};

export const formatReport: (results: readonly PairResult[]) => string = () => {
  throw new Error('not implemented');
};

export const exitCode: (results: readonly PairResult[]) => number = () => {
  throw new Error('not implemented');
};

export const main: (args: readonly string[], options?: MainOptions) => Promise<number> = () => {
  throw new Error('not implemented');
};
