/*
Feature: a bundle gate miss reports the numbers of the measure that missed
  As a developer reading the bench report
  I want each missed size measure to carry its own before, after and limit
  So that a miss on the minified size never shows the smaller gzip numbers and looks like a pass

  Background:
    Given a before side and an after side with one entry, lambda
    And the bundle gate allows no growth in either the minified or the min+gzip size

  @T-1283
  Scenario: only the minified size grows
    Given the minified size goes from 1034 to 1038 while the min+gzip size goes from 624 to 565
    When the harness runs with --gate
    Then there is exactly one miss, for the bundle gate, entry lambda, measure min, before 1034, after 1038, limit 1034
    And the exit code is 5

  @T-1283
  Scenario: only the min+gzip size grows
    Given the minified size shrinks while the min+gzip size goes from 624 to 630
    When the harness runs with --gate
    Then there is exactly one miss, measure minGzip, before 624, after 630, limit 624

  @T-1283
  Scenario: both sizes grow
    Given the minified size and the min+gzip size both grow
    When the harness runs
    Then there are two misses for lambda, one with measure min and one with measure minGzip, each with its own numbers

  @T-1283
  Scenario: neither size grows
    Given both sizes shrink or stay equal
    When the harness runs with --gate
    Then there are no misses and the exit code is 0

  @T-1283
  Scenario: an entry that exists only before is not judged
    Given the after side lacks the entry lambda
    When the harness runs with --gate
    Then there are no bundle misses

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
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
  cases: [{ id: 'a.spec.ts > works', status: 'passed', durationMs: 1 }],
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
    runTests: () => Promise.resolve(TESTS),
    readEntries: () => Promise.resolve({ lambda: 'src/index.ts' }),
    measureBundles: (side) => {
      const sizes = side.path === AFTER.path ? after : before;
      return Promise.resolve(sizes === undefined ? {} : { lambda: bundle(sizes) });
    },
    measureTypecheck: () => Promise.resolve(TYPECHECK),
    measureRuntime: (_side, entry) => Promise.resolve({ entry: entry.name, proxy: true }),
  };
}

const run = (before: Sizes, after: Sizes | undefined, gate: boolean) =>
  runHarness(
    BEFORE,
    AFTER,
    { runs: 1, gate, measures: measures(before, after) },
    fakeWorld().ports,
  );

describe('[bench-gate-miss-numbers]', () => {
  it('[bench-gate-miss-numbers] only the minified size grows: one min miss with the min numbers', async () => {
    const result = await run({ min: 1034, minGzip: 624 }, { min: 1038, minGzip: 565 }, true);
    expect(result.gateMisses).toEqual([
      { gate: 'bundle', entry: 'lambda', measure: 'min', before: 1034, after: 1038, limit: 1034 },
    ]);
    expect(result.exitCode).toBe(5);
  });

  it('[bench-gate-miss-numbers] only the min+gzip size grows: one minGzip miss', async () => {
    const result = await run({ min: 1034, minGzip: 624 }, { min: 1000, minGzip: 630 }, true);
    expect(result.gateMisses).toEqual([
      { gate: 'bundle', entry: 'lambda', measure: 'minGzip', before: 624, after: 630, limit: 624 },
    ]);
  });

  it('[bench-gate-miss-numbers] both sizes grow: two misses, each with its own numbers', async () => {
    const result = await run({ min: 1000, minGzip: 600 }, { min: 1100, minGzip: 650 }, false);
    expect(result.gateMisses).toEqual([
      { gate: 'bundle', entry: 'lambda', measure: 'min', before: 1000, after: 1100, limit: 1000 },
      { gate: 'bundle', entry: 'lambda', measure: 'minGzip', before: 600, after: 650, limit: 600 },
    ]);
    expect(result.exitCode).toBe(0);
  });

  it('[bench-gate-miss-numbers] neither size grows: no misses', async () => {
    const result = await run({ min: 1000, minGzip: 600 }, { min: 900, minGzip: 600 }, true);
    expect(result.gateMisses).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[bench-gate-miss-numbers] an entry missing after is not judged', async () => {
    const result = await run({ min: 1000, minGzip: 600 }, undefined, true);
    expect(result.gateMisses).toEqual([]);
    expect(result.exitCode).toBe(0);
  });
});
