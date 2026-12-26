import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';

const ENTRY = path.resolve(import.meta.dirname, '../src/staged.ts');
const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const REAL_HOOKS_CONFIG = path.join(REPO_ROOT, 'tools/config/hooks/hooks.json');
const REAL_OXLINT = path.join(REPO_ROOT, 'node_modules/.bin/oxlint');
const EXIT_CLEAN = 0;
const EXIT_FINDINGS = 1;
const EXIT_SETUP = 2;
const TIMEOUT_MS = 240_000;
const SOURCE = 'packages/a/src/a.ts';
const FIXTURE_OXLINT_CONFIG = 'conf/oxlint.json';
const FAKE_TOOLS: readonly string[] = Object.freeze(['oxfmt', 'oxlint', 'eslint']);
const USAGE_LINE = 'staged-checks: usage: node staged.ts --config <file> (no other arguments)';
const HOOK_KEYS = {
  lintScope: { pattern: '^packages/[^/]+/.+\\.ts$', flags: 's' },
  binFolder: 'bin',
  base: 'origin/main',
  pushTargets: 'lint,typecheck',
  buildProject: 'lint',
  redScopeScript: 'scripts/check-red-scope.ts',
  redScopeConfig: 'config/red-scope.json',
};
const DOCUMENTED_FILE = 'packages/kernel/src/run-main.ts';
const DOCUMENTED_TEXT =
  '/**\n * Runs the main op.\n * @see https://better-effect.dev/api/core/runMain\n */\nexport const runMain = 1;\n';
const OVERRIDE_FOLDER = 'packages/lint/src/catalogue';
const PLAIN_FILE = 'packages/schedule/src/plain.ts';
const PLAIN_TEXT = '// plain comment\nexport const plain = 1;\n';
const temporary: string[] = [];

interface Fixture {
  readonly folder: string;
  readonly root: string;
  readonly calls: string;
  readonly environment: GitEnvironment;
}

interface Ended {
  readonly status: number | null;
  readonly output: string;
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

function temporaryFolder(prefix: string): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  temporary.push(folder);
  return folder;
}

function fakeTool(calls: string): string {
  return `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');\n`;
}

function stagedRepository(): Fixture {
  const folder = temporaryFolder('staged-entry-');
  const root = path.join(folder, 'repository');
  const calls = path.join(root, 'calls.txt');
  const environment = isolatedGitEnvironment(path.join(folder, 'home'));
  writeTree(folder, { 'home/.keep': '', 'repository/.keep': '' });
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, { 'README.txt': 'base\n' }, environment);
  writeTree(root, {
    'node_modules/.keep': '',
    ...Object.fromEntries(FAKE_TOOLS.map((tool) => [`bin/${tool}`, fakeTool(calls)])),
  });
  for (const tool of FAKE_TOOLS) chmodSync(path.join(root, 'bin', tool), 0o755);
  writeTree(root, { [SOURCE]: 'export const value = 1;\n' });
  fixtureGit(root, ['add', '--', SOURCE], environment);
  return { folder, root, calls, environment };
}

function settingsFile(fixture: Fixture, name: string, settings: Readonly<object>): string {
  writeTree(fixture.folder, { [name]: `${JSON.stringify(settings, undefined, 2)}\n` });
  return path.join(fixture.folder, name);
}

function runEntry(fixture: Fixture, config: string): SpawnSyncReturns<string> {
  return spawnSync(
    process.execPath,
    ['--conditions=@better-effect/source', ENTRY, '--config', config],
    { cwd: fixture.root, env: fixture.environment, encoding: 'utf8' },
  );
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function toolCalls(calls: string): readonly (readonly string[])[] {
  if (!existsSync(calls)) return [];
  return readFileSync(calls, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): unknown => JSON.parse(line))
    .filter(isStringList);
}

function oxlintCalls(calls: string): readonly (readonly string[])[] {
  return toolCalls(calls).filter((args) => args[0] === '--deny-warnings');
}

function oxlintConfigOf(file: string): unknown {
  const settings: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return isRecord(settings) ? settings['oxlintConfig'] : undefined;
}

function realOxlint(config: unknown, relative: string, text: string): Ended {
  if (typeof config !== 'string') return { status: null, output: '' };
  const folder = temporaryFolder('staged-entry-oxlint-');
  writeTree(folder, { [relative]: text });
  const ended = spawnSync(
    REAL_OXLINT,
    ['--deny-warnings', '-c', config, '--', path.join(folder, relative)],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  );
  return { status: ended.status, output: `${ended.stdout}${ended.stderr}` };
}

