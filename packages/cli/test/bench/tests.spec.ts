import { describe, expect, it } from '@rstest/core';
import { assertionsUnchanged, compareTests, runTests } from '../../src/bench/tests.ts';
import type { TestRun } from '../../src/bench/tests.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { realPorts } from '../support/project.ts';

const SIDE: Worktree = { path: '/work/before', gitSha: 'aaa111' };

/** A Fs that serves one package.json (or none). */
function fsWithPackage(testScript: string | undefined): Fs {
  const text = JSON.stringify(
    testScript === undefined ? { name: 'x' } : { name: 'x', scripts: { test: testScript } },
  );
  return {
    readText: (path) =>
      path.endsWith('package.json')
        ? Promise.resolve(text)
        : Promise.reject(new Error(`missing: ${path}`)),
    writeText: () => Promise.resolve(),
    exists: (path) => Promise.resolve(path.endsWith('package.json')),
    list: () => Promise.resolve([]),
    rename: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  };
}

/** Ports whose Exec plays one scripted stdout per call (the last repeats) and records cwd values. */
function scripted(
  testScript: string | undefined,
  outputs: readonly string[],
): { ports: Ports; cwds: string[] } {
  const cwds: string[] = [];
  const exec: Exec = {
    run: (_command, _args, cwd): Promise<ExecResult> => {
      cwds.push(cwd);
      const stdout = outputs[Math.min(cwds.length - 1, outputs.length - 1)] ?? '';
      return Promise.resolve({ code: 0, stdout, stderr: '' });
    },
  };
  return { ports: { ...realPorts, fs: fsWithPackage(testScript), exec }, cwds };
}

/** JSON result in the jest/vitest shape: file to test name to status. */
function jsonResult(files: Readonly<Record<string, Readonly<Record<string, string>>>>): string {
  return JSON.stringify({
    testResults: Object.entries(files).map(([name, tests]) => ({
      name,
      assertionResults: Object.entries(tests).map(([fullName, status]) => ({
        fullName,
        status,
        duration: 1,
      })),
    })),
  });
}

const GOOD = jsonResult({ 'a.test.ts': { adds: 'passed', subtracts: 'passed' } });
const FLIPPING = jsonResult({ 'a.test.ts': { adds: 'passed', subtracts: 'failed' } });

function ids(run: TestRun): readonly string[] {
  return run.cases.map((c) => c.id);
}

