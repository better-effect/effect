/*
Feature: Tests are frozen after the RED commit
  A GREEN task may change implementation files only. The guard compares the repository
  against the RED commit and fails when any frozen path changed.
  Frozen paths: anything under a "test/" or "fixtures/" or "fixture/" or "__snapshots__/" folder,
  any "*.spec.ts", any "*.feature.md", and everything under "tools/lint-fixtures/".

  Scenario: [FT-01] nothing changed since the RED commit
    Given a git repository whose HEAD is the RED commit and a clean working tree
    When the guard runs with the RED sha
    Then it exits 0 and prints "frozen paths unchanged"

  Scenario: [FT-02] only implementation files changed
    Given "src/a.ts" was modified and committed after the RED commit
    When the guard runs with the RED sha
    Then it exits 0

  Scenario: [FT-03] a spec file was modified in the working tree
    Given "test/a.spec.ts" was edited but not committed
    When the guard runs with the RED sha
    Then it exits 1 and lists "test/a.spec.ts"

  Scenario: [FT-04] a new untracked test file appeared
    Given an untracked file "pkg/test/new.spec.ts"
    When the guard runs with the RED sha
    Then it exits 1 and lists "pkg/test/new.spec.ts"

  Scenario: [FT-05] a fixture was deleted in a later commit
    Given "tools/lint-fixtures/clean/x.ts" was deleted and committed after the RED commit
    When the guard runs with the RED sha and the "--committed" flag
    Then it exits 1 and lists "tools/lint-fixtures/clean/x.ts"

  Scenario: [FT-06] committed-only mode ignores the working tree
    Given "test/a.spec.ts" was edited but not committed
    When the guard runs with the RED sha and "--committed"
    Then it exits 0

  Scenario: [FT-07] ignored feature files are checked through a recorded manifest
    Given "ai-plans/bdd/core/op.feature.md" exists and is git-ignored
    And the guard ran with the RED sha and "--record"
    When the feature file is edited and the guard runs with the RED sha
    Then it exits 1 and lists "ai-plans/bdd/core/op.feature.md"

  Scenario: [FT-08] unchanged feature files pass the manifest check
    Given a manifest recorded for the RED sha and no feature edits
    When the guard runs with the RED sha
    Then it exits 0

  Scenario: [FT-09] missing manifest is a warning, not a failure
    Given no manifest exists for the RED sha
    When the guard runs with the RED sha
    Then it exits 0 and prints a warning containing "no BDD manifest"

  Scenario: [FT-10] the sha argument is required
    When the guard runs with no arguments
    Then it exits 2 and prints usage

  Scenario: [FT-11] an unknown sha is rejected
    When the guard runs with "deadbeef"
    Then it exits 2 and prints "unknown commit"

  Scenario: [FT-12] running outside a git repository is rejected
    Given a temporary folder that is not a git repository
    When the guard runs with any sha
    Then it exits 2

  Scenario: [FT-13] path classification
    Then "packages/core/test/op.spec.ts", "packages/core/test/helpers.ts", "x/fixtures/a.json", "a.feature.md", "tools/lint-fixtures/clean/a.ts" are frozen
    And "packages/core/src/op.ts", "packages/core/src/testing.ts", "tools/scripts/x.ts" are not frozen

Unit tests are generated from this BDD description.
*/

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { isFrozenPath, main } from '../check-tests-frozen.ts';

interface Repo {
  readonly dir: string;
  readonly redSha: string;
}

interface Output {
  readonly code: number;
  readonly text: string;
}

