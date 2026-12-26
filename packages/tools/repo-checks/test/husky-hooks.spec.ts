import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from '@rstest/core';
import {
  FIXTURE_IDENTITY,
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
} from '@better-effect/tools-test-support/isolated-git';
import type { GitEnvironment } from '@better-effect/tools-test-support/isolated-git';
import { hookSettingsOf } from '@better-effect/tools-hooks/settings';
import { isLintTarget } from '@better-effect/tools-hooks/staged-files';
import { expandInputs } from './support/nx-input-coverage.ts';
import { isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const HUSKY_ENTRY = pathToFileURL(path.join(REPO_ROOT, 'node_modules/husky/index.js')).href;
const HUSKY_VERSION = '9.1.7';
const HOOK_FILE = '.husky/pre-commit';
const HOOK_COMMAND =
  'node --conditions=@better-effect/source packages/tools/hooks/src/staged.ts --config tools/config/hooks/hooks.json';
const PRE_PUSH_FILE = '.husky/pre-push';
const PRE_PUSH_COMMAND =
  'node --conditions=@better-effect/source packages/tools/hooks/src/push.ts --config tools/config/hooks/hooks.json "$@"';
const HOOKS_CONFIG_FILE = 'tools/config/hooks/hooks.json';
const MARKER = '.hook-ran';
const HOOKS_PATH = '.husky/_';
const SHIM = `${HOOKS_PATH}/pre-commit`;
const SHIM_START = '#!/usr/bin/env sh\n';
const EXECUTABLE = 0o111;
const NOT_EXECUTABLE = 0o644;
const TIMEOUT_MS = 240_000;
const STOPPED_PUSH = { status: 1, ranInWorktree: true, remoteRefs: '' };
const temporary: string[] = [];

type JSONValue = Readonly<Record<string, unknown>>;

function readJSON(relative: string): JSONValue {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, relative), 'utf8'));
  return isRecord(parsed) ? parsed : {};
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function scratch(): { folder: string; environment: GitEnvironment } {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'husky-hooks-')));
  temporary.push(folder);
  return { folder, environment: isolatedGitEnvironment(path.join(folder, 'home')) };
}

function installHusky(cwd: string, environment: GitEnvironment) {
  return spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `import install from '${HUSKY_ENTRY}'; console.log(install());`,
    ],
    { cwd, env: environment, encoding: 'utf8' },
  );
}

function runShim(cwd: string, environment: GitEnvironment) {
  return spawnSync('sh', [SHIM], { cwd, env: environment, encoding: 'utf8' });
}

function probeCommit(cwd: string, environment: GitEnvironment) {
  const args = ['commit', '--quiet', '--allow-empty', '--message', 'probe'];
  return spawnSync('git', [...FIXTURE_IDENTITY, ...args], {
    cwd,
    env: environment,
    encoding: 'utf8',
  });
}

function runPrepare(cwd: string, environment: GitEnvironment, husky: string | undefined) {
  const script = field(field(readJSON('package.json'), 'scripts'), 'prepare');
  expect(script).toBeTypeOf('string');
  const binFolder = path.join(REPO_ROOT, 'node_modules/.bin');
  const searchPath = [binFolder, environment['PATH'] ?? ''].join(path.delimiter);
  return spawnSync('sh', ['-c', String(script)], {
    cwd,
    env: { ...environment, PATH: searchPath, HUSKY: husky },
    encoding: 'utf8',
  });
}

