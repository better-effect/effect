/*
Feature: the harness builds the bundle before it runs the tests on each side
  As a developer whose tests read the built bundle (for example dist/lambda.mjs)
  I want each side built before its tests run
  So that a fresh before worktree does not fail a bundle-reading test and exit 4 for nothing

  Background:
    Given the harness measures the before side, then the after side
    And each side measures bundle, tests, type-check and runtime with replaceable measures

  @T-1011
  Scenario: on each side the bundle is built before the tests run
    When the harness runs
    Then the measures ran in the order bundle, tests, type-check on the before side and then on the after side

  @T-1011
  Scenario: a test that reads the bundle passes on a fresh before side
    Given a test that fails while its side has no bundle yet
    When the harness runs without --gate
    Then the test passed on both sides, the comparison is equal and the exit code is 0

  @T-1011
  Scenario: a failing bundle build on the before side stops before its tests run
    Given the bundle build fails on the before side with BenchError build/failed
    When the harness runs
    Then it rejects with that BenchError
    And no tests ran on either side

  @T-1011
  Scenario: the raw output of a project that does not minify records its gzip-9 size
    Given a config without `minify: true`, a raw output and a minified output
    When measureBundles runs
    Then rawGzip is the gzip level 9 size of the raw output and minGzip that of the minified output

  @T-1011
  Scenario: a project that already minifies records rawGzip equal to minGzip
    Given a config with `minify: true`
    When measureBundles runs
    Then rawGzip equals minGzip


Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { gzipSize, measureBundles } from '../src/bench/bundle.ts';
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
const SIDE: Worktree = { path: '/w', gitSha: 'ccc3333' };
const RAW_TEXT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(40);
const MIN_TEXT = 'const v=c(a);'.repeat(10);

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const sideName = (side: Worktree): string => (side.path === AFTER.path ? 'after' : 'before');

function testRun(status: 'passed' | 'failed'): TestRun {
  return {
    runner: 'rstest',
    runs: 1,
    cases: [{ id: 'lambda.test.ts > reads dist/lambda.mjs', status, durationMs: 1 }],
    flaky: [],
    total: 1,
    passed: status === 'passed' ? 1 : 0,
    failed: status === 'passed' ? 0 : 1,
  };
}

function size(): BundleSize {
  return { raw: 300, rawGzip: 150, min: 200, minGzip: 100, minBrotli: 90 };
}

function typecheck(): TypecheckSeries {
  return {
    checkTime: series([100, 100, 100], 'ms'),
    totalTime: series([200, 200, 200], 'ms'),
    memoryKb: 1000,
    types: 10,
    instantiations: 10,
    files: 3,
    typeErrors: false,
  };
}

/** Fake measures that log `<side>:<measure>` and fail a side's test while that side has no bundle. */
function recording(bundleError?: BenchError): {
  readonly log: string[];
  readonly measures: Partial<HarnessMeasures>;
} {
  const log: string[] = [];
  const built = new Set<string>();
  return {
    log,
    measures: {
      readEntries: () => Promise.resolve({ lambda: 'src/lambda.ts' }),
      measureBundles: (side) => {
        log.push(`${sideName(side)}:bundle`);
        if (bundleError !== undefined) return Promise.reject(bundleError);
        built.add(sideName(side));
        return Promise.resolve({ lambda: size() });
      },
      runTests: (side) => {
        log.push(`${sideName(side)}:tests`);
        return Promise.resolve(testRun(built.has(sideName(side)) ? 'passed' : 'failed'));
      },
      measureTypecheck: (side) => {
        log.push(`${sideName(side)}:typecheck`);
        return Promise.resolve(typecheck());
      },
      measureRuntime: (_side, entry) => Promise.resolve({ entry: entry.name, proxy: true }),
    },
  };
}

/** Ports whose `rslib build` writes the next queued output to `/w/dist/lambda.mjs`. */
function building(config: string, outputs: readonly string[]) {
  const queue = [...outputs];
  const files = new Map<string, string>([['/w/rslib.config.ts', config]]);
  const w = fakeWorld({
    exec: (call) => {
      if (call.args.includes('rslib')) files.set('/w/dist/lambda.mjs', queue.shift() ?? '');
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  const ports = {
    ...w.ports,
    fs: {
      ...w.ports.fs,
      readText: (path: string) => {
        const text = files.get(path);
        return text === undefined ? w.ports.fs.readText(path) : Promise.resolve(text);
      },
      exists: (path: string) =>
        Promise.resolve(
          files.has(path) ||
            [...files.keys()].some((key) => key.startsWith(`${path}/`)) ||
            w.files.has(path),
        ),
      list: (dir: string) =>
        Promise.resolve(
          [...files.keys()]
            .filter((key) => key.startsWith(`${dir}/`))
            .map((key) => key.slice(dir.length + 1)),
        ),
    },
  };
  return ports;
}

describe('[bench-bundle-first]', () => {
  it('[bench-bundle-first] on each side the bundle is built before the tests run', async () => {
    const r = recording();
    await runHarness(
      BEFORE,
      AFTER,
      { runs: 1, gate: false, measures: r.measures },
      fakeWorld().ports,
    );
    expect(r.log).toEqual([
      'before:bundle',
      'before:tests',
      'before:typecheck',
      'after:bundle',
      'after:tests',
      'after:typecheck',
    ]);
  });

  it('[bench-bundle-first] a test that reads the bundle passes on a fresh before side', async () => {
    const r = recording();
    const result = await runHarness(
      BEFORE,
      AFTER,
      { runs: 1, gate: false, measures: r.measures },
      fakeWorld().ports,
    );
    expect(result.tests.before.passed).toBe(1);
    expect(result.tests.after.passed).toBe(1);
    expect(result.tests.comparison.equal).toBe(true);
    expect(result.exitCode).toBe(0);
  });

  it('[bench-bundle-first] a failing bundle build on the before side stops before its tests run', async () => {
    const error = new BenchError('build/failed', 7, 'the build exited with code 1: boom');
    const r = recording(error);
    await expect(
      runHarness(BEFORE, AFTER, { runs: 1, gate: false, measures: r.measures }, fakeWorld().ports),
    ).rejects.toBe(error);
    expect(r.log.some((line) => line.endsWith(':tests'))).toBe(false);
  });

  it('[bench-bundle-first] the raw output of a project that does not minify records its gzip-9 size', async () => {
    const ports = building('export default {};', [RAW_TEXT, MIN_TEXT]);
    const sizes = await measureBundles(SIDE, { lambda: 'src/lambda.ts' }, ports);
    expect(sizes['lambda']?.rawGzip).toBe(gzipSize(bytes(RAW_TEXT)));
    expect(sizes['lambda']?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle-first] a project that already minifies records rawGzip equal to minGzip', async () => {
    const ports = building('export default { output: { minify: true } };', [MIN_TEXT]);
    const sizes = await measureBundles(SIDE, { lambda: 'src/lambda.ts' }, ports);
    expect(sizes['lambda']?.rawGzip).toBe(sizes['lambda']?.minGzip);
    expect(sizes['lambda']?.rawGzip).toBe(gzipSize(bytes(MIN_TEXT)));
  });
});
