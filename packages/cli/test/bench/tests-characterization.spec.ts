/*
Feature: characterization of the bench test reader and the assertion comparison (T-1243)
  As the maintainer refactoring the bench harness
  I want the behaviour of every runner reader and of the assertion alignment pinned
  So that splitting and simplifying the functions cannot change a result

  Background:
    Given a worktree with a package.json whose `test` script names the runner
    And the runner prints its machine-readable result through the Exec port

  Scenario: the jest and vitest shape is read
    Given a result with testResults and assertionResults, one using title instead of fullName
    When runTests runs
    Then the ids are the relative file and the name, the statuses are mapped and unknown statuses are skipped

  Scenario: the rstest shape is read with nested results
    Given a files list with results nested inside results
    When runTests runs
    Then every nested test is a case named after its file and full name

  Scenario: the mocha shape is read
    Given tests with an err object, a pending list and a passing test
    When runTests runs
    Then they are failed, skipped and passed

  Scenario: TAP subtests, directives and timings are read
    Given TAP output with an indented subtest, a SKIP directive and a duration_ms line
    When runTests runs
    Then ids join parents with " > ", the directive is skipped and the duration is kept

  Scenario: output that is no TAP, no JSON object or no JSON is an internal error
    Given a node --test run printing plain text, a JSON array, or a JSON object inside log noise
    When runTests runs
    Then the first two reject with exit code 7 and the third is read

  Scenario: a manifest that is not readable is a usage error
    Given a package.json that is not JSON
    When runTests runs
    Then it rejects with a BenchError of exit code 2

  Scenario: absolute file names are made relative to the side and its real path
    Given file names under the side path
    When runTests runs
    Then the ids use forward-slash relative paths

  Scenario: the status difference is reported with both statuses
    Given a test that passes before and fails after
    When the runs are compared
    Then one status difference with before and after is listed

  Scenario: assertions are paired around gaps
    Given several assertions added, removed and changed between anchors that are the same
    When assertions are compared
    Then the changed ones are listed pairwise in order and the anchors are not listed

  Scenario: Effect calls inside an assertion are masked
    Given an assertion with two Effect calls, one from an imported name
    When only the masked parts differ
    Then the change is allowed; when text between them differs it is changed

  Scenario: a file present on one side only is compared against nothing
    Given a test file only on the after side
    When assertions are compared
    Then each assertion is a change with an empty before

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { assertionsUnchanged, compareTests, runTests } from '../../src/bench/tests.ts';
import type { TestRun } from '../../src/bench/tests.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { realPorts } from '../support/project.ts';

const SIDE: Worktree = { path: '/work/side', gitSha: 'aaa111' };

function portsFor(manifest: string, stdout: string): Ports {
  const fs: Fs = {
    readText: (path) =>
      path.endsWith('package.json') ? Promise.resolve(manifest) : Promise.reject(new Error('no')),
    writeText: () => Promise.resolve(),
    exists: () => Promise.resolve(true),
    list: () => Promise.resolve([]),
    rename: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  };
  const exec: Exec = {
    run: (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout, stderr: '' }),
  };
  return { ...realPorts, fs, exec };
}

const manifestOf = (script: string): string => JSON.stringify({ scripts: { test: script } });

async function read(script: string, stdout: string): Promise<TestRun> {
  return runTests(SIDE, 1, portsFor(manifestOf(script), stdout));
}

const summary = (run: TestRun): readonly (readonly [string, string, number])[] =>
  run.cases.map((c) => [c.id, c.status, c.durationMs]);

async function exitCodeOf(promise: Promise<unknown>): Promise<number | undefined> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  return error instanceof BenchError ? error.exitCode : undefined;
}

function sorted<T extends readonly unknown[]>(rows: readonly T[]): readonly T[] {
  return [...rows].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

describe('bench tests characterization', () => {
  it('[bench-tests-char] the jest and vitest shape is read', async () => {
    const out = JSON.stringify({
      testResults: [
        {
          name: '/work/side/src/a.test.ts',
          assertionResults: [
            { fullName: 'adds', status: 'passed', duration: 4 },
            { title: 'titled', status: 'fail', duration: 2 },
            { fullName: 'odd', status: 'todo' },
            'junk',
          ],
        },
        'junk',
      ],
    });
    const run = await read('vitest run', out);
    expect(sorted(summary(run))).toEqual([
      ['src/a.test.ts > adds', 'passed', 4],
      ['src/a.test.ts > odd', 'skipped', 0],
      ['src/a.test.ts > titled', 'failed', 2],
    ]);
    expect(run.runner).toBe('vitest');
    expect([run.total, run.passed, run.failed]).toEqual([3, 1, 1]);
    expect((await read('jest --ci', out)).runner).toBe('jest');
  });

  it('[bench-tests-char] the rstest shape is read with nested results', async () => {
    const out = JSON.stringify({
      files: [
        {
          testPath: 'a.spec.ts',
          results: [
            {
              name: 'outer',
              status: 'pass',
              duration: 3,
              results: [{ fullName: 'outer inner', name: 'inner', status: 'fail', duration: 1 }],
            },
            7,
          ],
        },
        null,
      ],
    });
    const run = await read('rstest run', out);
    expect(sorted(summary(run))).toEqual([
      ['a.spec.ts > outer', 'passed', 3],
      ['a.spec.ts > outer inner', 'failed', 1],
    ]);
  });

  it('[bench-tests-char] the mocha shape is read', async () => {
    const out = JSON.stringify({
      tests: [
        { file: '/work/side/t.js', fullTitle: 'bad', err: { message: 'x' }, duration: 5 },
        { file: '/work/side/t.js', fullTitle: 'later', err: {}, duration: 0 },
        { file: '/work/side/t.js', fullTitle: 'fine', duration: 1 },
        null,
      ],
      pending: [{ fullTitle: 'later' }, 'junk'],
    });
    const run = await read('mocha', out);
    expect(sorted(summary(run))).toEqual([
      ['t.js > bad', 'failed', 5],
      ['t.js > fine', 'passed', 1],
      ['t.js > later', 'skipped', 0],
    ]);
  });

  it('[bench-tests-char] TAP subtests, directives and timings are read', async () => {
    const tap = [
      'TAP version 13',
      '# Subtest: suite',
      '    ok 1 - inner',
      '      ---',
      '      duration_ms: 12.5',
      '      ...',
      '    not ok 2 - broken',
      'ok 1 - suite',
      'ok 2 - later # SKIP not yet',
      'ok 3 - todo # todo soon',
      'duration_ms: 3',
      '',
    ].join('\r\n');
    const run = await read('node --test', tap);
    // Subtests print before their parent, so their ids start with an empty parent.
    expect(summary(run)).toEqual([
      [' > broken', 'failed', 0],
      [' > inner', 'passed', 12.5],
      ['later', 'skipped', 0],
      ['suite', 'passed', 0],
      ['todo', 'skipped', 3],
    ]);
    const nested = await read('node --test', 'ok 1 - top\n    ok 1 - child\n        ok 1 - leaf\n');
    expect(nested.cases.map((c) => c.id)).toEqual(['top', 'top > child', 'top > child > leaf']);
  });

  it('[bench-tests-char] a lone duration line before any test is ignored and a plan alone is fine', async () => {
    expect((await read('node --test', 'duration_ms: 4\n1..0\n')).cases).toEqual([]);
  });

  it('[bench-tests-char] output that is no TAP, no JSON object or no JSON is an internal error', async () => {
    expect(await exitCodeOf(read('node --test', 'plain text'))).toBe(7);
    expect(await exitCodeOf(read('vitest run', '[1,2]'))).toBe(7);
    expect(await exitCodeOf(read('vitest run', 'no braces'))).toBe(7);
    expect(await exitCodeOf(read('vitest run', '} before {'))).toBe(7);
    const noisy = `log line\n${JSON.stringify({ testResults: [] })}\ntrailing`;
    expect((await read('vitest run', noisy)).total).toBe(0);
  });

  it('[bench-tests-char] a manifest that is not readable is a usage error', async () => {
    expect(await exitCodeOf(runTests(SIDE, 1, portsFor('not json', '')))).toBe(2);
    expect(await exitCodeOf(runTests(SIDE, 1, portsFor('[]', '')))).toBe(2);
    expect(await exitCodeOf(runTests(SIDE, 1, portsFor('{"scripts":{"test":4}}', '')))).toBe(2);
  });

  it('[bench-tests-char] the runner is found behind env assignments, paths and chained commands', async () => {
    const out = JSON.stringify({ testResults: [] });
    expect(
      (await read('CI=1 NODE_ENV=test ./node_modules/.bin/vitest run && echo', out)).runner,
    ).toBe('vitest');
    expect((await read('node --test src', 'ok 1 - a\n')).runner).toBe('node-test');
    expect(await exitCodeOf(read('node index.js', out))).toBe(2);
    expect(await exitCodeOf(read('FOO=1', out))).toBe(2);
  });

  it('[bench-tests-char] a status difference lists both statuses and a flaky run lists both sides', () => {
    const run = (status: 'passed' | 'failed', flaky: readonly string[]): TestRun => ({
      runner: 'jest',
      runs: 1,
      cases: [{ id: 'a', status, durationMs: 0 }],
      flaky,
      total: 1,
      passed: 0,
      failed: 0,
    });
    const result = compareTests(run('passed', ['z', 'b']), run('failed', ['b', 'a2']));
    expect(result).toEqual({
      equal: false,
      differences: [{ id: 'a', kind: 'status', before: 'passed', after: 'failed' }],
      flaky: ['a2', 'b', 'z'],
      exitCode: 4,
    });
  });

  it('[bench-tests-char] assertions are paired around gaps', () => {
    const before = [
      'it("t", () => {',
      '  expect(a).toBe(1);',
      '  expect(b).toBe(2);',
      '  expect(c).toBe(3);',
      '  expect(d).toBe(4);',
      '  expect(e).toBe(5);',
      '});',
    ].join('\n');
    const after = [
      'it("t", () => {',
      '  expect(a).toBe(1);',
      '  expect(x).toBe(9);',
      '  expect(c).toBe(3);',
      '  expect(y).toBe(8);',
      '  expect(z).toBe(7);',
      '  expect(e).toBe(5);',
      '  expect(w).toBe(6);',
      '});',
    ].join('\n');
    const diff = assertionsUnchanged({ 't.ts': before }, { 't.ts': after });
    expect(diff.allowed).toEqual([]);
    expect(diff.changed.map((c) => [c.before, c.after])).toEqual([
      ['expect(b).toBe(2)', 'expect(x).toBe(9)'],
      ['expect(d).toBe(4)', 'expect(y).toBe(8)'],
      ['', 'expect(z).toBe(7)'],
      ['', 'expect(w).toBe(6)'],
    ]);
  });

  it('[bench-tests-char] more assertions before than after pair the extras with nothing', () => {
    const diff = assertionsUnchanged(
      { 't.ts': 'expect(a).toBe(1);\nexpect(b).toBe(2);\nexpect(c).toBe(3);\n' },
      { 't.ts': 'expect(c).toBe(3);\n' },
    );
    expect(diff.changed.map((c) => [c.before, c.after])).toEqual([
      ['expect(a).toBe(1)', ''],
      ['expect(b).toBe(2)', ''],
    ]);
  });

  it('[bench-tests-char] Effect calls inside an assertion are masked', () => {
    const header =
      "import { Effect, Option as O } from 'effect';\nimport * as Ns from '@effect/x';\n";
    const before = `${header}expect(Effect.runSync(a) + O.getOrElse(b) + Ns.run(c)).toBe(Effect.succeed(1));\n`;
    const same = `${header}expect(a + b + c).toBe(1);\n`;
    const edited = `${header}expect(a - b + c).toBe(1);\n`;
    const loose = `${header}expect(1 + a + b + c).toBe(1);\n`;
    const files = (text: string): Record<string, string> => ({ 't.ts': text });
    expect(assertionsUnchanged(files(before), files(same)).unchanged).toBe(true);
    expect(assertionsUnchanged(files(before), files(same)).allowed).toHaveLength(1);
    expect(assertionsUnchanged(files(before), files(edited)).unchanged).toBe(false);
    expect(assertionsUnchanged(files(before), files(loose)).unchanged).toBe(true);
    expect(
      assertionsUnchanged(files(before), files(`${header}expect(a).toBe(1);\n`)).unchanged,
    ).toBe(false);
  });

  it('[bench-tests-char] only calls on a property chain of an Effect name are masked; chains are one assertion', () => {
    const before = 'expect(foo(Effect)).resolves.toBe(1);\nexpect(Effect(2)).toBe(Other.run(1));\n';
    const after = 'expect(foo(Effect)).resolves.toBe(2);\nexpect(Effect(2)).toBe(Other.run(2));\n';
    const diff = assertionsUnchanged({ 't.ts': before }, { 't.ts': after });
    expect(diff.allowed).toEqual([]);
    expect(diff.changed).toHaveLength(2);
  });

  it('[bench-tests-char] a file present on one side only is compared against nothing', () => {
    const diff = assertionsUnchanged({}, { 'new.test.ts': 'expect(a).toBe(1);\n' });
    expect(diff).toEqual({
      unchanged: false,
      changed: [{ file: 'new.test.ts', before: '', after: 'expect(a).toBe(1)' }],
      allowed: [],
    });
  });
});