describe('bench tests', () => {
  it('[bench-tests] the same ids and statuses on both sides are equal', async () => {
    const before = await runTests(SIDE, 3, scripted('vitest run', [GOOD]).ports);
    const after = await runTests(SIDE, 3, scripted('vitest run', [GOOD]).ports);
    const comparison = compareTests(before, after);
    expect(comparison.differences).toStrictEqual([]);
    expect(comparison.equal).toBe(true);
    expect(comparison.exitCode).toBe(0);
  });

  it('[bench-tests] the suite runs as many times as asked, in the worktree', async () => {
    const { ports, cwds } = scripted('vitest run', [GOOD]);
    const run = await runTests(SIDE, 3, ports);
    expect(cwds).toStrictEqual([SIDE.path, SIDE.path, SIDE.path]);
    expect(run.runner).toBe('vitest');
    expect(run.runs).toBe(3);
    expect(run.total).toBe(2);
    expect(run.passed).toBe(2);
    expect(run.failed).toBe(0);
  });

  it('[bench-tests] a test that failed before and passes after is a difference', async () => {
    const before = await runTests(SIDE, 1, scripted('vitest run', [FLIPPING]).ports);
    const after = await runTests(SIDE, 1, scripted('vitest run', [GOOD]).ports);
    const comparison = compareTests(before, after);
    expect(comparison.equal).toBe(false);
    expect(comparison.exitCode).toBe(4);
    expect(comparison.differences).toHaveLength(1);
    expect(comparison.differences[0]).toMatchObject({
      kind: 'status',
      before: 'failed',
      after: 'passed',
    });
    expect(comparison.differences[0]?.id).toContain('subtracts');
  });

  it('[bench-tests] a missing or an added test id is a difference', async () => {
    const before = await runTests(
      SIDE,
      1,
      scripted('vitest run', [jsonResult({ 'a.test.ts': { adds: 'passed', gone: 'passed' } })])
        .ports,
    );
    const after = await runTests(
      SIDE,
      1,
      scripted('vitest run', [jsonResult({ 'a.test.ts': { adds: 'passed', fresh: 'passed' } })])
        .ports,
    );
    const comparison = compareTests(before, after);
    expect(comparison.differences.map((d) => d.kind).sort()).toStrictEqual(['added', 'missing']);
    expect(comparison.exitCode).toBe(4);
  });

  it('[bench-tests] a test whose status changes between runs is flaky, excluded and listed', async () => {
    const flaky = await runTests(SIDE, 3, scripted('vitest run', [GOOD, FLIPPING, GOOD]).ports);
    expect(flaky.flaky).toHaveLength(1);
    expect(flaky.flaky[0]).toContain('subtracts');
    expect(ids(flaky).some((id) => id.includes('subtracts'))).toBe(false);
    const stable = await runTests(SIDE, 3, scripted('vitest run', [GOOD]).ports);
    const comparison = compareTests(flaky, stable);
    expect(comparison.differences).toStrictEqual([]);
    expect(comparison.equal).toBe(true);
    expect(comparison.flaky).toStrictEqual(flaky.flaky);
  });

  it('[bench-tests] node --test output (TAP) is read', async () => {
    const tap = ['TAP version 13', 'ok 1 - adds', 'not ok 2 - subtracts', '1..2', ''].join('\n');
    const run = await runTests(SIDE, 1, scripted('node --test', [tap]).ports);
    expect(run.runner).toBe('node-test');
    const statuses = run.cases.map((c) => [c.id.includes('adds') ? 'adds' : 'subtracts', c.status]);
    expect(statuses.sort()).toStrictEqual([
      ['adds', 'passed'],
      ['subtracts', 'failed'],
    ]);
  });

  it('[bench-tests] an unknown runner is a usage error', async () => {
    const { ports, cwds } = scripted('echo no tests', [GOOD]);
    const error = await runTests(SIDE, 3, ports).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.exitCode).toBe(2);
    expect(error instanceof Error && error.message).toContain('echo no tests');
    expect(cwds).toStrictEqual([]);
  });

  it('[bench-tests] a missing package.json or test script is a usage error', async () => {
    const error = await runTests(SIDE, 1, scripted(undefined, [GOOD]).ports).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.exitCode).toBe(2);
  });

  it('[bench-tests] output that cannot be read is an internal error', async () => {
    const error = await runTests(SIDE, 1, scripted('vitest run', ['this is not json']).ports).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(BenchError);
    expect(error instanceof BenchError && error.exitCode).toBe(7);
  });

  it('[bench-tests] identical assertions are unchanged', () => {
    const file = "it('a', () => {\n  expect(add(1, 2)).toBe(3);\n});\n";
    const diff = assertionsUnchanged({ 'a.test.ts': file }, { 'a.test.ts': file });
    expect(diff).toStrictEqual({ unchanged: true, changed: [], allowed: [] });
  });

  it('[bench-tests] a changed matcher is an assertion difference', () => {
    const diff = assertionsUnchanged(
      { 'a.test.ts': "it('a', () => {\n  expect(a).toBe(1);\n});\n" },
      { 'a.test.ts': "it('a', () => {\n  expect(a).toEqual(1);\n});\n" },
    );
    expect(diff.unchanged).toBe(false);
    expect(diff.changed).toHaveLength(1);
    expect(diff.changed[0]).toMatchObject({
      file: 'a.test.ts',
      before: 'expect(a).toBe(1)',
      after: 'expect(a).toEqual(1)',
    });
  });

  it('[bench-tests] a removed or added assertion is an assertion difference', () => {
    const before = "it('a', () => {\n  expect(a).toBe(1);\n  expect(b).toBe(2);\n});\n";
    const after = "it('a', () => {\n  expect(a).toBe(1);\n});\n";
    expect(assertionsUnchanged({ 'a.test.ts': before }, { 'a.test.ts': after }).unchanged).toBe(
      false,
    );
    expect(assertionsUnchanged({ 'a.test.ts': after }, { 'a.test.ts': before }).unchanged).toBe(
      false,
    );
  });

  it('[bench-tests] an assert-style call that changed is a difference', () => {
    const diff = assertionsUnchanged(
      { 'a.test.ts': "it('a', () => {\n  assert.equal(a, 1);\n});\n" },
      { 'a.test.ts': "it('a', () => {\n  assert.ok(a);\n});\n" },
    );
    expect(diff.unchanged).toBe(false);
    expect(diff.changed).toHaveLength(1);
  });

  it('[bench-tests] a subject that changed only where an Effect call was is allowed and listed', () => {
    const diff = assertionsUnchanged(
      { 'a.test.ts': "it('a', () => {\n  expect(Effect.runSync(load())).toBe(2);\n});\n" },
      { 'a.test.ts': "it('a', () => {\n  expect(load()).toBe(2);\n});\n" },
    );
    expect(diff.unchanged).toBe(true);
    expect(diff.changed).toStrictEqual([]);
    expect(diff.allowed).toStrictEqual([
      {
        file: 'a.test.ts',
        before: 'expect(Effect.runSync(load())).toBe(2)',
        after: 'expect(load()).toBe(2)',
      },
    ]);
  });
});
