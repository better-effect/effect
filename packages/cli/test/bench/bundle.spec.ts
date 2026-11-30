/*
Feature: bundle size in the before/after harness (HM-02)
  As someone who must show that migrating did not grow the bundle
  I want each entry built with the project's own bundler and measured minified, gzipped and brotli-compressed
  So that after is never larger than before, and a broken build is reported as such

  Background:
    Given a worktree and an entry map of entry name to source path
    And the project is built through the Exec port as `rslib build` in the worktree
    And the output of an entry is the file in `dist/` whose name without extension is the entry name, read through the Fs port
    And the bundler config text is read through the Fs port to see whether the project minifies (`minify: true`)

  Scenario: gzip and brotli sizes equal node:zlib
    Given a known buffer
    When gzipSize and brotliSize run
    Then they equal zlib gzip level 9 and brotli quality 11 of that buffer, and an empty buffer gives the size of the empty stream

  Scenario: a project that already minifies is built once
    Given a config with `minify: true`
    When measureBundles runs
    Then Exec ran one build, raw equals min, and minGzip and minBrotli are the compressed sizes of that output

  Scenario: a project that does not minify gets a second, minified build
    Given a config without `minify: true`
    When measureBundles runs
    Then Exec ran two builds, raw is the size of the first output, min the size of the second, and the compressed sizes are of the second

  Scenario: entries come from the rslib config source.entry
    Given a worktree whose rslib.config.ts has `source.entry` with an index entry
    When readEntries runs
    Then the map holds that entry name and path

  Scenario: without a bundler config the entry comes from package.json main
    Given a worktree with `main` "dist/lambda.mjs" and no bundler config
    When readEntries runs
    Then the map is { lambda: "src/lambda.ts" }
    And without a main it is { index: "src/index.ts" }

  Scenario: a failed build is reported as build/failed with exit 7
    Given a build that exits with code 1 and prints "boom"
    When measureBundles runs
    Then it rejects with a BenchError coded "build/failed", exit code 7, whose message contains "boom"

  Scenario: a build that leaves no output for an entry is reported as build/failed
    Given a successful build whose dist has no file for the entry
    When measureBundles runs
    Then it rejects with a BenchError coded "build/failed" naming the entry

Unit tests are generated from this BDD description.
*/
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from '@rstest/core';
import { brotliSize, gzipSize, measureBundles, readEntries } from '../../src/bench/bundle.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { cleanupProjects, makeProject, realPorts } from '../support/project.ts';

const SIDE: Worktree = { path: '/w', gitSha: 'aaa111' };
const RAW_TEXT = `${'const value = computeSomething(argumentNumberOne);\n'.repeat(40)}`;
const MIN_TEXT = 'const a=b(c);'.repeat(40);

interface Fake {
  readonly ports: Ports;
  readonly builds: () => number;
}

/** Fake worktree: a bundler config text, one build output per build (the last repeats), a scripted build exit. */
function fake(options: {
  config: string;
  outputs: readonly string[];
  code?: number;
  stderr?: string;
  distFiles?: readonly string[];
}): Fake {
  let builds = 0;
  const exec: Exec = {
    run: (): Promise<ExecResult> => {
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
    readText: (path) => {
      if (path === '/w/rslib.config.ts') {
        return Promise.resolve(options.config);
      }
      if (path.startsWith('/w/dist/')) {
        return Promise.resolve(current());
      }
      return Promise.reject(new Error(`missing: ${path}`));
    },
    writeText: () => Promise.resolve(),
    exists: (path) => Promise.resolve(path === '/w/rslib.config.ts' || path === '/w/dist'),
    list: (dir) =>
      dir === '/w/dist'
        ? Promise.resolve(options.distFiles ?? ['lambda.mjs'])
        : Promise.resolve([]),
    rename: () => Promise.resolve(),
    remove: () => Promise.resolve(),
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
    const sizes = await measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports);
    expect(f.builds()).toBe(1);
    const size = sizes['lambda'];
    expect(size?.raw).toBe(bytes(MIN_TEXT).length);
    expect(size?.min).toBe(size?.raw);
    expect(size?.minGzip).toBe(gzipSize(bytes(MIN_TEXT)));
    expect(size?.minBrotli).toBe(brotliSize(bytes(MIN_TEXT)));
  });

  it('[bench-bundle] a project that does not minify gets a second, minified build', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT, MIN_TEXT] });
    const sizes = await measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports);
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
    const entries = await readEntries({ path: dir, gitSha: 'x' }, realPorts);
    expect(entries).toEqual({ index: './src/index.ts' });
  });

  it('[bench-bundle] without a bundler config the entry comes from package.json main', async () => {
    const withMain = await makeProject({
      'package.json': JSON.stringify({ name: 'x', main: 'dist/lambda.mjs' }),
    });
    expect(await readEntries({ path: withMain, gitSha: 'x' }, realPorts)).toEqual({
      lambda: 'src/lambda.ts',
    });
    const without = await makeProject({ 'package.json': JSON.stringify({ name: 'x' }) });
    expect(await readEntries({ path: without, gitSha: 'x' }, realPorts)).toEqual({
      index: 'src/index.ts',
    });
  });

  it('[bench-bundle] a failed build is reported as build/failed with exit 7', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT], code: 1, stderr: 'boom' });
    const error = await measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.code).toBe('build/failed');
    expect(error instanceof BenchError && error.exitCode).toBe(7);
    expect(error instanceof Error && error.message).toContain('boom');
  });

  it('[bench-bundle] a build that leaves no output for an entry is reported as build/failed', async () => {
    const f = fake({ config: 'export default {};', outputs: [RAW_TEXT], distFiles: ['other.mjs'] });
    const error = await measureBundles(SIDE, { lambda: 'src/index.ts' }, f.ports).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.code).toBe('build/failed');
    expect(error instanceof Error && error.message).toContain('lambda');
  });
});
