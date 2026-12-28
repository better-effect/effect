import { op } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { BundleSize } from '../src/bench/bundle.ts';
import { series } from '../src/bench/stats.ts';
import type { TestRun } from '../src/bench/tests.ts';
import type { TypecheckSeries } from '../src/bench/typecheck.ts';
import { BenchError } from '../src/bench/types.ts';
import type { Worktree } from '../src/bench/types.ts';
import { valueOfOp } from './support/op-value.ts';
import { runHarness } from '../src/harness.ts';
import type { HarnessMeasures } from '../src/harness.ts';
import { fakeWorld } from './support/fake-ports.ts';

const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'aaa1111' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'bbb2222' };

function testRun(status: 'passed' | 'failed'): TestRun {
  return {
    runner: 'rstest',
    runs: 1,
    cases: [{ id: 'a.spec.ts > works', status, duration: 1 }],
    flaky: [],
    total: 1,
    passed: status === 'passed' ? 1 : 0,
    failed: status === 'passed' ? 0 : 1,
  };
}

function size(minGzip: number): BundleSize {
  return { raw: minGzip * 3, rawGzip: minGzip * 2, min: minGzip * 2, minGzip, minBrotli: minGzip };
}

function typecheck(checkMs: number): TypecheckSeries {
  return {
    checkTime: series([checkMs, checkMs, checkMs], 'ms'),
    totalTime: series([checkMs * 2, checkMs * 2, checkMs * 2], 'ms'),
    memoryKb: 1000,
    types: 10,
    instantiations: 10,
    files: 3,
    typeErrors: false,
  };
}

interface Scenario {
  readonly afterTests?: 'passed' | 'failed';
  readonly afterBundle?: number;
  readonly afterCheckMs?: number;
  readonly bundleError?: BenchError;
}

function measures(scenario: Scenario = {}): Partial<HarnessMeasures> {
  const isAfter = (side: Worktree): boolean => side.path === AFTER.path;
  return {
    runTests: (side) =>
      op('fake-run-tests')(async () =>
        Promise.resolve(testRun(isAfter(side) ? (scenario.afterTests ?? 'passed') : 'passed')),
      ),
    readEntries: () =>
      op('fake-read-entries')(async () => Promise.resolve({ lambda: 'src/index.ts' })),
    measureBundles: (side) =>
      op('fake-measure-bundles')(async () =>
        isAfter(side) && scenario.bundleError !== undefined
          ? Promise.reject(scenario.bundleError)
          : Promise.resolve({ lambda: size(isAfter(side) ? (scenario.afterBundle ?? 100) : 100) }),
      ),
    measureTypecheck: async (side) =>
      Promise.resolve(typecheck(isAfter(side) ? (scenario.afterCheckMs ?? 100) : 100)),
    measureRuntime: (_side, entry) =>
      op('fake-measure-runtime')(async () => Promise.resolve({ entry: entry.name, proxy: true })),
  };
}

const run = async (scenario: Scenario) =>
  valueOfOp(
    runHarness(BEFORE, AFTER, { runs: 1, measures: measures(scenario) }, fakeWorld().ports),
  );

describe('[harness]', () => {
  it('[harness] both sides are measured and the machine is recorded', async () => {
    const result = await run({});
    expect(result.tests.before.total).toBe(1);
    expect(result.tests.after.total).toBe(1);
    expect(result.bundle.before['lambda']?.minGzip).toBe(100);
    expect(result.bundle.after['lambda']?.minGzip).toBe(100);
    expect(result.typecheck.after.files).toBe(3);
    expect(result.runtime.before.map((r) => r.entry)).toStrictEqual(['lambda']);
    expect(result.runtime.after.map((r) => r.entry)).toStrictEqual(['lambda']);
    expect(result.machine.node).toBe(process.version);
    expect(result.machine.platform).toBe(process.platform);
    expect(result.machine.gitBefore).toBe('aaa1111');
    expect(result.machine.gitAfter).toBe('bbb2222');
    expect(result.machine.cpuCount).toBeGreaterThan(0);
    expect(result.exitCode).toBe(0);
  });

  it('[harness] tests that differ always exit 4', async () => {
    const result = await run({ afterTests: 'failed' });
    expect(result.exitCode).toBe(4);
    expect(result.tests.comparison.equal).toBe(false);
    expect(result.tests.comparison.differences.map((d) => d.id)).toStrictEqual([
      'a.spec.ts > works',
    ]);
  });

  it('[harness][regression] a gate miss is recorded and the exit code stays 0', async () => {
    const result = await run({ afterBundle: 150 });
    expect(result.exitCode).toBe(0);
    expect(result.gateMisses.map((m) => [m.gate, m.entry])).toStrictEqual([
      ['bundle', 'lambda'],
      ['bundle', 'lambda'],
    ]);
  });

  it('[harness][regression] differing tests give 4 when a limit is also missed', async () => {
    const result = await run({ afterTests: 'failed', afterBundle: 150 });
    expect(result.exitCode).toBe(4);
    expect(result.gateMisses).toHaveLength(2);
  });

  it('[harness][regression] the type-check limit is 1.30 times before and a miss keeps exit code 0', async () => {
    expect((await run({ afterCheckMs: 125 })).gateMisses).toStrictEqual([]);
    const over = await run({ afterCheckMs: 140 });
    expect(over.exitCode).toBe(0);
    expect(over.gateMisses.map((m) => m.gate)).toStrictEqual(['typecheck']);
  });

  it('[harness] a bundle equal to before passes the gate', async () => {
    const result = await run({ afterBundle: 100 });
    expect(result.gateMisses).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[harness] a failing measurement rejects with its BenchError', async () => {
    const error = new BenchError('build/failed', 7, 'build failed');
    await expect(run({ bundleError: error })).rejects.toBe(error);
  });
});
