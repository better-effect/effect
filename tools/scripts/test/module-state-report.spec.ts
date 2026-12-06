import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(WORKSPACE, 'tools/scripts/module-state-report.ts');
const FIXTURES = path.join(WORKSPACE, 'tools/fixtures/module-state');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const GLOB = 'packages/*/src/**/*.ts';
const ROOT_CONFIGS = ['.oxlintrc.json', 'eslint.config.ts', 'rslint.config.ts'];
const ALPHA = 'packages/alpha/src/state.ts';
const BETA = 'packages/beta/src/tables.ts';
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
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [SOURCE_CONDITION, SCRIPT, ...args],
    {
      cwd,
      encoding: 'utf8',
    },
  );
  return { status, stdout, stderr };
}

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
    for (const result of [report(root), runScript([], root)]) {
      expect(result.status, result.stderr).toBe(0);
      const lines = linesOf(result.stdout);
      const findings = lines.slice(0, -3);
      expect(findings.map((line) => line.split(' ').slice(0, 2).join(' '))).toStrictEqual(EXPECTED);
      for (const finding of findings) expect(finding).toContain('Fix:');
      expect(lines.slice(-3)).toStrictEqual(['alpha: 3', 'beta: 2', 'total: 5']);
    }
  });

  it('[MR-02] a clean tree, with the root taken from the current folder', () => {
    const result = runScript([], path.join(FIXTURES, 'clean'));
    expect(result.status, result.stderr).toBe(0);
    expect(linesOf(result.stdout)).toStrictEqual(['total: 0']);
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
      options: {
        command: `node ${SOURCE_CONDITION} tools/scripts/module-state-report.ts`,
      },
    });
  });

  it('[MR-06] [regression] the rule is on report only', () => {
    const check = jsonValue('package.json', 'scripts', 'check');
    expect(check).toStrictEqual(expect.any(String));
    expect(check).not.toContain('module-state');
    for (const config of ROOT_CONFIGS)
      expect(read(config), config).not.toContain('no-module-state');
  });

  it('[MR-07] [regression] an unknown option is not a clean run (invalid)', () => {
    const result = runScript(['--bogus'], WORKSPACE);
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain("Unknown option '--bogus'");
    expect(result.stdout).not.toContain('total:');
  });

  it('[MR-08] [regression] --root without a value is not a clean run (invalid)', () => {
    const result = runScript(['--root'], WORKSPACE);
    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain("Option '--root <value>' argument missing");
    expect(result.stdout).not.toContain('total:');
  });
});
