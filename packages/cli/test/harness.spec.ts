/*
Feature: before/after harness
  As a developer comparing the original project with the migrated one
  I want both sides measured the same way and judged by the named gates
  So that a regression is a number in the report and, with --gate, an exit code

  Scenario: both sides are measured and the machine is recorded
    Given two worktrees at different git SHAs
    When the harness runs
    Then tests, bundle sizes, type-check and runtime series exist for before and after
    And the result records Node, V8, platform, CPU, memory and both SHAs

  Scenario: tests that differ always exit 4
    Given a test that passes before and fails after
    When the harness runs without --gate
    Then the exit code is 4 and the comparison lists the test

  Scenario: a gate miss is recorded without --gate and exits 0
    Given the bundle after is larger than before
    When the harness runs without --gate
    Then gateMisses names the entry and the exit code is 0

  Scenario: a gate miss exits 5 with --gate
    Given the bundle after is larger than before
    When the harness runs with --gate
    Then the exit code is 5

  Scenario: differing tests win over a gate miss
    Given differing tests and a gate miss
    When the harness runs with --gate
    Then the exit code is 4

  Scenario: the type-check gate allows up to 1.30 times before
    Given Check time 1.25 times before, then 1.40 times before
    When the harness runs with --gate
    Then the first run exits 0 and the second names the typecheck gate and exits 5

  Scenario: a bundle equal to before passes the gate
    Given equal bundle sizes
    When the harness runs with --gate
    Then there are no gate misses and the exit code is 0

  Scenario: a failing measurement rejects with its BenchError
    Given the bundle build fails on the after side
    When the harness runs
    Then it rejects with the BenchError of the measurement

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { BundleSize } from '../src/bench/bundle.ts';
import { series } from '../src/bench/stats.ts';
import type { TestRun } from '../src/bench/tests.ts';
import type { TypecheckSeries } from '../src/bench/typecheck.ts';
import { BenchError } from '../src/bench/types.ts';
import type { Worktree } from '../src/bench/types.ts';
import { runHarness } from '../src/harness.ts';
import type { HarnessMeasures } from '../src/harness.ts';
import { fakeWorld } from './support/fake-ports.ts';

const BEFORE: Worktree = { path: '/tmp/before', gitSha: 'aaa1111' };
const AFTER: Worktree = { path: '/work/app', gitSha: 'bbb2222' };

function testRun(status: 'passed' | 'failed'): TestRun {
  return {
    runner: 'rstest',
    runs: 1,
    cases: [{ id: 'a.spec.ts > works', status, durationMs: 1 }],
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
      Promise.resolve(testRun(isAfter(side) ? (scenario.afterTests ?? 'passed') : 'passed')),
    readEntries: () => Promise.resolve({ lambda: 'src/index.ts' }),
    measureBundles: (side) =>
      isAfter(side) && scenario.bundleError !== undefined
        ? Promise.reject(scenario.bundleError)
        : Promise.resolve({ lambda: size(isAfter(side) ? (scenario.afterBundle ?? 100) : 100) }),
    measureTypecheck: (side) =>
      Promise.resolve(typecheck(isAfter(side) ? (scenario.afterCheckMs ?? 100) : 100)),
    measureRuntime: (_side, entry) => Promise.resolve({ entry: entry.name, proxy: true }),
  };
}

const run = (scenario: Scenario, gate: boolean) =>
  runHarness(BEFORE, AFTER, { runs: 1, gate, measures: measures(scenario) }, fakeWorld().ports);

describe('[harness]', () => {
  it('[harness] both sides are measured and the machine is recorded', async () => {
    const result = await run({}, false);
    expect(result.tests.before.total).toBe(1);
    expect(result.tests.after.total).toBe(1);
    expect(result.bundle.before['lambda']?.minGzip).toBe(100);
    expect(result.bundle.after['lambda']?.minGzip).toBe(100);
    expect(result.typecheck.after.files).toBe(3);
    expect(result.runtime.before.map((r) => r.entry)).toEqual(['lambda']);
    expect(result.runtime.after.map((r) => r.entry)).toEqual(['lambda']);
    expect(result.machine.node).toBe(process.version);
    expect(result.machine.platform).toBe(process.platform);
    expect(result.machine.gitBefore).toBe('aaa1111');
    expect(result.machine.gitAfter).toBe('bbb2222');
    expect(result.machine.cpuCount).toBeGreaterThan(0);
    expect(result.exitCode).toBe(0);
  });

  it('[harness] tests that differ always exit 4', async () => {
    const result = await run({ afterTests: 'failed' }, false);
    expect(result.exitCode).toBe(4);
    expect(result.tests.comparison.equal).toBe(false);
    expect(result.tests.comparison.differences.map((d) => d.id)).toEqual(['a.spec.ts > works']);
  });

  it('[harness] a gate miss is recorded without --gate and exits 0', async () => {
    const result = await run({ afterBundle: 150 }, false);
    expect(result.exitCode).toBe(0);
    expect(result.gateMisses.map((m) => [m.gate, m.entry])).toEqual([
      ['bundle', 'lambda'],
      ['bundle', 'lambda'],
    ]);
  });

  it('[harness] a gate miss exits 5 with --gate', async () => {
    expect((await run({ afterBundle: 150 }, true)).exitCode).toBe(5);
  });

  it('[harness] differing tests win over a gate miss', async () => {
    const result = await run({ afterTests: 'failed', afterBundle: 150 }, true);
    expect(result.exitCode).toBe(4);
    expect(result.gateMisses).toHaveLength(2);
  });

  it('[harness] the type-check gate allows up to 1.30 times before', async () => {
    expect((await run({ afterCheckMs: 125 }, true)).exitCode).toBe(0);
    const over = await run({ afterCheckMs: 140 }, true);
    expect(over.exitCode).toBe(5);
    expect(over.gateMisses.map((m) => m.gate)).toEqual(['typecheck']);
  });

  it('[harness] a bundle equal to before passes the gate', async () => {
    const result = await run({ afterBundle: 100 }, true);
    expect(result.gateMisses).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[harness] a failing measurement rejects with its BenchError', async () => {
    const error = new BenchError('build/failed', 7, 'build failed');
    await expect(run({ bundleError: error }, false)).rejects.toBe(error);
  });
});
