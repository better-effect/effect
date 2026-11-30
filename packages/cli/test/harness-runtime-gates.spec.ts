/*
Feature: runtime gates of the before/after harness (characterization, T-1243)
  As the maintainer refactoring the gate checks
  I want every runtime gate (throughput, loop, heap, cold start) pinned with its limit
  So that restructuring gateMisses cannot move a limit or drop a gate

  Scenario: each runtime gate misses just past its limit and is named with the entry
    Given a before series and an after series worse by more than the limit
    When the harness runs
    Then one miss names the gate, the entry, both medians and the limit

  Scenario: values inside the limits are not misses
    Given an after series within every limit
    When the harness runs
    Then there are no gate misses

  Scenario: a gate is only judged when both sides have it
    Given the before side has the measures and the after side lacks them or the entry
    When the harness runs
    Then there are no gate misses

  Scenario: gates are listed in a fixed order
    Given type-check and runtime misses at once
    When the harness runs
    Then misses are typecheck, then per entry throughput, loop, heap, coldStart

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { BundleSize } from '../src/bench/bundle.ts';
import type { RuntimeSeries } from '../src/bench/runtime.ts';
import { series } from '../src/bench/stats.ts';
import type { TestRun } from '../src/bench/tests.ts';
import type { TypecheckSeries } from '../src/bench/typecheck.ts';
import type { Worktree } from '../src/bench/types.ts';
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

function harness(
  before: readonly RuntimeSeries[],
  after: readonly RuntimeSeries[],
  checkAfter = 100,
) {
  const measures: Partial<HarnessMeasures> = {
    runTests: () => Promise.resolve(TESTS),
    readEntries: () => Promise.resolve({ lambda: 'src/index.ts' }),
    measureBundles: () => Promise.resolve({ lambda: SIZE }),
    measureTypecheck: (side) =>
      Promise.resolve(typecheck(side.path === AFTER.path ? checkAfter : 100)),
    measureRuntime: (side) =>
      Promise.resolve(
        (side.path === AFTER.path ? after : before)[0] ?? { entry: 'lambda', proxy: true },
      ),
  };
  return runHarness(BEFORE, AFTER, { runs: 1, gate: true, measures }, fakeWorld().ports);
}

describe('harness runtime gates', () => {
  it('[harness-runtime-gates] each runtime gate misses just past its limit and is named with the entry', async () => {
    const worse: Numbers = { throughput: 89, loop: 111, heap: 111, cold: 111 };
    const result = await harness([runtimeOf('lambda', BASE)], [runtimeOf('lambda', worse)]);
    expect(result.exitCode).toBe(5);
    expect(result.gateMisses).toEqual([
      { gate: 'throughput', entry: 'lambda', before: 100, after: 89, limit: 90 },
      { gate: 'loop', entry: 'lambda', before: 100, after: 111, limit: 110.00000000000001 },
      { gate: 'heap', entry: 'lambda', before: 100, after: 111, limit: 110.00000000000001 },
      { gate: 'coldStart', entry: 'lambda', before: 100, after: 111, limit: 110.00000000000001 },
    ]);
  });

  it('[harness-runtime-gates] values inside the limits are not misses', async () => {
    const edge: Numbers = { throughput: 90, loop: 110, heap: 110, cold: 110 };
    const result = await harness([runtimeOf('lambda', BASE)], [runtimeOf('lambda', edge)]);
    expect(result.gateMisses).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[harness-runtime-gates] a gate is only judged when both sides have it', async () => {
    const worse: Numbers = { throughput: 1, loop: 999, heap: 999, cold: 999 };
    const bare: RuntimeSeries = { entry: 'lambda', proxy: false };
    expect((await harness([runtimeOf('lambda', BASE)], [bare])).gateMisses).toEqual([]);
    expect((await harness([bare], [runtimeOf('lambda', worse)])).gateMisses).toEqual([]);
    expect(
      (await harness([runtimeOf('lambda', BASE)], [runtimeOf('other', worse)])).gateMisses,
    ).toEqual([]);
  });

  it('[harness-runtime-gates] gates are listed in a fixed order', async () => {
    const worse: Numbers = { throughput: 1, loop: 999, heap: 999, cold: 999 };
    const result = await harness([runtimeOf('lambda', BASE)], [runtimeOf('lambda', worse)], 500);
    expect(result.gateMisses.map((m) => m.gate)).toEqual([
      'typecheck',
      'throughput',
      'loop',
      'heap',
      'coldStart',
    ]);
  });
});
