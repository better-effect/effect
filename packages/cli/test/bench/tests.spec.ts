/*
Feature: test equality in the before/after harness (HM-01)
  As someone who migrated a project and must show that nothing broke
  I want the project's own tests run three times on each side and compared
  So that the same tests pass or fail, flaky ones are named, and no assertion was weakened to get there

  Background:
    Given a worktree with a package.json whose `test` script names the runner
    And the runner is started through the Exec port and prints a machine-readable result (JSON, or TAP for node --test)
    And a test id is the file and the full test name

  Scenario: the same ids and statuses on both sides are equal
    Given three runs per side with identical results
    When the sides are compared
    Then there is no difference, equal is true and the exit code is 0

  Scenario: the suite runs as many times as asked, in the worktree
    When runTests runs with 3 runs
    Then Exec was called 3 times with the worktree as the working directory
    And the run reports the runner, 3 runs, and the totals of passed and failed tests

  Scenario: a test that failed before and passes after is a difference
    Given one test failing on the before side and passing on the after side
    When the sides are compared
    Then the difference names the test with both statuses, equal is false and the exit code is 4

  Scenario: a missing or an added test id is a difference
    Given a test only on the before side and another only on the after side
    When the sides are compared
    Then one difference is "missing" and one is "added"

  Scenario: a test whose status changes between runs is flaky, excluded and listed
    Given a test that passes in two runs and fails in one
    When runTests runs
    Then the test is in flaky and not in cases
    And comparing against a side where it always passes shows no difference and lists it as flaky

  Scenario: node --test output (TAP) is read
    Given a package.json test script "node --test" and TAP output with one ok and one not ok line
    When runTests runs
    Then the runner is node-test and the two tests have the statuses passed and failed

  Scenario: an unknown runner is a usage error
    Given a package.json test script "echo no tests"
    When runTests runs
    Then it rejects with a BenchError of exit code 2 whose message names the script
    And Exec was not called

  Scenario: a missing package.json or test script is a usage error
    Given a worktree without a test script
    When runTests runs
    Then it rejects with a BenchError of exit code 2

  Scenario: output that cannot be read is an internal error
    Given a runner that prints text that is not the expected format
    When runTests runs
    Then it rejects with a BenchError of exit code 7

  Scenario: identical assertions are unchanged
    Given the same test file on both sides
    When assertions are compared
    Then unchanged is true and nothing is listed

  Scenario: a changed matcher is an assertion difference
    Given `expect(a).toBe(1)` before and `expect(a).toEqual(1)` after
    When assertions are compared
    Then unchanged is false and the change is listed with the file and both texts

  Scenario: a removed or added assertion is an assertion difference
    Given a test file that lost one `expect` call
    When assertions are compared
    Then unchanged is false

  Scenario: an assert-style call that changed is a difference
    Given `assert.equal(a, 1)` before and `assert.ok(a)` after
    When assertions are compared
    Then unchanged is false

  Scenario: a subject that changed only where an Effect call was is allowed and listed
    Given `expect(Effect.runSync(load())).toBe(2)` before and `expect(load()).toBe(2)` after
    When assertions are compared
    Then unchanged is true, the change is in allowed and changed is empty

Unit tests are generated from this BDD description.
*/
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
    expect(comparison.differences).toEqual([]);
    expect(comparison.equal).toBe(true);
    expect(comparison.exitCode).toBe(0);
  });

  it('[bench-tests] the suite runs as many times as asked, in the worktree', async () => {
    const { ports, cwds } = scripted('vitest run', [GOOD]);
    const run = await runTests(SIDE, 3, ports);
    expect(cwds).toEqual([SIDE.path, SIDE.path, SIDE.path]);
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
    expect(comparison.differences.map((d) => d.kind).sort()).toEqual(['added', 'missing']);
    expect(comparison.exitCode).toBe(4);
  });

  it('[bench-tests] a test whose status changes between runs is flaky, excluded and listed', async () => {
    const flaky = await runTests(SIDE, 3, scripted('vitest run', [GOOD, FLIPPING, GOOD]).ports);
    expect(flaky.flaky).toHaveLength(1);
    expect(flaky.flaky[0]).toContain('subtracts');
    expect(ids(flaky).some((id) => id.includes('subtracts'))).toBe(false);
    const stable = await runTests(SIDE, 3, scripted('vitest run', [GOOD]).ports);
    const comparison = compareTests(flaky, stable);
    expect(comparison.differences).toEqual([]);
    expect(comparison.equal).toBe(true);
    expect(comparison.flaky).toEqual(flaky.flaky);
  });

  it('[bench-tests] node --test output (TAP) is read', async () => {
    const tap = ['TAP version 13', 'ok 1 - adds', 'not ok 2 - subtracts', '1..2', ''].join('\n');
    const run = await runTests(SIDE, 1, scripted('node --test', [tap]).ports);
    expect(run.runner).toBe('node-test');
    const statuses = run.cases.map((c) => [c.id.includes('adds') ? 'adds' : 'subtracts', c.status]);
    expect(statuses.sort()).toEqual([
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
    expect(cwds).toEqual([]);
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
    expect(diff).toEqual({ unchanged: true, changed: [], allowed: [] });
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
    expect(diff.changed).toEqual([]);
    expect(diff.allowed).toEqual([
      {
        file: 'a.test.ts',
        before: 'expect(Effect.runSync(load())).toBe(2)',
        after: 'expect(load()).toBe(2)',
      },
    ]);
  });
});
