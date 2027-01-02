import { describe, expect, it } from '@rstest/core';
import { rejectionOf } from '../../../kernel/test/support/thrown-by.ts';
import { assertionsUnchanged, compareTests, runTests } from '../../src/bench/tests.ts';
import type { TestRun } from '../../src/bench/tests.ts';
import { BenchError } from '../../src/bench/types.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Fs, Ports } from '../../src/ports.ts';
import { realPorts } from '../support/project.ts';
import { valueOfOp } from '../support/op-value.ts';

const SIDE: Worktree = { path: '/work/side', gitSha: 'aaa111' };

function portsFor(manifest: string, stdout: string): Ports {
  const fs: Fs = {
    readText: async (path) =>
      path.endsWith('package.json') ? Promise.resolve(manifest) : Promise.reject(new Error('no')),
    writeText: async () => Promise.resolve(),
    exists: async () => Promise.resolve(true),
    list: async () => Promise.resolve([]),
    rename: async () => Promise.resolve(),
    remove: async () => Promise.resolve(),
  };
  const exec: Exec = {
    run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout, stderr: '' }),
  };
  return { ...realPorts, fs, exec };
}

const manifestOf = (script: string): string => JSON.stringify({ scripts: { test: script } });

async function read(script: string, stdout: string): Promise<TestRun> {
  return valueOfOp(runTests(SIDE, 1, portsFor(manifestOf(script), stdout)));
}

const summary = (run: TestRun): readonly (readonly [string, string, number])[] =>
  run.cases.map((c) => [c.id, c.status, c.duration]);

async function failureCodeOf(promise: Promise<unknown>): Promise<BenchError['code'] | undefined> {
  const error = await rejectionOf(promise);
  return error instanceof BenchError ? error.code : undefined;
}

function sorted<T extends readonly unknown[]>(rows: readonly T[]): readonly T[] {
  return [...rows].toSorted((a, b) => String(a[0]).localeCompare(String(b[0])));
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
    expect(sorted(summary(run))).toStrictEqual([
      ['src/a.test.ts > adds', 'passed', 4],
      ['src/a.test.ts > odd', 'skipped', 0],
      ['src/a.test.ts > titled', 'failed', 2],
    ]);
    expect(run.runner).toBe('vitest');
    expect([run.total, run.passed, run.failed]).toStrictEqual([3, 1, 1]);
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
    expect(sorted(summary(run))).toStrictEqual([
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
    expect(sorted(summary(run))).toStrictEqual([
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
    expect(summary(run)).toStrictEqual([
      [' > broken', 'failed', 0],
      [' > inner', 'passed', 12.5],
      ['later', 'skipped', 0],
      ['suite', 'passed', 0],
      ['todo', 'skipped', 3],
    ]);
    const nested = await read('node --test', 'ok 1 - top\n    ok 1 - child\n        ok 1 - leaf\n');
    expect(nested.cases.map((c) => c.id)).toStrictEqual([
      'top',
      'top > child',
      'top > child > leaf',
    ]);
  });

  it('[bench-tests-char] a lone duration line before any test is ignored and a plan alone is fine', async () => {
    expect((await read('node --test', 'duration_ms: 4\n1..0\n')).cases).toStrictEqual([]);
  });

  it('[bench-tests-char] output that is no TAP, no JSON object or no JSON is output/unreadable', async () => {
    expect(await failureCodeOf(read('node --test', 'plain text'))).toBe('output/unreadable');
    expect(await failureCodeOf(read('vitest run', '[1,2]'))).toBe('output/unreadable');
    expect(await failureCodeOf(read('vitest run', 'no braces'))).toBe('output/unreadable');
    expect(await failureCodeOf(read('vitest run', '} before {'))).toBe('output/unreadable');
    const noisy = `log line\n${JSON.stringify({ testResults: [] })}\ntrailing`;
    expect((await read('vitest run', noisy)).total).toBe(0);
  });

  it('[bench-tests-char] a broken manifest is package/unreadable and a bad script is script/missing', async () => {
    expect(await failureCodeOf(valueOfOp(runTests(SIDE, 1, portsFor('not json', ''))))).toBe(
      'package/unreadable',
    );
    expect(await failureCodeOf(valueOfOp(runTests(SIDE, 1, portsFor('[]', ''))))).toBe(
      'script/missing',
    );
    expect(
      await failureCodeOf(valueOfOp(runTests(SIDE, 1, portsFor('{"scripts":{"test":4}}', '')))),
    ).toBe('script/missing');
  });

  it('[bench-tests-char] the runner is found behind env assignments, paths and chained commands', async () => {
    const out = JSON.stringify({ testResults: [] });
    expect(
      (await read('CI=1 NODE_ENV=test ./node_modules/.bin/vitest run && echo', out)).runner,
    ).toBe('vitest');
    expect((await read('node --test src', 'ok 1 - a\n')).runner).toBe('node-test');
    expect(await failureCodeOf(read('node index.js', out))).toBe('runner/unknown');
    expect(await failureCodeOf(read('FOO=1', out))).toBe('runner/unknown');
  });

  it('[bench-tests-char] a status difference lists both statuses and a flaky run lists both sides', () => {
    const run = (status: 'passed' | 'failed', flaky: readonly string[]): TestRun => ({
      runner: 'jest',
      runs: 1,
      cases: [{ id: 'a', status, duration: 0 }],
      flaky,
      total: 1,
      passed: 0,
      failed: 0,
    });
    const result = compareTests(run('passed', ['z', 'b']), run('failed', ['b', 'a2']));
    expect(result).toStrictEqual({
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
    expect(diff.allowed).toStrictEqual([]);
    expect(diff.changed.map((c) => [c.before, c.after])).toStrictEqual([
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
    expect(diff.changed.map((c) => [c.before, c.after])).toStrictEqual([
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
    expect(diff.allowed).toStrictEqual([]);
    expect(diff.changed).toHaveLength(2);
  });

  it('[bench-tests-char] a file present on one side only is compared against nothing', () => {
    const diff = assertionsUnchanged({}, { 'new.test.ts': 'expect(a).toBe(1);\n' });
    expect(diff).toStrictEqual({
      unchanged: false,
      changed: [{ file: 'new.test.ts', before: '', after: 'expect(a).toBe(1)' }],
      allowed: [],
    });
  });
});