describe('[staged-entry] the pre-commit entry before the dependencies are installed', () => {
  it('[SC-18] a checkout without node_modules prints the install hint and exits with status 2', () => {
    const folder = temporaryFolder('staged-entry-');
    const ended = spawnSync(process.execPath, ['--conditions=@better-effect/source', ENTRY], {
      cwd: folder,
      encoding: 'utf8',
    });
    expect(ended.status).toBe(EXIT_SETUP);
    expect(ended.stderr.trim()).toBe('staged-checks: node_modules is missing (run: pnpm install)');
  });
});

describe('[staged-entry] the pre-commit entry lints with the Oxlint config of its settings', () => {
  it(
    '[SC-22] the entry starts Oxlint with deny-warnings, the configured config file and the staged file',
    () => {
      const fixture = stagedRepository();
      const config = settingsFile(fixture, 'hooks.json', {
        ...HOOK_KEYS,
        oxlintConfig: FIXTURE_OXLINT_CONFIG,
      });
      const ended = runEntry(fixture, config);
      expect(ended.status, ended.stderr).toBe(EXIT_CLEAN);
      expect(oxlintCalls(fixture.calls)).toEqual([
        ['--deny-warnings', '-c', FIXTURE_OXLINT_CONFIG, '--', SOURCE],
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    '[SC-23] settings with a missing or a non-string Oxlint config print the usage, exit with status 2 and start no tool',
    () => {
      const fixture = stagedRepository();
      const missing = settingsFile(fixture, 'hooks-missing.json', HOOK_KEYS);
      const numbered = settingsFile(fixture, 'hooks-number.json', {
        ...HOOK_KEYS,
        oxlintConfig: 42,
      });
      const ended = [runEntry(fixture, missing), runEntry(fixture, numbered)].map((run) => ({
        status: run.status,
        stderr: run.stderr.trim(),
      }));
      expect(ended).toEqual([
        { status: EXIT_SETUP, stderr: USAGE_LINE },
        { status: EXIT_SETUP, stderr: USAGE_LINE },
      ]);
      expect(toolCalls(fixture.calls)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '[SC-27] settings without a red-scope config print the usage, exit with status 2 and start no tool',
    () => {
      const fixture = stagedRepository();
      const config = settingsFile(fixture, 'hooks.json', {
        ...HOOK_KEYS,
        redScopeConfig: undefined,
        oxlintConfig: FIXTURE_OXLINT_CONFIG,
      });
      const ended = runEntry(fixture, config);
      expect({ status: ended.status, stderr: ended.stderr.trim() }).toEqual({
        status: EXIT_SETUP,
        stderr: USAGE_LINE,
      });
      expect(toolCalls(fixture.calls)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '[SC-28] settings with a red-scope config that is no string print the usage, exit with status 2 and start no tool',
    () => {
      const fixture = stagedRepository();
      const config = settingsFile(fixture, 'hooks.json', {
        ...HOOK_KEYS,
        redScopeConfig: 42,
        oxlintConfig: FIXTURE_OXLINT_CONFIG,
      });
      const ended = runEntry(fixture, config);
      expect({ status: ended.status, stderr: ended.stderr.trim() }).toEqual({
        status: EXIT_SETUP,
        stderr: USAGE_LINE,
      });
      expect(toolCalls(fixture.calls)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    '[SC-24] the Oxlint config of the real hooks settings accepts a public doc block and still fails a plain comment',
    () => {
      const config = oxlintConfigOf(REAL_HOOKS_CONFIG);
      expect(config).toBeTypeOf('string');
      const documented = realOxlint(config, DOCUMENTED_FILE, DOCUMENTED_TEXT);
      expect(documented.status, documented.output).toBe(EXIT_CLEAN);
      const plain = realOxlint(config, PLAIN_FILE, PLAIN_TEXT);
      expect(plain.status).toBe(EXIT_FINDINGS);
      expect(plain.output).toContain('no-comments');
    },
    TIMEOUT_MS,
  );

  it(
    '[SC-25] the Oxlint config of the real hooks settings applies the overrides, so a folder with a directive for an override rule is clean',
    () => {
      const config = oxlintConfigOf(REAL_HOOKS_CONFIG);
      const ended = spawnSync(
        REAL_OXLINT,
        ['--deny-warnings', '-c', String(config), '--', OVERRIDE_FOLDER],
        { cwd: REPO_ROOT, encoding: 'utf8' },
      );
      expect(ended.status, `${ended.stdout}${ended.stderr}`).toBe(EXIT_CLEAN);
    },
    TIMEOUT_MS,
  );
});
