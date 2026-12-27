import { op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { valueOfOp } from './support/op-value.ts';
import type { BundleSize } from '../src/bench/bundle.ts';
import { series } from '../src/bench/stats.ts';
import type { TestRun } from '../src/bench/tests.ts';
import type { TypecheckSeries } from '../src/bench/typecheck.ts';
import type { Worktree } from '../src/bench/types.ts';
import { runHarness } from '../src/harness.ts';
import type { HarnessMeasures } from '../src/harness.ts';
import { fakeWorld } from './support/fake-ports.ts';

const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'aaa1111' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'bbb2222' };

interface Sizes {
  readonly min: number;
  readonly minGzip: number;
}

const TESTS: TestRun = {
  runner: 'rstest',
  runs: 1,
  cases: [{ id: 'a.spec.ts > works', status: 'passed', duration: 1 }],
  flaky: [],
  total: 1,
  passed: 1,
  failed: 0,
};

const TYPECHECK: TypecheckSeries = {
  checkTime: series([100, 100, 100], 'ms'),
  totalTime: series([200, 200, 200], 'ms'),
  memoryKb: 1000,
  types: 10,
  instantiations: 10,
  files: 3,
  typeErrors: false,
};

function bundle(sizes: Sizes): BundleSize {
  return { raw: 3000, rawGzip: 1500, min: sizes.min, minGzip: sizes.minGzip, minBrotli: 400 };
}

function measures(before: Sizes, after: Sizes | undefined): Partial<HarnessMeasures> {
  return {
    runTests: () => op('fake-run-tests')(async () => Promise.resolve(TESTS)),
    readEntries: () =>
      op('fake-read-entries')(async () => Promise.resolve({ lambda: 'src/index.ts' })),
    measureBundles: (side) =>
      op('fake-measure-bundles')(async () => {
        const sizes = side.path === AFTER.path ? after : before;
        return Promise.resolve(sizes === undefined ? {} : { lambda: bundle(sizes) });
      }),
    measureTypecheck: async () => Promise.resolve(TYPECHECK),
    measureRuntime: (_side, entry) =>
      op('fake-measure-runtime')(async () => Promise.resolve({ entry: entry.name, proxy: true })),
  };
}

const run = async (before: Sizes, after: Sizes | undefined) =>
  valueOfOp(
    runHarness(BEFORE, AFTER, { runs: 1, measures: measures(before, after) }, fakeWorld().ports),
  );

describe('[bench-gate-miss-numbers]', () => {
  it('[bench-gate-miss-numbers] only the minified size grows: one min miss with the min numbers', async () => {
    const result = await run({ min: 1034, minGzip: 624 }, { min: 1038, minGzip: 565 });
    expect(result.gateMisses).toStrictEqual([
      { gate: 'bundle', entry: 'lambda', measure: 'min', before: 1034, after: 1038, limit: 1034 },
    ]);
    expect(result.exitCode).toBe(0);
  });

  it('[bench-gate-miss-numbers] only the min+gzip size grows: one minGzip miss', async () => {
    const result = await run({ min: 1034, minGzip: 624 }, { min: 1000, minGzip: 630 });
    expect(result.gateMisses).toStrictEqual([
      { gate: 'bundle', entry: 'lambda', measure: 'minGzip', before: 624, after: 630, limit: 624 },
    ]);
  });

  it('[bench-gate-miss-numbers] both sizes grow: two misses, each with its own numbers', async () => {
    const result = await run({ min: 1000, minGzip: 600 }, { min: 1100, minGzip: 650 });
    expect(result.gateMisses).toStrictEqual([
      { gate: 'bundle', entry: 'lambda', measure: 'min', before: 1000, after: 1100, limit: 1000 },
      { gate: 'bundle', entry: 'lambda', measure: 'minGzip', before: 600, after: 650, limit: 600 },
    ]);
    expect(result.exitCode).toBe(0);
  });

  it('[bench-gate-miss-numbers] neither size grows: no misses', async () => {
    const result = await run({ min: 1000, minGzip: 600 }, { min: 900, minGzip: 600 });
    expect(result.gateMisses).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[bench-gate-miss-numbers] an entry missing after is not judged', async () => {
    const result = await run({ min: 1000, minGzip: 600 }, undefined);
    expect(result.gateMisses).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });
});
