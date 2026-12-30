import { op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { BundleSize } from '../src/bench/bundle.ts';
import type { RuntimeSeries } from '../src/bench/runtime.ts';
import { series } from '../src/bench/stats.ts';
import type { TestRun } from '../src/bench/tests.ts';
import type { TypecheckSeries } from '../src/bench/typecheck.ts';
import type { Worktree } from '../src/bench/types.ts';
import { valueOfOp } from './support/op-value.ts';
import { runHarness } from '../src/harness.ts';
import type { HarnessMeasures } from '../src/harness.ts';
import { fakeWorld } from './support/fake-ports.ts';

const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'aaa1111' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'bbb2222' };

const TESTS: TestRun = {
  runner: 'rstest',
  runs: 1,
  cases: [],
  flaky: [],
  total: 0,
  passed: 0,
  failed: 0,
};
const SIZE: BundleSize = { raw: 30, rawGzip: 20, min: 20, minGzip: 10, minBrotli: 10 };

const flat = (value: number, unit: 'ms' | 'ops/s' | 'bytes' = 'ms') =>
  series([value, value, value], unit);

function typecheck(ms: number): TypecheckSeries {
  return {
    checkTime: flat(ms),
    totalTime: flat(ms),
    memoryKb: 1,
    types: 1,
    instantiations: 1,
    files: 1,
    typeErrors: false,
  };
}

interface Numbers {
  readonly throughput: number;
  readonly loop: number;
  readonly heap: number;
  readonly cold: number;
}

function runtimeOf(entry: string, n: Numbers): RuntimeSeries {
  return {
    entry,
    proxy: false,
    io: { throughput: flat(n.throughput, 'ops/s'), p50: flat(1), p99: flat(1) },
    loop: flat(n.loop),
    coldStart: flat(n.cold),
    memory: { heapAfterGc: flat(n.heap, 'bytes'), peakRss: 1 },
  };
}

const BASE: Numbers = { throughput: 100, loop: 100, heap: 100, cold: 100 };

async function harness(
  before: readonly RuntimeSeries[],
  after: readonly RuntimeSeries[],
  checkAfter = 100,
) {
  const measures: Partial<HarnessMeasures> = {
    runTests: () => op('fake-run-tests')(async () => Promise.resolve(TESTS)),
    readEntries: () =>
      op('fake-read-entries')(async () => Promise.resolve({ lambda: 'src/index.ts' })),
    measureBundles: () => op('fake-measure-bundles')(async () => Promise.resolve({ lambda: SIZE })),
    measureTypecheck: async (side) =>
      Promise.resolve(typecheck(side.path === AFTER.path ? checkAfter : 100)),
    measureRuntime: (side) =>
      op('fake-measure-runtime')(async () =>
        Promise.resolve(
          (side.path === AFTER.path ? after : before)[0] ?? { entry: 'lambda', proxy: true },
        ),
      ),
  };
  return valueOfOp(runHarness(BEFORE, AFTER, { runs: 1, measures }, fakeWorld().ports));
}

describe('harness runtime gates', () => {
  it('[harness-runtime-gates][regression] each runtime gate misses just past its limit and is named with the entry', async () => {
    const worse: Numbers = { throughput: 89, loop: 111, heap: 111, cold: 111 };
    const result = await harness([runtimeOf('lambda', BASE)], [runtimeOf('lambda', worse)]);
    expect(result.exitCode).toBe(0);
    expect(result.gateMisses).toStrictEqual([
      { gate: 'throughput', entry: 'lambda', before: 100, after: 89, limit: 90 },
      { gate: 'loop', entry: 'lambda', before: 100, after: 111, limit: 110.00000000000001 },
      { gate: 'heap', entry: 'lambda', before: 100, after: 111, limit: 110.00000000000001 },
      { gate: 'coldStart', entry: 'lambda', before: 100, after: 111, limit: 110.00000000000001 },
    ]);
  });

  it('[harness-runtime-gates] values inside the limits are not misses', async () => {
    const edge: Numbers = { throughput: 90, loop: 110, heap: 110, cold: 110 };
    const result = await harness([runtimeOf('lambda', BASE)], [runtimeOf('lambda', edge)]);
    expect(result.gateMisses).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[harness-runtime-gates] a gate is only judged when both sides have it', async () => {
    const worse: Numbers = { throughput: 1, loop: 999, heap: 999, cold: 999 };
    const bare: RuntimeSeries = { entry: 'lambda', proxy: false };
    expect((await harness([runtimeOf('lambda', BASE)], [bare])).gateMisses).toStrictEqual([]);
    expect((await harness([bare], [runtimeOf('lambda', worse)])).gateMisses).toStrictEqual([]);
    expect(
      (await harness([runtimeOf('lambda', BASE)], [runtimeOf('other', worse)])).gateMisses,
    ).toStrictEqual([]);
  });

  it('[harness-runtime-gates] gates are listed in a fixed order', async () => {
    const worse: Numbers = { throughput: 1, loop: 999, heap: 999, cold: 999 };
    const result = await harness([runtimeOf('lambda', BASE)], [runtimeOf('lambda', worse)], 500);
    expect(result.gateMisses.map((m) => m.gate)).toStrictEqual([
      'typecheck',
      'throughput',
      'loop',
      'heap',
      'coldStart',
    ]);
  });
});
