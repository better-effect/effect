import { op } from '@better-effect/core';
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
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
    cases: [{ id: 'lambda.test.ts > reads dist/lambda.mjs', status, duration: 1 }],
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

function recording(bundleError?: BenchError): {
  readonly log: string[];
  readonly measures: Partial<HarnessMeasures>;
} {
  const log: string[] = [];
  const built = new Set<string>();
  return {
    log,
    measures: {
      readEntries: () =>
        op('fake-read-entries')(async () => Promise.resolve({ lambda: 'src/lambda.ts' })),
      measureBundles: (side) =>
        op('fake-measure-bundles')(async () => {
          log.push(`${sideName(side)}:bundle`);
          if (bundleError !== undefined) return Promise.reject(bundleError);
          built.add(sideName(side));
          return Promise.resolve({ lambda: size() });
        }),
      runTests: (side) =>
        op('fake-run-tests')(async () => {
          log.push(`${sideName(side)}:tests`);
          return Promise.resolve(testRun(built.has(sideName(side)) ? 'passed' : 'failed'));
        }),
      measureTypecheck: async (side) => {
        log.push(`${sideName(side)}:typecheck`);
        return Promise.resolve(typecheck());
      },
      measureRuntime: (_side, entry) =>
        op('fake-measure-runtime')(async () => Promise.resolve({ entry: entry.name, proxy: true })),
    },
  };
}

function building(config: string, outputs: readonly string[]) {
  const queue = [...outputs];
  const files = new Map<string, string>([['/w/rslib.config.ts', config]]);
  const w = fakeWorld({
    exec: (call) => {
      if (call.args.includes('build')) files.set('/w/dist/lambda.mjs', queue.shift() ?? '');
      return { code: 0, stdout: '', stderr: '' };
    },
  });
  const ports = {
    ...w.ports,
    fs: {
      ...w.ports.fs,
      readText: async (path: string) => {
        const text = files.get(path);
        return text === undefined ? w.ports.fs.readText(path) : Promise.resolve(text);
      },
      exists: async (path: string) =>
        Promise.resolve(
          files.has(path) ||
            [...files.keys()].some((key) => key.startsWith(`${path}/`)) ||
            w.files.has(path),
        ),
      list: async (dir: string) =>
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
    await promiseOfOp(
      runHarness(BEFORE, AFTER, { runs: 1, measures: r.measures }, fakeWorld().ports),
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
    const result = await promiseOfOp(
      runHarness(BEFORE, AFTER, { runs: 1, measures: r.measures }, fakeWorld().ports),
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
      runHarness(BEFORE, AFTER, { runs: 1, measures: r.measures }, fakeWorld().ports),
    ).rejects.toBe(error);
    expect(r.log.some((line) => line.endsWith(':tests'))).toBe(false);
  });

  it('[bench-bundle-first] the raw output of a project that does not minify records its gzip-9 size', async () => {
    const ports = building('export default {};', [RAW_TEXT, MIN_TEXT]);
    const sizes = await promiseOfOp(measureBundles(SIDE, { lambda: 'src/lambda.ts' }, ports));
    expect(sizes['lambda']?.rawGzip).toBe(gzipSize(bytes(RAW_TEXT)));
    expect(sizes['lambda']?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle-first] a project that already minifies records rawGzip equal to minGzip', async () => {
    const ports = building('export default { output: { minify: true } };', [MIN_TEXT]);
    const sizes = await promiseOfOp(measureBundles(SIDE, { lambda: 'src/lambda.ts' }, ports));
    expect(sizes['lambda']?.rawGzip).toBe(sizes['lambda']?.minGzip);
    expect(sizes['lambda']?.rawGzip).toBe(gzipSize(bytes(MIN_TEXT)));
  });
});
