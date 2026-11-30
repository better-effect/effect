/*
Feature: jscpd duplicate-code gate on packages/<name>/src (T-1143, G8 EA-03, DL-42; .jscpd.json, tools/project.json)
  As a maintainer who gates on `pnpm nx run tools:jscpd`
  I want copy-pasted blocks in package sources to fail the gate
  So that new duplication is refactored instead of merged (refactor first, no allow-list: D-H7-06)

  The thresholds come from lint plan §2.2 step 5a: a clone is at least 50 tokens and 5 lines; tests, specs and
  generated files are not scanned. The gate fails when the duplicated-lines share is over `threshold`. The
  threshold is the measured share at f88d5b0 (2.03 %, 83 clones) rounded up to 2.05; follow-up tasks
  T-1290…T-1293 remove the clones and lower it to 0. It may only go down.

  Scenario: the config pins the step 5a thresholds and the package-source scope (valid)
    Given .jscpd.json
    Then minTokens is 50, minLines is 5, the format is typescript, path is packages and the pattern keeps only TypeScript files under each package src folder
    And tests, specs, declaration files and generated files are ignored
    And there is no baseline or allow-list key, and the threshold is a number between 0 and 2.05
  Scenario: tools:jscpd runs the pinned binary with that config and caches on its inputs (valid)
    Given tools/project.json and pnpm-workspace.yaml
    Then the jscpd target runs `jscpd --config .jscpd.json`, is cacheable and hashes the config, the package sources and the lockfile
    And the catalog pins jscpd to the exact version 5.4.3
  Scenario: duplicates only inside test folders and spec files pass (valid)
    Given a package whose src has no clone and whose test folder and spec file repeat one block
    When jscpd runs with the repo config
    Then it exits 0
  Scenario: a duplicated block in package sources fails the gate (invalid)
    Given a package whose src repeats one 12-line block in two files
    When jscpd runs with the repo config
    Then it exits non-zero and reports the share as over the threshold
  Scenario: a missing scan path fails instead of passing silently (exceptional)
    Given the repo config in a folder without packages
    When jscpd runs
    Then it exits non-zero and names the missing path

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const JSCPD_BIN = path.join(REPO_ROOT, 'node_modules/.bin/jscpd');
const CONFIG_PATH = path.join(REPO_ROOT, '.jscpd.json');
const MAX_THRESHOLD = 2.05;

type Json = Readonly<Record<string, unknown>>;

interface RunResult {
  readonly status: number | null;
  readonly output: string;
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(file: string): Json {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${file} is not a JSON object`);
  return parsed;
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function repeatedBlock(): string {
  return Array.from({ length: 12 }, (_, index) => {
    const n = String(index);
    return `export function step${n}(count: number, label: string): string { return label.repeat(count + ${n}) + String(count * ${n}); }`;
  }).join('\n');
}

const workspaces: string[] = [];

function workspace(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'jscpd-gate-'));
  workspaces.push(root);
  writeFileSync(path.join(root, '.jscpd.json'), readFileSync(CONFIG_PATH, 'utf8'));
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${content}\n`);
  }
  return root;
}

function runJscpd(cwd: string): RunResult {
  const result = spawnSync(JSCPD_BIN, ['--config', '.jscpd.json', '--silent'], {
    cwd,
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

afterEach(() => {
  for (const root of workspaces.splice(0)) rmSync(root, { recursive: true, force: true });
});

const config = readJson(CONFIG_PATH);
const target = field(
  field(readJson(path.join(REPO_ROOT, 'tools/project.json')), 'targets'),
  'jscpd',
);

describe('[jscpd-gate] config and target', () => {
  it('[jscpd-gate] the config pins the step 5a thresholds and the package-source scope', () => {
    expect(config['minTokens']).toBe(50);
    expect(config['minLines']).toBe(5);
    expect(config['format']).toEqual(['typescript']);
    expect(config['path']).toEqual(['packages']);
    expect(config['pattern']).toBe('*/src/**/*.ts');
    expect(config['ignore']).toEqual(
      expect.arrayContaining(['**/test/**', '**/*.spec.ts', '**/*.d.ts', '**/*.generated.ts']),
    );
    expect(Object.keys(config).filter((key) => /baseline|allow/i.test(key))).toEqual([]);
    const threshold = config['threshold'];
    expect(typeof threshold).toBe('number');
    expect(Number(threshold)).toBeGreaterThanOrEqual(0);
    expect(Number(threshold)).toBeLessThanOrEqual(MAX_THRESHOLD);
  });

  it('[jscpd-gate] tools:jscpd runs the pinned binary with that config and caches on its inputs', () => {
    expect(field(field(target, 'options'), 'command')).toBe('jscpd --config .jscpd.json');
    expect(field(target, 'cache')).toBe(true);
    expect(field(target, 'inputs')).toEqual(
      expect.arrayContaining([
        '{workspaceRoot}/.jscpd.json',
        '{workspaceRoot}/packages/*/src/**/*',
        '{workspaceRoot}/pnpm-lock.yaml',
      ]),
    );
    const workspaceYaml = readFileSync(path.join(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8');
    expect(workspaceYaml).toMatch(/^ {2}jscpd: 5\.4\.3$/m);
  });
});

describe('[jscpd-gate] behaviour on fixtures', () => {
  it('[jscpd-gate] duplicates only inside test folders and spec files pass', () => {
    const block = repeatedBlock();
    const root = workspace({
      'packages/demo/src/index.ts': 'export const answer = 42;',
      'packages/demo/test/one.ts': block,
      'packages/demo/test/two.ts': block,
      'packages/demo/src/index.spec.ts': block,
    });
    expect(runJscpd(root).status).toBe(0);
  });

  it('[jscpd-gate] a duplicated block in package sources fails the gate', () => {
    const block = repeatedBlock();
    const root = workspace({
      'packages/demo/src/one.ts': block,
      'packages/demo/src/two.ts': `export const marker = 1;\n${block}`,
    });
    const result = runJscpd(root);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('over threshold');
  });

  it('[jscpd-gate] a missing scan path fails instead of passing silently', () => {
    const result = runJscpd(workspace({}));
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('path does not exist');
  });
});
