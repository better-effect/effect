import { arch, cpus, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { measureBundles, readEntries } from './bench/bundle.ts';
import type { BundleSizes, EntryMap } from './bench/bundle.ts';
import { RUNTIME_DEFAULTS, measureRuntime } from './bench/runtime.ts';
import type { RuntimeOptions, RuntimeSeries } from './bench/runtime.ts';
import { compareTests, runTests } from './bench/tests.ts';
import type { TestComparison, TestRun } from './bench/tests.ts';
import { measureTypecheck } from './bench/typecheck.ts';
import type { TypecheckSeries } from './bench/typecheck.ts';
import type { Worktree } from './bench/types.ts';
import type { Ports } from './ports.ts';

/** Limits of the gates of migration-automatic section 7.5 (after against before). */
export const GATE_LIMITS: {
  /** Bundle size: after must not be larger. */
  readonly bundle: 1;
  /** I/O throughput: after at least 0.90 times before. */
  readonly throughput: 0.9;
  /** Tight loop time per invocation: at most 1.10 times before. */
  readonly loop: 1.1;
  /** Steady-state heap: at most 1.10 times before. */
  readonly heap: 1.1;
  /** Type-check `Check time`: at most 1.30 times before. */
  readonly typecheck: 1.3;
  /** Cold start median: at most 1.10 times before. */
  readonly coldStart: 1.1;
} = Object.freeze({
  bundle: 1,
  throughput: 0.9,
  loop: 1.1,
  heap: 1.1,
  typecheck: 1.3,
  coldStart: 1.1,
});

/** Runs per measurement when the caller gives none. */
export const DEFAULT_HARNESS_RUNS = 3;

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

const BUNDLE_MEASURES = Object.freeze(['min', 'minGzip'] as const);

/** A gate of section 7.5 that after missed. */
export interface GateMiss {
  /** `bundle`, `typecheck`, `throughput`, `loop`, `heap` or `coldStart`. */
  readonly gate: string;
  /** Entry name for per-entry gates. */
  readonly entry?: string;
  /** Bundle gate only: the size measure that grew. */
  readonly measure?: 'min' | 'minGzip';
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

/** Everything one side measures. */
interface SideMeasure {
  readonly tests: TestRun;
  readonly bundle: BundleSizes;
  readonly typecheck: TypecheckSeries;
  readonly runtime: readonly RuntimeSeries[];
}

/** Built module of an entry: `dist/<name>` with the first extension that exists. */
async function builtFile(side: Worktree, name: string, ports: Ports): Promise<string> {
  for (const extension of ['.mjs', '.js', '.cjs']) {
    const file = join(side.path, 'dist', `${name}${extension}`);
    if (await ports.fs.exists(file)) return file;
  }
  return join(side.path, 'dist', `${name}.js`);
}

async function measureSide(
  side: Worktree,
  entries: EntryMap,
  options: HarnessOptions,
  measures: HarnessMeasures,
  ports: Ports,
): Promise<SideMeasure> {
  // The bundle first: tests may read the built output (e.g. dist/lambda.mjs), which a fresh worktree lacks.
  const bundle = await measures.measureBundles(side, entries, ports);
  const tests = await measures.runTests(side, options.runs, ports);
  const typecheck = await measures.measureTypecheck(side, options.runs, ports);
  const runtime: RuntimeSeries[] = [];
  for (const name of Object.keys(entries)) {
    const file = await builtFile(side, name, ports);
    runtime.push(
      await measures.measureRuntime(
        side,
        { name, file },
        [],
        ports,
        options.runtime ?? RUNTIME_DEFAULTS,
      ),
    );
  }
  return { tests, bundle, typecheck, runtime };
}

function seriesOf(runtime: readonly RuntimeSeries[], entry: string): RuntimeSeries | undefined {
  return runtime.find((item) => item.entry === entry);
}

/** A miss of a gate where after must be at most `factor` times before. */
function atMost(
  gate: string,
  was: number,
  now: number,
  factor: number,
  entry?: string,
): GateMiss | undefined {
  const limit = was * factor;
  if (now <= limit) return undefined;
  return { gate, ...(entry === undefined ? {} : { entry }), before: was, after: now, limit };
}

/** A miss of a gate where after must be at least `factor` times before. */
function atLeast(
  gate: string,
  was: number,
  now: number,
  factor: number,
  entry: string,
): GateMiss | undefined {
  const limit = was * factor;
  return now < limit ? { gate, entry, before: was, after: now, limit } : undefined;
}

/** One per-entry runtime gate: the median it reads from a series and the limit it applies. */
interface RuntimeGate {
  readonly gate: string;
  readonly pick: (series: RuntimeSeries) => number | undefined;
  readonly factor: number;
  readonly direction: 'atMost' | 'atLeast';
}

const RUNTIME_GATES: readonly RuntimeGate[] = Object.freeze([
  Object.freeze<RuntimeGate>({
    gate: 'throughput',
    pick: (series) => series.io?.throughput.median,
    factor: GATE_LIMITS.throughput,
    direction: 'atLeast',
  }),
  Object.freeze<RuntimeGate>({
    gate: 'loop',
    pick: (series) => series.loop?.median,
    factor: GATE_LIMITS.loop,
    direction: 'atMost',
  }),
  Object.freeze<RuntimeGate>({
    gate: 'heap',
    pick: (series) => series.memory?.heapAfterGc.median,
    factor: GATE_LIMITS.heap,
    direction: 'atMost',
  }),
  Object.freeze<RuntimeGate>({
    gate: 'coldStart',
    pick: (series) => series.coldStart?.median,
    factor: GATE_LIMITS.coldStart,
    direction: 'atMost',
  }),
]);

/** Bundle gate: every measure of every entry that exists on both sides. */
function bundleMisses(before: BundleSizes, after: BundleSizes): readonly GateMiss[] {
  const misses: GateMiss[] = [];
  for (const [entry, was] of Object.entries(before)) {
    const now = after[entry];
    if (now === undefined) continue;
    for (const measure of BUNDLE_MEASURES) {
      const limit = was[measure] * GATE_LIMITS.bundle;
      if (now[measure] > limit) {
        misses.push({
          gate: 'bundle',
          entry,
          measure,
          before: was[measure],
          after: now[measure],
          limit,
        });
      }
    }
  }
  return misses;
}

/** Runtime gates of one entry; a gate is judged only when both sides measured it. */
function runtimeMisses(was: RuntimeSeries, now: RuntimeSeries): readonly GateMiss[] {
  const misses: GateMiss[] = [];
  for (const { gate, pick, factor, direction } of RUNTIME_GATES) {
    const beforeValue = pick(was);
    const afterValue = pick(now);
    if (beforeValue === undefined || afterValue === undefined) continue;
    const miss =
      direction === 'atLeast'
        ? atLeast(gate, beforeValue, afterValue, factor, was.entry)
        : atMost(gate, beforeValue, afterValue, factor, was.entry);
    if (miss !== undefined) misses.push(miss);
  }
  return misses;
}

/** The gates of section 7.5 that `after` missed. */
function gateMisses(before: SideMeasure, after: SideMeasure): readonly GateMiss[] {
  const misses: GateMiss[] = [...bundleMisses(before.bundle, after.bundle)];
  const typecheck = atMost(
    'typecheck',
    before.typecheck.checkTime.median,
    after.typecheck.checkTime.median,
    GATE_LIMITS.typecheck,
  );
  if (typecheck !== undefined) misses.push(typecheck);
  for (const was of before.runtime) {
    const now = seriesOf(after.runtime, was.entry);
    if (now !== undefined) misses.push(...runtimeMisses(was, now));
  }
  return misses;
}

/** Measures `before` and `after` one side at a time (bundle, tests, type-check, runtime), compares and applies the gates; a failing measurement rejects with its `BenchError`. */
export async function runHarness(
  before: Worktree,
  after: Worktree,
  options: HarnessOptions,
  ports: Ports,
): Promise<HarnessResult> {
  const measures: HarnessMeasures = {
    runTests,
    readEntries,
    measureBundles,
    measureTypecheck,
    measureRuntime,
    ...options.measures,
  };
  const entries = await measures.readEntries(after, ports);
  const was = await measureSide(before, entries, options, measures, ports);
  const now = await measureSide(after, entries, options, measures, ports);
  const comparison = compareTests(was.tests, now.tests);
  const misses = gateMisses(was, now);
  const model = cpus()[0]?.model ?? 'unknown';
  return {
    machine: {
      node: process.version,
      v8: process.versions.v8,
      platform: platform(),
      arch: arch(),
      cpuModel: model,
      cpuCount: Math.max(1, cpus().length),
      totalMemoryBytes: totalmem(),
      gitBefore: before.gitSha,
      gitAfter: after.gitSha,
    },
    tests: { before: was.tests, after: now.tests, comparison },
    entries,
    bundle: { before: was.bundle, after: now.bundle },
    typecheck: { before: was.typecheck, after: now.typecheck },
    runtime: { before: was.runtime, after: now.runtime },
    gateMisses: misses,
    exitCode: comparison.exitCode === 4 ? 4 : options.gate && misses.length > 0 ? 5 : 0,
  };
}
