/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from '../ports.ts';
import type { Series } from './stats.ts';
import type { Worktree } from './types.ts';

/** A built entry of a worktree: its name and the module file (absolute, or relative to the worktree) that exports `handler(event, context)`. */
export interface RuntimeEntry {
  readonly name: string;
  readonly file: string;
}

/** An input event found in the project's tests (for example a Lambda ALB event). */
export interface RuntimeFixture {
  readonly name: string;
  readonly event: unknown;
}

/** Sizes of the runtime measurements (migration-automatic section 7.1). */
export interface RuntimeOptions {
  /** Rounds per measurement (HM-03, HM-04). */
  readonly rounds: number;
  /** Measured invocations per I/O round (HM-03). */
  readonly invocations: number;
  readonly warmup: number;
  readonly concurrency: number;
  /** Sequential invocations per tight-loop round (HM-04). */
  readonly loopIterations: number;
  /** Fresh-process runs for the cold start (HM-07); 0 skips it. */
  readonly coldStartRuns: number;
  /** Measure memory under `--expose-gc` (HM-05). */
  readonly memory: boolean;
  /** Latency of the fake upstreams. */
  readonly latencyMs: number;
}

/** The harness defaults: 5 rounds, 1,000 invocations after 100 warm-up at concurrency 32, 10,000 loop iterations, 30 cold starts, 5 ms. */
export const RUNTIME_DEFAULTS: RuntimeOptions = {
  rounds: 5,
  invocations: 1000,
  warmup: 100,
  concurrency: 32,
  loopIterations: 10_000,
  coldStartRuns: 30,
  memory: true,
  latencyMs: 5,
};

/** What was measured for one entry. */
export interface RuntimeSeries {
  readonly entry: string;
  /** True when no fixture was found and per-test durations stand in as the workload. */
  readonly proxy: boolean;
  /** Set when the entry threw; the other fields are then absent. */
  readonly failure?: string;
  readonly io?: { readonly throughput: Series; readonly p50: Series; readonly p99: Series };
  readonly loop?: Series;
  readonly coldStart?: Series;
  readonly memory?: { readonly heapAfterGc: Series; readonly peakRss: number };
}

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Measures one entry: I/O throughput and latency, tight loop, memory and cold start; with no fixtures the test suite is the (proxy) workload; an entry that throws gives a `failure` instead of rejecting. */
export function measureRuntime(
  _side: Worktree,
  _entry: RuntimeEntry,
  _fixtures: readonly RuntimeFixture[],
  _ports: Ports,
  _options?: RuntimeOptions,
): Promise<RuntimeSeries> {
  return notImplemented();
}

/** Starts a fresh process per run that imports the entry and calls it once with `event`; the child prints `{"coldStartMs": <number>}`; a failing child rejects with its stderr. */
export function coldStart(
  _entry: RuntimeEntry,
  _event: unknown,
  _runs: number,
  _ports: Ports,
): Promise<Series> {
  return notImplemented();
}
