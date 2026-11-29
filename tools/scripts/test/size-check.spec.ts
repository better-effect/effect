/*
Feature: Size budget of a package entry
  The built entry is bundled with its relative imports, minified and gzipped (level 9);
  the gzip byte count must not exceed the project's budget.

  Scenario: [SZ-01] entry within budget
    Given a built entry of a few small exported functions and a budget of 3072 bytes
    When the check runs for that project
    Then it exits 0 and prints "<project>: <n> B min+gz (budget 3072 B) ok"

  Scenario: [SZ-02] entry over budget
    Given a budget of 10 bytes
    When the check runs
    Then it exits 1 and prints "over budget"

  Scenario: [SZ-03] relative imports are included, sibling packages are not
    Given the entry imports "./helper.js" and "@better-effect/core"
    When the entry is measured
    Then the minified output contains the helper code and keeps the "@better-effect/core" import

  Scenario: [SZ-04] measurement reports raw, minified and gzip sizes
    When measure() runs on an entry
    Then raw > 0, minified > 0, gzip > 0 and gzip <= minified for a file with repetition

  Scenario: [SZ-05] missing build output is an environment error
    Given the entry file does not exist
    When the check runs
    Then it exits 2 and prints "run the build first"

  Scenario: [SZ-06] unknown project is a usage error
    When the check runs for a project that has no budget
    Then it exits 2 and prints "no size budget"

  Scenario: [SZ-07] missing project argument is a usage error
    When the check runs without arguments
    Then it exits 2

  Scenario: [SZ-08] JSON output
    When the check runs with "--json"
    Then stdout is one JSON object { project, entry, raw, minified, gzip, limitBytes, ok }

Unit tests are generated from this BDD description.
*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main, measure } from '../size-check.ts';

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Workspace {
  readonly tmp: string;
  readonly budgets: string;
  readonly entry: string;
}

const HELPER_MARKER = 'helper-unique-marker-7f3a91';
const tempDirs: string[] = [];
let logged: string[] = [];

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function makeWorkspace(limitBytes: number, withEntry = true): Workspace {
  const tmp = mkdtempSync(path.join(tmpdir(), 'size-'));
  tempDirs.push(tmp);
  if (withEntry) {
    write(
      tmp,
      'dist/index.js',
      [
        "import { helper } from './helper.js';",
        "import { core } from '@better-effect/core';",
        'export const first = () => helper() + core();',
        'export const second = (value) => helper() + value;',
        '',
      ].join('\n'),
    );
    write(tmp, 'dist/helper.js', `export const helper = () => '${HELPER_MARKER}';\n`);
  }
  write(tmp, 'budgets.json', JSON.stringify({ demo: { entry: 'dist/index.js', limitBytes } }));
  return {
    tmp,
    budgets: path.join(tmp, 'budgets.json'),
    entry: path.join(tmp, 'dist/index.js'),
  };
}

function parseObject(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('expected a JSON object');
  }
  return Object.fromEntries(Object.entries(parsed));
}

async function run(
  workspace: Workspace,
  args: readonly string[] = ['demo'],
  withBudgets = true,
): Promise<Output> {
  logged = [];
  const flags = withBudgets ? ['--budgets', workspace.budgets] : [];
  const code = await main([...args, ...flags], workspace.tmp);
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

describe('size-check', () => {
  it('[SZ-01] entry within budget', async () => {
    const workspace = makeWorkspace(3072);
    const result = await run(workspace);
    expect(result.code).toBe(0);
    expect(result.text).toMatch(/demo: \d+ B min\+gz \(budget 3072 B\) ok/);
  });

  it('[SZ-02] entry over budget', async () => {
    const workspace = makeWorkspace(10);
    const result = await run(workspace);
    expect(result.code).toBe(1);
    expect(result.text).toContain('over budget');
  });

  it('[SZ-03] relative imports are included, sibling packages are not', async () => {
    const workspace = makeWorkspace(3072);
    const measured = await measure(workspace.entry);
    expect(measured.code).toContain(HELPER_MARKER);
    expect(measured.code).not.toContain("from './helper.js'");
    expect(measured.code).toContain('@better-effect/core');
  });

  it('[SZ-04] measurement reports raw, minified and gzip sizes', async () => {
    const workspace = makeWorkspace(3072);
    const repeated = Array.from(
      { length: 40 },
      (_, index) =>
        `export const value${String(index)} = 'repeated-text-repeated-text-repeated-text';`,
    ).join('\n');
    write(workspace.tmp, 'dist/repeat.js', `${repeated}\n`);
    const measured = await measure(path.join(workspace.tmp, 'dist/repeat.js'));
    expect(measured.raw).toBeGreaterThan(0);
    expect(measured.minified).toBeGreaterThan(0);
    expect(measured.gzip).toBeGreaterThan(0);
    expect(measured.gzip).toBeLessThanOrEqual(measured.minified);
  });

  it('[SZ-05] missing build output is an environment error', async () => {
    const workspace = makeWorkspace(3072, false);
    const result = await run(workspace);
    expect(result.code).toBe(2);
    expect(result.text).toContain('run the build first');
  });

  it('[SZ-06] unknown project is a usage error', async () => {
    const workspace = makeWorkspace(3072);
    const result = await run(workspace, ['unknown']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('no size budget');
  });

  it('[SZ-07] missing project argument is a usage error', async () => {
    const workspace = makeWorkspace(3072);
    const result = await run(workspace, []);
    expect(result.code).toBe(2);
  });

  it('[SZ-08] JSON output', async () => {
    const workspace = makeWorkspace(3072);
    const result = await run(workspace, ['demo', '--json']);
    expect(result.code).toBe(0);
    const parsed = parseObject(result.text);
    expect(Object.keys(parsed).sort()).toEqual([
      'entry',
      'gzip',
      'limitBytes',
      'minified',
      'ok',
      'project',
      'raw',
    ]);
    expect(parsed).toMatchObject({
      project: 'demo',
      entry: 'dist/index.js',
      limitBytes: 3072,
      ok: true,
    });
    expect(typeof parsed['gzip']).toBe('number');
  });
});
