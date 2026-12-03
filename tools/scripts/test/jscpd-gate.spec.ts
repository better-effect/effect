/*
Feature: jscpd duplicate-code gate on packages/<name>/src (DL-71, DL-95, Q-LT-30, G8 EA-03; .jscpd.json, tools/project.json)
  As a maintainer who gates on `pnpm nx run tools:jscpd`
  I want every new copied block in package sources to fail the gate
  So that duplication is refactored before it merges, while the clones already on origin/main do not block unrelated work

  A clone is at least 50 tokens and 5 lines. Tests, specs, declaration and generated files are not scanned. There is
  no overall-percentage threshold: jscpd builds a throwaway baseline from the origin/main tree with the same config
  and fails when the working tree has a clone the baseline lacks (no stored baseline file). A scan that analyses no
  file fails too, so a wrong path or pattern cannot pass silently.

  Scenario: [JG-01] the config pins the DL-95 flags and the package-source scope (valid)
    Given .jscpd.json
    When it is read as JSON
    Then minTokens is 50, minLines is 5, the format is typescript, path is packages and the pattern keeps only TypeScript files under each package src folder
    And tests, specs, declaration files and generated files are ignored
    And baselineFromRef is "origin/main", failOnNewClones is 0 and failOnEmpty is true
    And there is no threshold, stored baseline, update-baseline, exit-code or allow-list key
  Scenario: [JG-02] tools:jscpd runs the pinned binary with that config and is never served from the Nx cache (valid)
    Given tools/project.json and pnpm-workspace.yaml
    When the jscpd target and the catalog are read
    Then the target runs `jscpd --config .jscpd.json` with cache false, because the baseline ref moves without any file input changing
    And when that run fails, the target prints a hint that a new clone can be an edit inside a clone origin/main already has, to be removed, and names the clean-up issues
    And the catalog pins jscpd to the exact version 5.4.3
  Scenario: [JG-03] clones that origin/main already has pass and are still listed (valid)
    Given a package whose src repeats one 12-line block in two files, committed and pointed to by origin/main
    When jscpd runs with the repo config on the unchanged tree
    Then it exits 0, names both files and marks no clone as new
  Scenario: [JG-04] [regression] a block repeated only in test folders and spec files passes (valid)
    Given origin/main with one small package source, and a working tree that adds the block once in src and again in two test files and one spec file
    When jscpd runs with the repo config
    Then it exits 0 and reports 0 clones after analysing the src file
  Scenario: [JG-05] a new block repeated in package sources fails and names both files (invalid)
    Given origin/main with one small package source, and a working tree that adds the same 12-line block in two src files
    When jscpd runs with the repo config
    Then it exits non-zero, marks the clone as new, names both files and says the clone is not in the baseline
  Scenario: [JG-06] a third copy of a block that origin/main already repeats fails (invalid)
    Given the clone of JG-03 on origin/main, and a working tree that adds a third src file with the same block
    When jscpd runs with the repo config
    Then it exits non-zero and marks a clone with the third file as new
  Scenario: [JG-07] a missing origin/main ref fails and names it (exceptional)
    Given a git checkout with a package source but no origin/main ref, as in a shallow CI clone
    When jscpd runs with the repo config
    Then it exits non-zero and says the ref origin/main was not found
  Scenario: [JG-08] [regression] a missing scan path fails instead of passing silently (exceptional)
    Given the repo config in a git checkout with an origin/main ref and no packages folder
    When jscpd runs with the repo config
    Then it exits non-zero and names the missing path
  Scenario: [JG-09] a scan that analyses no file fails instead of passing silently (exceptional)
    Given origin/main and a working tree whose only package source is shorter than one clone
    When jscpd runs with the repo config
    Then it exits non-zero and says no file was analysed

  Scenario: [JG-10] an edit inside a clone that origin/main already has fails as new, and the gate says to remove the clone (invalid)
    Given the clone of JG-03 on origin/main, and a working tree that adds one comment line inside the block of the second file
    When the tools:jscpd command runs in the fixture
    Then it exits non-zero, reports the clone as new and prints the hint
    And the same command on the unchanged fixture exits zero and prints no hint

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const BIN_DIR = path.join(REPO_ROOT, 'node_modules/.bin');
const JSCPD_BIN = path.join(BIN_DIR, 'jscpd');
const CONFIG_PATH = path.join(REPO_ROOT, '.jscpd.json');
const BASE_REF = 'origin/main';
const BLOCK_LINES = 12;
const GIT_IDENTITY: readonly string[] = [
  '-c',
  'user.name=jscpd-gate',
  '-c',
  'user.email=jscpd-gate@example.invalid',
  '-c',
  'commit.gpgsign=false',
];
const FAILURE_HINT =
  'jscpd gate failed. A [NEW] clone can also be an edit inside a clone that origin/main already has: remove that duplication (extract a shared helper) instead of working around it. Baseline clean-up: #669, #687-#690.';

type Json = Readonly<Record<string, unknown>>;
type Files = Readonly<Record<string, string>>;

interface RunResult {
  readonly status: number | null;
  readonly output: string;
}

interface WorkspaceOptions {
  readonly base?: Files;
  readonly change?: Files;
  readonly withBaseRef?: boolean;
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

function blockLines(): readonly string[] {
  return Array.from({ length: BLOCK_LINES }, (_slot, index) => {
    const suffix = String(index);
    return `export function step${suffix}(count: number, label: string): string { return label.repeat(count + ${suffix}) + String(count * ${suffix}); }`;
  });
}

function repeatedBlock(): string {
  return blockLines().join('\n');
}

function markedBlock(marker: number, lines: readonly string[] = blockLines()): string {
  return [`export const marker = ${String(marker)};`, ...lines].join('\n');
}

function editedBlock(): readonly string[] {
  const lines = blockLines();
  const middle = BLOCK_LINES / 2;
  return [...lines.slice(0, middle), '// an edit inside the block', ...lines.slice(middle)];
}

function clonePair(): Files {
  return {
    'packages/demo/src/one.ts': repeatedBlock(),
    'packages/demo/src/two.ts': markedBlock(1),
  };
}

function smallSource(): Files {
  return { 'packages/demo/src/index.ts': 'export const answer = 42;' };
}

/**
 * The environment of every fixture process: no inherited `GIT_*` variable (a run inside a git hook
 * cannot write into this repository), and no global or system git config. jscpd reads the global
 * ignore file from the home folders itself, so those point nowhere too.
 */