function pushFromWorktree(husky: string | undefined) {
  const { folder, environment } = scratch();
  const main = path.join(folder, 'main');
  const linked = path.join(folder, 'linked');
  const remote = path.join(folder, 'remote.git');
  const hook = `printf '%s' "$PWD" > ${MARKER}\nexit 1\n`;
  fixtureGit(folder, ['init', '--quiet', '--bare', remote], environment);
  fixtureGit(folder, ['init', '--quiet', main], environment);
  commitAll(main, { [PRE_PUSH_FILE]: hook }, environment);
  fixtureGit(main, ['worktree', 'add', '--quiet', linked, '-b', 'linked'], environment);
  const installed = runPrepare(main, environment, undefined);
  expect(installed.status, installed.stderr).toBe(0);
  const prepared = runPrepare(linked, environment, husky);
  expect(prepared.status, prepared.stderr).toBe(0);
  const pushed = spawnSync('git', ['push', '--quiet', remote, 'HEAD:refs/heads/linked'], {
    cwd: linked,
    env: { ...environment, HUSKY: undefined },
    encoding: 'utf8',
  });
  const marker = path.join(linked, MARKER);
  return {
    status: pushed.status,
    ranInWorktree: existsSync(marker) && readFileSync(marker, 'utf8') === linked,
    remoteRefs: fixtureGit(remote, ['for-each-ref'], environment),
  };
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[husky-hooks] the husky pre-commit hook is installed and wired: unit tests generated from this BDD description: Given the hook files, the hooks config and a linked worktree, When husky installs and a commit or a push starts, Then git picks the installed shim of the linked worktree and the shim runs the hook file there, also after an install with HUSKY=0, the hook files hold only their one command, an install outside a checkout does not throw, and the lint scope takes and rejects the right files (HK-01 to HK-15)', () => {
  it('[HK-01] package.json has prepare = "HUSKY=1 husky" and husky as a catalog devDependency', () => {
    const manifest = readJSON('package.json');
    expect(field(field(manifest, 'scripts'), 'prepare')).toBe('HUSKY=1 husky');
    expect(field(field(manifest, 'devDependencies'), 'husky')).toBe('catalog:');
  });

  it('[HK-02] pnpm-workspace.yaml pins husky to the exact version 9.1.7', () => {
    const workspace = readFileSync(path.join(REPO_ROOT, 'pnpm-workspace.yaml'), 'utf8');
    const catalog = workspace.split(/^catalog:\n/m)[1]?.split(/^\S/m)[0] ?? '';
    expect(catalog).toContain(`\n  husky: ${HUSKY_VERSION}\n`);
  });

  it('[HK-03] .husky/pre-commit is exactly the one line that runs packages/tools/hooks/src/staged.ts with --conditions=@better-effect/source and the hooks config file', () => {
    expect(readFileSync(path.join(REPO_ROOT, HOOK_FILE), 'utf8')).toBe(`${HOOK_COMMAND}\n`);
  });

  it('[HK-04] every tools test group lists .husky so a hook edit invalidates the cached run', () => {
    const project = readJSON('tools/project.json');
    const targets = field(project, 'targets');
    const names = Object.keys(isRecord(targets) ? targets : {}).filter((name) =>
      name.startsWith('test-'),
    );
    expect(names.length).toBeGreaterThan(0);
    const named = field(project, 'namedInputs');
    const lacking = names.filter((name) => {
      const inputs = field(field(targets, name), 'inputs');
      const list = Array.isArray(inputs) ? inputs.map((entry: unknown) => entry) : [];
      return !expandInputs(list, isRecord(named) ? named : {}).includes('{workspaceRoot}/.husky/*');
    });
    expect(lacking).toStrictEqual([]);
  });

  it(
    "[HK-05] husky's install in a linked worktree sets core.hooksPath to .husky/_ and a commit there picks the installed shim, which runs the pre-commit file",
    () => {
      const { folder, environment } = scratch();
      const main = path.join(folder, 'main');
      const linked = path.join(folder, 'linked');
      const hook = readFileSync(path.join(REPO_ROOT, HOOK_FILE), 'utf8');
      const probe = hook.replace(HOOK_COMMAND, `printf '%s' "$PWD" > ${MARKER}`);
      expect(probe).not.toBe(hook);
      fixtureGit(folder, ['init', '--quiet', main], environment);
      commitAll(main, { [HOOK_FILE]: probe, 'README.txt': 'base\n' }, environment);
      fixtureGit(main, ['worktree', 'add', '--quiet', linked, '-b', 'linked'], environment);
      expect(existsSync(path.join(linked, '.git'))).toBe(true);
      const installed = installHusky(linked, environment);
      expect(installed.status, installed.stderr).toBe(0);
      expect(fixtureGit(linked, ['config', 'core.hooksPath'], environment).trim()).toBe(HOOKS_PATH);
      const shim = path.join(linked, SHIM);
      expect(readFileSync(shim, 'utf8').startsWith(SHIM_START)).toBe(true);
      expect(statSync(shim).mode & EXECUTABLE).toBe(EXECUTABLE);
      const ran = runShim(linked, environment);
      expect(ran.status, ran.stderr).toBe(0);
      expect(readFileSync(path.join(linked, MARKER), 'utf8')).toBe(linked);
      expect(existsSync(path.join(main, MARKER))).toBe(false);
      for (const name of readdirSync(path.dirname(shim))) {
        chmodSync(path.join(linked, HOOKS_PATH, name), NOT_EXECUTABLE);
      }
      const committed = probeCommit(linked, environment);
      expect(committed.status, committed.stderr).toBe(0);
      expect(committed.stderr).toContain(`'${SHIM}'`);
    },
    TIMEOUT_MS,
  );

  it(
    "[HK-06] husky's install outside a git checkout returns a message and does not throw",
    () => {
      const { folder, environment } = scratch();
      const installed = installHusky(folder, environment);
      expect(installed.status, installed.stderr).toBe(0);
      expect(installed.stdout.trim()).not.toBe('');
    },
    TIMEOUT_MS,
  );

  it('[HK-07] the pre-commit file holds no stash, reset or no-verify', () => {
    const hook = readFileSync(path.join(REPO_ROOT, HOOK_FILE), 'utf8');
    expect(hook).not.toMatch(/stash|reset|--no-verify/);
  });

  it('[HK-08] .husky/pre-push is exactly the one line that runs packages/tools/hooks/src/push.ts with --conditions=@better-effect/source, the hooks config file and "$@"', () => {
    expect(readFileSync(path.join(REPO_ROOT, PRE_PUSH_FILE), 'utf8')).toBe(`${PRE_PUSH_COMMAND}\n`);
  });

  it('[HK-09] the pre-push file holds no no-verify, stash or HUSKY=0', () => {
    const hook = readFileSync(path.join(REPO_ROOT, PRE_PUSH_FILE), 'utf8');
    expect(hook).not.toMatch(/--no-verify|stash|HUSKY=0/);
  });

  it('[HK-10] the lint scope of the hooks config accepts packages src and test files and tools/scripts and rejects violations fixtures and non-TypeScript files', () => {
    const settings = hookSettingsOf(path.join(REPO_ROOT, HOOKS_CONFIG_FILE));
    expect(settings).toBeDefined();
    if (settings === undefined) return;
    const scope = settings.lintScope;
    const accepted = [
      'packages/core/src/a.ts',
      'packages/core/test/nested/a.spec.ts',
      'tools/scripts/staged-checks.ts',
      'tools/lint-local/rule.ts',
      'tools/lint-fixtures/test/a.ts',
      'tools/lint-fixtures/clean/a.ts',
      'tools/rstest.config.ts',
      'ze-factory/domain/claims/src/a.ts',
      'ze-factory/contracts/model/test/a.spec.ts',
    ];
    const rejected = [
      'tools/lint-fixtures/violations/a.ts',
      'packages/core/README.md',
      'packages/core/package.json',
      'packages/core/src/a.js',
      'ze-factory/README.md',
      'ze-factory/contracts/model/package.json',
      'docs/example.ts',
      'src/a.ts',
    ];
    expect(accepted.filter((file) => !isLintTarget(file, scope))).toEqual([]);
    expect(rejected.filter((file) => isLintTarget(file, scope))).toEqual([]);
  });
  it('[HK-12] the lint scope accepts a TypeScript file directly under ze-factory and rejects a JavaScript file there (exceptional)', () => {
    const settings = hookSettingsOf(path.join(REPO_ROOT, HOOKS_CONFIG_FILE));
    expect(settings).toBeDefined();
    if (settings === undefined) return;
    expect(isLintTarget('ze-factory/a.ts', settings.lintScope)).toBe(true);
    expect(isLintTarget('ze-factory/a.js', settings.lintScope)).toBe(false);
    expect(isLintTarget('ze-factory/support/a.mts', settings.lintScope)).toBe(false);
  });

  it('[HK-11] the hooks config names the toolchain folder, the base, the push targets, the build project, the red scope script and the Oxlint config', () => {
    const settings = hookSettingsOf(path.join(REPO_ROOT, HOOKS_CONFIG_FILE));
    expect(settings).toMatchObject({
      binFolder: 'node_modules/.bin',
      base: 'origin/main',
      pushTargets: 'lint,typecheck',
      buildProject: 'lint',
      oxlintConfig: '.oxlintrc.json',
    });
    expect(existsSync(path.join(REPO_ROOT, settings?.redScopeScript ?? 'missing'))).toBe(true);
    expect(existsSync(path.join(REPO_ROOT, settings?.redScopeConfig ?? 'missing'))).toBe(true);
    const oxlintConfig: unknown =
      settings === undefined ? undefined : Reflect.get(settings, 'oxlintConfig');
    expect(
      existsSync(path.join(REPO_ROOT, typeof oxlintConfig === 'string' ? oxlintConfig : 'missing')),
    ).toBe(true);
  });

  it(
    '[HK-13] a push from a linked worktree that was prepared with HUSKY=0 runs the pre-push file there and stops when that file fails (valid)',
    () => {
      expect(pushFromWorktree('0')).toStrictEqual(STOPPED_PUSH);
    },
    TIMEOUT_MS,
  );

  it(
    '[HK-14] [regression] a push from a linked worktree that was prepared without HUSKY runs the pre-push file there and stops when that file fails (valid)',
    () => {
      expect(pushFromWorktree(undefined)).toStrictEqual(STOPPED_PUSH);
    },
    TIMEOUT_MS,
  );

  it(
    '[HK-15] [regression] the prepare script with HUSKY=0 outside a git checkout prints a message and exits with 0 (exceptional)',
    () => {
      const { folder, environment } = scratch();
      const prepared = runPrepare(folder, environment, '0');
      expect(prepared.status, prepared.stderr).toBe(0);
      expect(prepared.stdout.trim()).not.toBe('');
    },
    TIMEOUT_MS,
  );
});
