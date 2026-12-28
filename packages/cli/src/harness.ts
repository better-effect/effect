import { arch, cpus, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { measureProjectBenches } from './bench/project-benches.ts';
import type { ProjectBenches } from './bench/project-benches.ts';
import { measureBundles, readEntries } from './bench/bundle.ts';
import type { BundleSizes, EntryMap } from './bench/bundle.ts';
import { RUNTIME_DEFAULTS, measureRuntime } from './bench/runtime.ts';
import type { RuntimeOptions, RuntimeSeries } from './bench/runtime.ts';
import { compareTests, runTests } from './bench/tests.ts';
import type { TestComparison, TestRun } from './bench/tests.ts';
import { measureTypecheck } from './bench/typecheck.ts';
import type { TypecheckSeries } from './bench/typecheck.ts';
import { measureWorkersBundle } from './bench/workers.ts';
import type { WorkersBundle } from './bench/workers.ts';
import { runtimeVersions } from './process-info.ts';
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
  readonly measureWorkersBundle: typeof measureWorkersBundle;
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

const BUNDLE_MEASURES = Object.freeze(['min', 'minGzip'] as const);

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
  readonly workers?: { readonly before: WorkersBundle; readonly after: WorkersBundle };
  readonly typecheck: { readonly before: TypecheckSeries; readonly after: TypecheckSeries };
  readonly runtime: {
    readonly before: readonly RuntimeSeries[];
    readonly after: readonly RuntimeSeries[];
  };
  readonly gateMisses: readonly GateMiss[];
  readonly benches?: ProjectBenches;
  readonly exitCode: 0 | 4;
}

interface SideMeasure {
  readonly tests: TestRun;
  readonly bundle: BundleSizes;
  readonly workers: WorkersBundle;
  readonly typecheck: TypecheckSeries;
  readonly runtime: readonly RuntimeSeries[];
}

async function builtFile(side: Worktree, name: string, ports: Ports): Promise<string> {
  for (const extension of ['.mjs', '.js', '.cjs']) {
    const file = join(side.path, 'dist', `${name}${extension}`);
    if (await ports.fs.exists(file)) return file;
  }
  return join(side.path, 'dist', `${name}.js`);
}

const measureSide = (
  side: Worktree,
  entries: EntryMap,
  options: HarnessOptions,
  measures: HarnessMeasures,
  ports: Ports,
) =>
  op('measureSide')(async (ctx): Promise<SideMeasure> => {
    const bundle = await ctx.use(measures.measureBundles(side, entries, ports));
    const workers = await ctx.use(measures.measureWorkersBundle(side, ports));
    const tests = await ctx.use(measures.runTests(side, options.runs, ports));
    const typecheck = await measures.measureTypecheck(side, options.runs, ports);
    const runtime: RuntimeSeries[] = [];
    for (const name of Object.keys(entries)) {
      const file = await builtFile(side, name, ports);
      runtime.push(
        await ctx.use(
          measures.measureRuntime(
            side,
            { name, file },
            [],
            ports,
            options.runtime ?? RUNTIME_DEFAULTS,
          ),
        ),
      );
    }
    return { tests, bundle, workers, typecheck, runtime };
  });

function seriesOf(runtime: readonly RuntimeSeries[], entry: string): RuntimeSeries | undefined {
  return runtime.find((item) => item.entry === entry);
}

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

export const runHarness = (
  before: Worktree,
  after: Worktree,
  options: HarnessOptions,
  ports: Ports,
): Op<HarnessResult> =>
  op('runHarness')(async (ctx): Promise<HarnessResult> => {
    const measures: HarnessMeasures = {
      runTests,
      readEntries,
      measureBundles,
      measureWorkersBundle,
      measureTypecheck,
      measureRuntime,
      ...options.measures,
    };
    const entries = await ctx.use(measures.readEntries(after, ports));
    const was = await ctx.use(measureSide(before, entries, options, measures, ports));
    const now = await ctx.use(measureSide(after, entries, options, measures, ports));
    const benches = await ctx.use(measureProjectBenches(before, after, ports));
    const comparison = compareTests(was.tests, now.tests);
    const misses = gateMisses(was, now);
    const model = cpus()[0]?.model ?? 'unknown';
    return {
      machine: {
        ...runtimeVersions(),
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
      ...(was.workers.kind === 'absent' && now.workers.kind === 'absent'
        ? {}
        : { workers: { before: was.workers, after: now.workers } }),
      typecheck: { before: was.typecheck, after: now.typecheck },
      runtime: { before: was.runtime, after: now.runtime },
      gateMisses: misses,
      ...(benches === undefined ? {} : { benches }),
      exitCode: comparison.exitCode === 4 ? 4 : 0,
    };
  });
