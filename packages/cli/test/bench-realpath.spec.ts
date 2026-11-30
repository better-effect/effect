/*
Feature: bench names tests the same on both sides when the temp directory is a symlink
  As a developer on macOS, where the temp directory is a symlink to another path
  I want the before and after sides to report test ids relative to their project
  So that two identical test suites compare as equal and bench does not exit 4

  Background:
    Given the test runner reports each test file by its resolved (real) path
    And a test id is the file relative to the side root, then " > " and the test name

  @T-1280
  Scenario: a file reported through a symlinked root is relative to the root
    Given the side root "/var/x" resolves to "/private/var/x"
    And the runner reports the file "/private/var/x/test/a.test.ts"
    When the tests run
    Then the id is "test/a.test.ts > adds"

  @T-1280
  Scenario: a file reported under the plain root is still relative to the root
    Given the side root "/var/x" resolves to "/private/var/x"
    And the runner reports the file "/var/x/test/a.test.ts"
    When the tests run
    Then the id is "test/a.test.ts > adds"

  @T-1280
  Scenario: a file outside the root keeps its absolute path
    Given the side root "/var/x" resolves to "/private/var/x"
    And the runner reports the file "/elsewhere/test/a.test.ts"
    When the tests run
    Then the id is "/elsewhere/test/a.test.ts > adds"

  @T-1280
  Scenario: a root that cannot be resolved falls back to the plain prefix check
    Given resolving the side root fails
    And the runner reports the files "/var/x/test/a.test.ts" and "/private/var/x/test/b.test.ts"
    When the tests run
    Then the first id is "test/a.test.ts > adds"
    And the second id stays absolute

  @T-1280
  Scenario: the before worktree is created under the resolved temp directory
    Given the temp directory resolves to "/real-tmp"
    When the before worktree is added
    Then git worktree add gets a directory under "/real-tmp"

  @T-1280
  Scenario: an unresolvable temp directory falls back to the plain temp directory
    Given resolving the temp directory fails
    When the before worktree is added
    Then git worktree add gets a directory under the plain temp directory

Unit tests are generated from this BDD description.
*/
import { tmpdir } from 'node:os';
import { describe, expect, it } from '@rstest/core';
import { runTests } from '../src/bench/tests.ts';
import type { Worktree } from '../src/bench/types.ts';
import type { Exec, Fs, Ports } from '../src/ports.ts';
import { addBeforeWorktree } from '../src/worktree.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { realPorts } from './support/project.ts';

const SIDE: Worktree = { path: '/var/x', gitSha: 'aaa111' };

/** Resolves like macOS: `/var` is a symlink to `/private/var`. */
const macResolve = (path: string): Promise<string> =>
  Promise.resolve(path.startsWith('/var') ? `/private${path}` : path);

function portsReporting(files: readonly string[], realpath: Fs['realpath']): Ports {
  const stdout = JSON.stringify({
    testResults: files.map((name) => ({
      name,
      assertionResults: [{ fullName: 'adds', status: 'passed', duration: 1 }],
    })),
  });
  const fs: Fs = {
    ...realPorts.fs,
    readText: () => Promise.resolve(JSON.stringify({ scripts: { test: 'vitest run' } })),
    realpath,
  };
  const exec: Exec = { run: () => Promise.resolve({ code: 0, stdout, stderr: '' }) };
  return { ...realPorts, fs, exec };
}

async function idsOf(files: readonly string[], realpath: Fs['realpath']): Promise<string[]> {
  const run = await runTests(SIDE, 1, portsReporting(files, realpath));
  return run.cases.map((c) => c.id);
}

const addedRoot = (args: readonly string[]): string => args[args.indexOf('--detach') + 1] ?? '';

describe('bench test ids under a symlinked temp directory', () => {
  it('[bench-tmpdir-realpath] a file reported through a symlinked root is relative to the root', async () => {
    expect(await idsOf(['/private/var/x/test/a.test.ts'], macResolve)).toEqual([
      'test/a.test.ts > adds',
    ]);
  });

  it('[bench-tmpdir-realpath] a file reported under the plain root is still relative to the root', async () => {
    expect(await idsOf(['/var/x/test/a.test.ts'], macResolve)).toEqual(['test/a.test.ts > adds']);
  });

  it('[bench-tmpdir-realpath] a file outside the root keeps its absolute path', async () => {
    expect(await idsOf(['/elsewhere/test/a.test.ts'], macResolve)).toEqual([
      '/elsewhere/test/a.test.ts > adds',
    ]);
  });

  it('[bench-tmpdir-realpath] a root that cannot be resolved falls back to the plain prefix check', async () => {
    const ids = await idsOf(['/var/x/test/a.test.ts', '/private/var/x/test/b.test.ts'], () =>
      Promise.reject(new Error('ENOENT')),
    );
    expect(ids).toEqual(['/private/var/x/test/b.test.ts > adds', 'test/a.test.ts > adds']);
  });

  it('[bench-tmpdir-realpath] the before worktree is created under the resolved temp directory', async () => {
    const w = fakeWorld();
    const fs: Fs = {
      ...w.ports.fs,
      realpath: (path) => Promise.resolve(path === tmpdir() ? '/real-tmp' : path),
    };
    const before = await addBeforeWorktree('/repo', { ...w.ports, fs });
    const add = w.execCalls.find((c) => c.args.includes('worktree') && c.args.includes('add'));
    expect(addedRoot(add?.args ?? []).startsWith('/real-tmp/be-before-')).toBe(true);
    expect(before.root.startsWith('/real-tmp/be-before-')).toBe(true);
  });

  it('[bench-tmpdir-realpath] an unresolvable temp directory falls back to the plain temp directory', async () => {
    const w = fakeWorld();
    const fs: Fs = { ...w.ports.fs, realpath: () => Promise.reject(new Error('EACCES')) };
    const before = await addBeforeWorktree('/repo', { ...w.ports, fs });
    expect(before.root.startsWith(`${tmpdir()}/be-before-`)).toBe(true);
  });
});
