import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { measureBundles, readEntries } from './bench/bundle.ts';
import type { BundleSizes, EntryMap } from './bench/bundle.ts';
import type { measureRuntime } from './bench/runtime.ts';
import type { RuntimeOptions, RuntimeSeries } from './bench/runtime.ts';
import type { runTests } from './bench/tests.ts';
import type { TestComparison, TestRun } from './bench/tests.ts';
import type { measureTypecheck } from './bench/typecheck.ts';
import type { TypecheckSeries } from './bench/typecheck.ts';
import type { Worktree } from './bench/types.ts';
import type { Ports } from './ports.ts';

export const GATE_LIMITS: {
  readonly bundle: 1;
  readonly throughput: 0.9;
  readonly loop: 1.1;
  readonly heap: 1.1;
  readonly typecheck: 1.3;
  readonly coldStart: 1.1;
} = Object.freeze({
  bundle: 1,
  throughput: 0.9,
  loop: 1.1,
  heap: 1.1,
  typecheck: 1.3,
  coldStart: 1.1,
});

export const DEFAULT_HARNESS_RUNS = 3;

export interface HarnessMeasures {
  readonly runTests: typeof runTests;
  readonly readEntries: typeof readEntries;
  readonly measureBundles: typeof measureBundles;
  readonly measureTypecheck: typeof measureTypecheck;
  readonly measureRuntime: typeof measureRuntime;
}

export interface HarnessOptions {
  readonly runs: number;
  readonly measures?: Partial<HarnessMeasures>;
  readonly runtime?: RuntimeOptions;
}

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

export interface GateMiss {
  readonly gate: string;
  readonly entry?: string;
  readonly measure?: 'min' | 'minGzip';
  readonly before: number;
  readonly after: number;
  readonly limit: number;
}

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
  readonly gateMisses: readonly GateMiss[];
  readonly exitCode: 0 | 4;
}

export const runHarness: (
  before: Worktree,
  after: Worktree,
  options: HarnessOptions,
  ports: Ports,
) => Op<HarnessResult> = notImplemented;