function gitEnv(): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  return {
    ...inherited,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    HOME: devNull,
    XDG_CONFIG_HOME: devNull,
  };
}

function git(cwd: string, args: readonly string[]): void {
  const result = spawnSync('git', [...args], { cwd, env: gitEnv(), encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

function writeFiles(root: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${content}\n`);
  }
}

const workspaces: string[] = [];

function workspace({ base = {}, change = {}, withBaseRef = true }: WorkspaceOptions): string {
  const root = mkdtempSync(path.join(tmpdir(), 'jscpd-gate-'));
  workspaces.push(root);
  writeFileSync(path.join(root, '.jscpd.json'), readFileSync(CONFIG_PATH, 'utf8'));
  writeFiles(root, base);
  git(root, ['init', '-q']);
  git(root, ['add', '.']);
  git(root, [...GIT_IDENTITY, 'commit', '-q', '--no-verify', '-m', 'base']);
  if (withBaseRef) git(root, ['update-ref', `refs/remotes/${BASE_REF}`, 'HEAD']);
  writeFiles(root, change);
  return root;
}

function run(
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): RunResult {
  const result = spawnSync(command, [...args], { cwd, env, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function runJscpd(cwd: string): RunResult {
  return run(JSCPD_BIN, ['--config', '.jscpd.json', '--no-colors'], cwd, gitEnv());
}

function runTarget(cwd: string, command: string): RunResult {
  const env = gitEnv();
  const searchPath = [BIN_DIR, env['PATH'] ?? ''].join(path.delimiter);
  return run('sh', ['-c', command], cwd, { ...env, PATH: searchPath });
}

afterEach(() => {
  for (const root of workspaces.splice(0)) rmSync(root, { recursive: true, force: true });
});

const config = readJson(CONFIG_PATH);
const target = field(
  field(readJson(path.join(REPO_ROOT, 'tools/project.json')), 'targets'),
  'jscpd',
);
const targetCommand = field(field(target, 'options'), 'command');

describe('[jscpd-gate] config and target', () => {
  it('[JG-01] the config pins the DL-95 flags and the package-source scope', () => {
    expect(config['minTokens']).toBe(50);
    expect(config['minLines']).toBe(5);
    expect(config['format']).toEqual(['typescript']);
    expect(config['path']).toEqual(['packages']);
    expect(config['pattern']).toBe('*/src/**/*.ts');
    expect(config['ignore']).toEqual(
      expect.arrayContaining(['**/test/**', '**/*.spec.ts', '**/*.d.ts', '**/*.generated.ts']),
    );
    expect(config['baselineFromRef']).toBe(BASE_REF);
    expect(config['failOnNewClones']).toBe(0);
    expect(config['failOnEmpty']).toBe(true);
    expect(Object.hasOwn(config, 'threshold')).toBe(false);
    expect(
      Object.keys(config).filter((key) => /^(baseline|updateBaseline|exitCode)$|allow/i.test(key)),
    ).toEqual([]);
  });

  it('[JG-02] tools:jscpd runs the pinned binary with that config and is never served from the Nx cache', () => {
    expect(targetCommand).toBe(
      `jscpd --config .jscpd.json || { echo '${FAILURE_HINT}' >&2; exit 1; }`,
    );
    expect(field(target, 'cache')).toBe(false);
    const workspaceYaml = readFileSync(path.join(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8');
    expect(workspaceYaml).toMatch(/^ {2}jscpd: 5\.4\.3$/m);
  });
});

describe('[jscpd-gate] behaviour on git fixtures', () => {
  it('[JG-03] clones that origin/main already has pass and are still listed', () => {
    const result = runJscpd(workspace({ base: clonePair() }));
    expect(result.status).toBe(0);
    expect(result.output).toContain('demo/src/one.ts');
    expect(result.output).toContain('demo/src/two.ts');
    expect(result.output).not.toContain('[NEW]');
  });

  it('[JG-04] [regression] a block repeated only in test folders and spec files passes', () => {
    const block = repeatedBlock();
    const root = workspace({
      base: smallSource(),
      change: {
        'packages/demo/src/feature.ts': block,
        'packages/demo/test/one.ts': block,
        'packages/demo/test/two.ts': block,
        'packages/demo/src/feature.spec.ts': block,
      },
    });
    const result = runJscpd(root);
    expect(result.status).toBe(0);
    expect(result.output).toContain('Found 0 clones.');
    expect(result.output).not.toContain('analyzed no files');
  });

  it('[JG-05] a new block repeated in package sources fails and names both files', () => {
    const root = workspace({ base: smallSource(), change: clonePair() });
    const result = runJscpd(root);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('[NEW]');
    expect(result.output).toContain('demo/src/one.ts');
    expect(result.output).toContain('demo/src/two.ts');
    expect(result.output).toContain('new clones not in the baseline');
  });

  it('[JG-06] a third copy of a block that origin/main already repeats fails', () => {
    const root = workspace({
      base: clonePair(),
      change: { 'packages/demo/src/three.ts': markedBlock(2) },
    });
    const result = runJscpd(root);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('[NEW]');
    expect(result.output).toContain('demo/src/three.ts');
  });

  it('[JG-07] a missing origin/main ref fails and names it', () => {
    const root = workspace({
      base: { 'packages/demo/src/feature.ts': repeatedBlock() },
      withBaseRef: false,
    });
    const result = runJscpd(root);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain(`'${BASE_REF}' not found`);
  });

  it('[JG-08] [regression] a missing scan path fails instead of passing silently', () => {
    const result = runJscpd(workspace({}));
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('path does not exist');
  });

  it('[JG-09] a scan that analyses no file fails instead of passing silently', () => {
    const result = runJscpd(workspace({ base: smallSource() }));
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('analyzed no files');
  });

  it('[JG-10] an edit inside a clone that origin/main already has fails as new, and the gate says to remove the clone', () => {
    if (typeof targetCommand !== 'string') throw new Error('the jscpd target has no command');
    const edited = runTarget(
      workspace({
        base: clonePair(),
        change: { 'packages/demo/src/two.ts': markedBlock(1, editedBlock()) },
      }),
      targetCommand,
    );
    expect(edited.status).toBe(1);
    expect(edited.output).toContain(FAILURE_HINT);
    // The hint itself says [NEW], so jscpd's own report is checked without it.
    const report = edited.output.replace(FAILURE_HINT, '');
    expect(report).toContain('[NEW]');
    expect(report).toContain('new clones not in the baseline');

    const unchanged = runTarget(workspace({ base: clonePair() }), targetCommand);
    expect(unchanged.status).toBe(0);
    expect(unchanged.output).not.toContain(FAILURE_HINT);
  });
});
