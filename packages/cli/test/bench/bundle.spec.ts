import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from '@rstest/core';
import { rejectionOf } from '../../../kernel/test/support/thrown-by.ts';
import { brotliSize, gzipSize, measureBundles, readEntries } from '../../src/bench/bundle.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { cleanupProjects, makeProject, realPorts } from '../support/project.ts';
import { promiseOfOp } from '../../src/airlocks/op-promise.ts';

const SIDE: Worktree = { path: '/w', gitSha: 'aaa111' };
const RAW_TEXT = 'const value = computeSomething(argumentNumberOne);\n'.repeat(40);
const MIN_TEXT = 'const a=b(c);'.repeat(40);

interface Fake {
  readonly ports: Ports;
  readonly builds: () => number;
}

function fake(options: {
  config: string;
  outputs: readonly string[];
  code?: number;
  stderr?: string;
  distFiles?: readonly string[];
}): Fake {
  let builds = 0;
  const exec: Exec = {
    run: async (): Promise<ExecResult> => {
      builds += 1;
      return Promise.resolve({
        code: options.code ?? 0,
        stdout: '',
        stderr: options.stderr ?? '',
      });
    },
  };
  const current = (): string =>
    options.outputs[Math.min(Math.max(builds, 1) - 1, options.outputs.length - 1)] ?? '';
  const fs: Fs = {
    readText: async (path) => {
      if (path === '/w/rslib.config.ts') {
        return Promise.resolve(options.config);
      }
      if (path.startsWith('/w/dist/')) {
        return Promise.resolve(current());
      }
      return Promise.reject(new Error(`missing: ${path}`));
    },
    writeText: async () => Promise.resolve(),
    exists: async (path) => Promise.resolve(path === '/w/rslib.config.ts' || path === '/w/dist'),
    list: async (dir) =>
      dir === '/w/dist'
        ? Promise.resolve(options.distFiles ?? ['lambda.mjs'])
        : Promise.resolve([]),
    rename: async () => Promise.resolve(),
    remove: async () => Promise.resolve(),
  };
  return { ports: { ...realPorts, exec, fs }, builds: () => builds };
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

afterAll(cleanupProjects);

describe('bench bundle', () => {
  it('[bench-bundle] gzip and brotli sizes equal node:zlib', () => {
    const sample = bytes(RAW_TEXT);
    expect(gzipSize(sample)).toBe(gzipSync(sample, { level: 9 }).length);
    expect(brotliSize(sample)).toBe(
      brotliCompressSync(sample, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).length,
    );
    const empty = new Uint8Array(0);
    expect(gzipSize(empty)).toBe(gzipSync(empty, { level: 9 }).length);
  });

  it('[bench-bundle] a project that already minifies is built once', async () => {
    const f = fake({ config: 'export default { output: { minify: true } };', outputs: [MIN_TEXT] });
    const sizes = await promiseOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports));
    expect(f.builds()).toBe(1);
    const size = sizes['lambda'];
    expect(size?.raw).toBe(bytes(MIN_TEXT).length);
    expect(size?.min).toBe(size?.raw);
    expect(size?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
    expect(size?.minBrotli).toBe(brotliSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle] a project that does not minify gets a second, minified build', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT, MIN_TEXT] });
    const sizes = await promiseOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports));
    expect(f.builds()).toBe(2);
    const size = sizes['lambda'];
    expect(size?.raw).toBe(bytes(RAW_TEXT).length);
    expect(size?.min).toBe(bytes(MIN_TEXT).length);
    expect(size?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
    expect(size?.minBrotli).toBe(brotliSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle] entries come from the rslib config source.entry', async () => {
    const dir = await makeProject({
      'rslib.config.ts': "export default { source: { entry: { index: './src/index.ts' } } };\n",
    });
    const entries = await promiseOfOp(readEntries({ path: dir, gitSha: 'x' }, realPorts));
    expect(entries).toEqual({ index: './src/index.ts' });
  });

  it('[bench-bundle] without a bundler config the entry comes from package.json main', async () => {
    const withMain = await makeProject({
      'package.json': JSON.stringify({ name: 'x', main: 'dist/lambda.mjs' }),
    });
    expect(await promiseOfOp(readEntries({ path: withMain, gitSha: 'x' }, realPorts))).toEqual({
      lambda: 'src/lambda.ts',
    });
    const without = await makeProject({ 'package.json': JSON.stringify({ name: 'x' }) });
    expect(await promiseOfOp(readEntries({ path: without, gitSha: 'x' }, realPorts))).toEqual({
      index: 'src/index.ts',
    });
  });

  it('[bench-bundle] a failed build is reported as build/failed with exit 7', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT], code: 1, stderr: 'boom' });
    const error = await rejectionOf(
      promiseOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports)),
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.code).toBe('build/failed');
    expect(error instanceof BenchError && error.exitCode).toBe(7);
    expect(error instanceof Error && error.message).toContain('boom');
  });

  it('[bench-bundle] a build that leaves no output for an entry is reported as build/failed', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT], distFiles: ['other.mjs'] });
    const error = await rejectionOf(
      promiseOfOp(measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports)),
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.code).toBe('build/failed');
    expect(error instanceof Error && error.message).toContain('lambda');
  });
});
