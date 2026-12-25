import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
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
  'Research why this code was copied and which lint rule would prevent it (DL-437).';

type JSONValue = Readonly<Record<string, unknown>>;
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

function readJSON(file: string): JSONValue {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  assert(isRecord(parsed), `${file} is not a JSON object`);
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

function toolClonePair(): Files {
  return {
    'tools/scripts/script-copy.ts': repeatedBlock(),
    'tools/lint-local/lint-copy.ts': markedBlock(1),
  };
}

function smallSource(): Files {
  return { 'packages/demo/src/index.ts': 'export const answer = 42;' };
}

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
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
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
  mkdirSync(path.join(root, 'ze-factory'), { recursive: true });
  mkdirSync(path.join(root, 'tools/scripts'), { recursive: true });
  mkdirSync(path.join(root, 'tools/lint-local'), { recursive: true });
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

const config = readJSON(CONFIG_PATH);
const target = field(
  field(readJSON(path.join(REPO_ROOT, 'tools/project.json')), 'targets'),
  'jscpd',
);
const targetCommand = field(field(target, 'options'), 'command');

describe('[jscpd-gate] config and target', () => {
  it('[JG-01] the config pins the DL-437 flags and source scope', () => {
    expect(config['minTokens']).toBe(30);
    expect(config['minLines']).toBe(3);
    expect(config['format']).toEqual(['typescript']);
    expect(config['path']).toEqual(['packages', 'ze-factory', 'tools/scripts', 'tools/lint-local']);
    expect(config['pattern']).toBe('**/*.ts');
    expect(config['mode']).toBe('mild');
    expect(config['ignorePattern']).toEqual(['import [^;]*;']);
    expect(Object.hasOwn(config, 'skipLocal')).toBe(false);
    expect(config['ignore']).toEqual(
      expect.arrayContaining(['**/test/**', '**/*.spec.ts', '**/*.d.ts']),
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
    assert(typeof targetCommand === 'string', 'the jscpd target has no command');
    const edited = runTarget(
      workspace({
        base: clonePair(),
        change: { 'packages/demo/src/two.ts': markedBlock(1, editedBlock()) },
      }),
      targetCommand,
    );
    expect(edited.status).toBe(1);
    expect(edited.output).toContain(FAILURE_HINT);
    const reportWithoutHint = edited.output.replace(FAILURE_HINT, '');
    expect(reportWithoutHint).toContain('[NEW]');
    expect(reportWithoutHint).toContain('new clones not in the baseline');

    const unchanged = runTarget(workspace({ base: clonePair() }), targetCommand);
    expect(unchanged.status).toBe(0);
    expect(unchanged.output).not.toContain(FAILURE_HINT);
  });

  it('[JG-11] the config scans ze-factory, and a new block repeated between two ze-factory package sources fails and names both files (valid), while a block repeated only in ze-factory tests passes (invalid)', () => {
    expect(config['path']).toContain('ze-factory');
    const block = repeatedBlock();
    const root = workspace({
      base: smallSource(),
      change: {
        'ze-factory/contracts/alpha/src/one.ts': block,
        'ze-factory/contracts/beta/src/two.ts': markedBlock(1),
      },
    });
    const flagged = runJscpd(root);
    expect(flagged.status).not.toBe(0);
    expect(flagged.output).toContain('[NEW]');
    expect(flagged.output).toContain('alpha/src/one.ts');
    expect(flagged.output).toContain('beta/src/two.ts');

    const testsOnly = runJscpd(
      workspace({
        base: smallSource(),
        change: {
          'ze-factory/contracts/alpha/src/feature.ts': block,
          'ze-factory/contracts/alpha/test/one.ts': block,
          'ze-factory/contracts/beta/test/two.ts': markedBlock(1),
        },
      }),
    );
    expect(testsOnly.status).toBe(0);
  });

  it('[JG-12] a baseline clone across tools folders passes and a later copy fails as new', () => {
    const root = workspace({ base: { ...smallSource(), ...toolClonePair() } });
    const existing = runJscpd(root);
    expect(existing.status).toBe(0);
    expect(existing.output).toContain('tools/scripts/script-copy.ts');
    expect(existing.output).toContain('tools/lint-local/lint-copy.ts');
    expect(existing.output).not.toContain('[NEW]');

    writeFiles(root, { 'tools/lint-local/third-copy.ts': markedBlock(2) });
    const added = runJscpd(root);
    expect(added.status).not.toBe(0);
    expect(added.output).toContain('[NEW]');
    expect(added.output).toContain('tools/lint-local/third-copy.ts');
  });
});