const tempDirs: string[] = [];
let logged: string[] = [];

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();
}

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function makeRepo(): Repo {
  const dir = mkdtempSync(path.join(tmpdir(), 'frozen-'));
  tempDirs.push(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@example.invalid']);
  git(dir, ['config', 'user.name', 't']);
  write(dir, '.gitignore', 'ai-plans/\n');
  write(dir, 'src/a.ts', 'export const a = 1;\n');
  write(dir, 'test/a.spec.ts', 'export const t = 1;\n');
  write(dir, 'tools/lint-fixtures/clean/x.ts', 'export const x = 1;\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'red']);
  return { dir, redSha: git(dir, ['rev-parse', 'HEAD']) };
}

function commitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', message]);
}

async function run(args: readonly string[], cwd: string): Promise<Output> {
  logged = [];
  const code = await main(args, cwd);
  return { code, text: logged.join('\n') };
}

beforeEach(() => {
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-tests-frozen', () => {
  it('[FT-01] nothing changed since the RED commit', async () => {
    const { dir, redSha } = makeRepo();
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
    expect(result.text).toContain('frozen paths unchanged');
  });

  it('[FT-02] only implementation files changed', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'src/a.ts', 'export const a = 2;\n');
    commitAll(dir, 'green');
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
  });

  it('[FT-03] a spec file was modified in the working tree', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'test/a.spec.ts', 'export const t = 2;\n');
    const result = await run([redSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain('test/a.spec.ts');
  });

  it('[FT-04] a new untracked test file appeared', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'pkg/test/new.spec.ts', 'export const n = 1;\n');
    const result = await run([redSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain('pkg/test/new.spec.ts');
  });

  it('[FT-05] a fixture was deleted in a later commit', async () => {
    const { dir, redSha } = makeRepo();
    rmSync(path.join(dir, 'tools/lint-fixtures/clean/x.ts'));
    commitAll(dir, 'delete fixture');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain('tools/lint-fixtures/clean/x.ts');
  });

  it('[FT-06] committed-only mode ignores the working tree', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'test/a.spec.ts', 'export const t = 2;\n');
    const result = await run([redSha, '--committed'], dir);
    expect(result.code).toBe(0);
  });

  it('[FT-07] ignored feature files are checked through a recorded manifest', async () => {
    const { dir, redSha } = makeRepo();
    const feature = 'ai-plans/bdd/core/op.feature.md';
    write(dir, feature, 'Feature: op\n');
    const recorded = await run([redSha, '--record'], dir);
    expect(recorded.code).toBe(0);
    write(dir, feature, 'Feature: op changed\n');
    const result = await run([redSha], dir);
    expect(result.code).toBe(1);
    expect(result.text).toContain(feature);
  });

  it('[FT-08] unchanged feature files pass the manifest check', async () => {
    const { dir, redSha } = makeRepo();
    write(dir, 'ai-plans/bdd/core/op.feature.md', 'Feature: op\n');
    await run([redSha, '--record'], dir);
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
  });

  it('[FT-09] missing manifest is a warning, not a failure', async () => {
    const { dir, redSha } = makeRepo();
    const result = await run([redSha], dir);
    expect(result.code).toBe(0);
    expect(result.text).toContain('no BDD manifest');
  });

  it('[FT-10] the sha argument is required', async () => {
    const { dir } = makeRepo();
    const result = await run([], dir);
    expect(result.code).toBe(2);
    expect(result.text.toLowerCase()).toContain('usage');
  });

  it('[FT-11] an unknown sha is rejected', async () => {
    const { dir } = makeRepo();
    const result = await run(['deadbeef'], dir);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown commit');
  });

  it('[FT-12] running outside a git repository is rejected', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'frozen-nogit-'));
    tempDirs.push(dir);
    const result = await run(['abc'], dir);
    expect(result.code).toBe(2);
  });

  it('[FT-13] path classification', () => {
    const frozen = [
      'packages/core/test/op.spec.ts',
      'packages/core/test/helpers.ts',
      'x/fixtures/a.json',
      'a.feature.md',
      'tools/lint-fixtures/clean/a.ts',
    ];
    const free = ['packages/core/src/op.ts', 'packages/core/src/testing.ts', 'tools/scripts/x.ts'];
    for (const file of frozen) {
      expect(isFrozenPath(file), file).toBe(true);
    }
    for (const file of free) {
      expect(isFrozenPath(file), file).toBe(false);
    }
  });
});
