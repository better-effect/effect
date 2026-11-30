/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { BundleSizes, EntryMap, measureBundles, readEntries } from './bench/bundle.ts';
import type { RuntimeOptions, RuntimeSeries, measureRuntime } from './bench/runtime.ts';
import type { TestComparison, TestRun, runTests } from './bench/tests.ts';
import type { TypecheckSeries, measureTypecheck } from './bench/typecheck.ts';
import type { Worktree } from './bench/types.ts';
import type { Ports } from './ports.ts';

/** The measuring functions the harness calls; tests replace them. */
export interface HarnessMeasures {
  readonly runTests: typeof runTests;
  readonly readEntries: typeof readEntries;
  readonly measureBundles: typeof measureBundles;
  readonly measureTypecheck: typeof measureTypecheck;
  readonly measureRuntime: typeof measureRuntime;
}

/** Options of one before/after run. */
export interface HarnessOptions {
  /** Runs per measurement (tests, type-check). */
  readonly runs: number;
  /** `--gate`: a gate miss turns the exit code into 5. */
  readonly gate: boolean;
  readonly measures?: Partial<HarnessMeasures>;
  readonly runtime?: RuntimeOptions;
}

/** Machine and tool facts recorded with every result (migration-automatic section 7.3). */
export interface MachineInfo {
  readonly node: string;
  readonly v8: string;
  readonly platform: string;
  readonly arch: string;
  readonly cpuModel: string;
  readonly cpuCount: number;
  readonly totalMemoryBytes: number;
  readonly gitBefore: string;
  readonly gitAfter: string;
}

/** A gate of section 7.5 that after missed. */
export interface GateMiss {
  /** `bundle`, `typecheck`, `throughput`, `loop`, `heap` or `coldStart`. */
  readonly gate: string;
  /** Entry name for per-entry gates. */
  readonly entry?: string;
  readonly before: number;
  readonly after: number;
  readonly limit: number;
}

/** Everything measured on both sides plus the verdicts. */
export interface HarnessResult {
  readonly machine: MachineInfo;
  readonly tests: {
    readonly before: TestRun;
    readonly after: TestRun;
    readonly comparison: TestComparison;
  };
  readonly entries: EntryMap;
  readonly bundle: { readonly before: BundleSizes; readonly after: BundleSizes };
  readonly typecheck: { readonly before: TypecheckSeries; readonly after: TypecheckSeries };
  readonly runtime: {
    readonly before: readonly RuntimeSeries[];
    readonly after: readonly RuntimeSeries[];
  };
  /** Gate misses, recorded whether or not `--gate` is on. */
  readonly gateMisses: readonly GateMiss[];
  /** 0, 4 (tests differ; wins over 5) or 5 (a gate missed and `gate` is on). */
  readonly exitCode: 0 | 4 | 5;
}

/** Measures `before` and `after` one side at a time (tests, bundle, type-check, runtime), compares and applies the gates; a failing measurement rejects with its `BenchError`. */
export function runHarness(
  _before: Worktree,
  _after: Worktree,
  _options: HarnessOptions,
  _ports: Ports,
): Promise<HarnessResult> {
  return notImplemented();
}

function notImplemented(): never {
  throw new Error('not implemented');
}
