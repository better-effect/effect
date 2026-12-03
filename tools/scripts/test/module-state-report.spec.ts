/*
Feature: tools/scripts/module-state-report, the module state report (QG-04.2, owner decision Q24)

  `pnpm nx run tools:module-state` runs the rule `local/no-module-state` over our packages and lists every finding. It is a report: findings never make it fail, and `pnpm check` does not run it. The script takes `--root <folder>`, which defaults to the current folder.

  It lints every `.ts` file below the `src` folder of a package under `packages`, except spec files (`.spec.ts`), declaration files (`.d.ts`) and everything below a `test` folder.
  A finding is a message of `local/no-module-state` only. A message about anything else, such as a disable comment that names a rule the report does not load, or an unused disable comment, is not printed and not counted.
  It prints one line per finding as `<path>:<line>:<column> <messageId> <message>`, with the path relative to the root with `/` separators, sorted by path, then line, then column. Then it prints `<package>: <count>` for each package folder that has findings, sorted by name, and last `total: <count>`. It exits 0, with or without findings.
  When no file matches, or a file does not parse, it exits 2 and prints the reason on stderr, naming the pattern it searched or the file.

  Scenario: [MR-01] findings in two packages are listed and counted
    Given the fixture tree `tools/fixtures/module-state/findings`, with three findings in package `alpha`, two in `beta`, and a spec file, a file below `src/test` and a declaration file that would each be reported if linted
    And one line of `alpha` under a disable comment for the rule, and one under a disable comment for a rule the report does not load
    When the script runs from the workspace root with that folder as `--root`, and again in that folder without any argument
    Then each run exits 0 and prints exactly the five finding lines, then `alpha: 3`, `beta: 2` and `total: 5`
    And every finding message contains "Fix:"

  Scenario: [MR-02] a clean tree, with the root taken from the current folder
    Given the fixture tree `tools/fixtures/module-state/clean`, which holds a disable comment for the rule that silences nothing
    When the script runs in that folder without any argument, as the Nx target runs it in the workspace root
    Then it prints exactly `total: 0` and exits 0

  Scenario: [MR-03] a tree where nothing matches is not a clean run (exceptional)
    Given an empty temporary folder
    When the script runs with that folder as `--root`
    Then it exits 2 and stderr names the searched pattern

  Scenario: [MR-04] a file that does not parse is not a clean run (exceptional)
    Given a temporary tree with one package whose `src/broken.ts` does not parse
    When the script runs with that folder as `--root`
    Then it exits 2 and stderr names `broken.ts`

  Scenario: [MR-05] the report has an Nx target
    Given `tools/project.json`
    Then its target `module-state` runs `node tools/scripts/module-state-report.ts` without cache

  Scenario: [MR-06] [regression] the rule is on report only
    Given the `check` script of `package.json` and the root configs `.oxlintrc.json`, `eslint.config.ts` and `rslint.config.ts`
    Then the `check` script does not run `module-state`
    And no root config names `no-module-state`

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

// the `tools` test target runs in `tools/`, so every path starts at the workspace root
const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(WORKSPACE, 'tools/scripts/module-state-report.ts');
const FIXTURES = path.join(WORKSPACE, 'tools/fixtures/module-state');
const GLOB = 'packages/*/src/**/*.ts';
const ROOT_CONFIGS = ['.oxlintrc.json', 'eslint.config.ts', 'rslint.config.ts'];
const ALPHA = 'packages/alpha/src/state.ts';
const BETA = 'packages/beta/src/tables.ts';
/** Path, position and id of every finding of the fixture tree `findings`, in report order. */
const EXPECTED: readonly string[] = [
  `${ALPHA}:1:5 moduleLet`,
  `${ALPHA}:2:25 unfrozenLiteral`,
  `${ALPHA}:3:14 statefulRegex`,
  `${BETA}:1:14 mutableCollection`,
  `${BETA}:2:30 mutableCollection`,
];

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const tempDirs: string[] = [];

function runScript(args: readonly string[], cwd: string): Run {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { status, stdout, stderr };
}

/** Runs the report on `root`, named with `--root`, from the workspace root. */
function report(root: string): Run {
  return runScript(['--root', root], WORKSPACE);
}

function linesOf(output: string): readonly string[] {
  return output.split('\n').filter((line) => line !== '');
}

function temporaryTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'module-state-'));
  tempDirs.push(root);
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

function read(file: string): string {
  return readFileSync(path.join(WORKSPACE, file), 'utf8');
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** The value below the given keys of a JSON file, or undefined. */
function jsonValue(file: string, ...keys: readonly string[]): unknown {
  let value: unknown = JSON.parse(read(file));
  for (const key of keys) value = isRecord(value) ? value[key] : undefined;
  return value;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('module-state-report', () => {
  it('[MR-01] findings in two packages are listed and counted', () => {
    const root = path.join(FIXTURES, 'findings');
    // the Nx target passes no argument, so the default must scan the current folder
    for (const result of [report(root), runScript([], root)]) {
      expect(result.status, result.stderr).toBe(0);
      const lines = linesOf(result.stdout);
      const findings = lines.slice(0, -3);
      expect(findings.map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual(EXPECTED);
      for (const finding of findings) expect(finding).toContain('Fix:');
      expect(lines.slice(-3)).toEqual(['alpha: 3', 'beta: 2', 'total: 5']);
    }
  });

  it('[MR-02] a clean tree, with the root taken from the current folder', () => {
    const result = runScript([], path.join(FIXTURES, 'clean'));
    expect(result.status, result.stderr).toBe(0);
    expect(linesOf(result.stdout)).toEqual(['total: 0']);
  });

  it('[MR-03] a tree where nothing matches is not a clean run (exceptional)', () => {
    const result = report(temporaryTree({}));
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain(GLOB);
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-04] a file that does not parse is not a clean run (exceptional)', () => {
    const result = report(temporaryTree({ 'packages/delta/src/broken.ts': 'const = ;\n' }));
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('broken.ts');
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-05] the report has an Nx target', () => {
    const target = jsonValue('tools/project.json', 'targets', 'module-state');
    expect(target).toMatchObject({
      cache: false,
      options: { command: 'node tools/scripts/module-state-report.ts' },
    });
  });

  it('[MR-06] [regression] the rule is on report only', () => {
    const check = jsonValue('package.json', 'scripts', 'check');
    expect(check).toEqual(expect.any(String));
    expect(check).not.toContain('module-state');
    for (const config of ROOT_CONFIGS)
      expect(read(config), config).not.toContain('no-module-state');
  });
});
