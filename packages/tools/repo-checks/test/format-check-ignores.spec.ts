import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const OXFMT_BIN = path.join(REPO_ROOT, 'node_modules/.bin/oxfmt');
const SHIPPED_CONFIG_FILES: readonly string[] = Object.freeze(['.gitignore', '.oxfmtrc.json']);
const FORMATTED_SOURCE = 'export const neat = 1;\n';
const UNFORMATTED_SOURCE = 'export const rough={answer:1}\n';
const CHECK_TIMEOUT_MS = 30_000;

const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function checkFormatWith(unformattedFile: string): { status: number | null; output: string } {
  const folder = mkdtempSync(path.join(tmpdir(), 'format-check-ignores-'));
  folders.push(folder);
  const repository = path.join(folder, 'repository');
  mkdirSync(repository);
  const environment = isolatedGitEnvironment(path.join(folder, 'home'));
  fixtureGit(repository, ['init', '--quiet'], environment);
  for (const name of SHIPPED_CONFIG_FILES) {
    copyFileSync(path.join(REPO_ROOT, name), path.join(repository, name));
  }
  writeTree(repository, {
    'src/neat.ts': FORMATTED_SOURCE,
    [unformattedFile]: UNFORMATTED_SOURCE,
  });
  const result = spawnSync(OXFMT_BIN, ['--check', '.'], {
    cwd: repository,
    env: environment,
    encoding: 'utf8',
    timeout: CHECK_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('the format check in a worktree', () => {
  it('[FCI-01] reports no unformatted file of an untracked .nx-cache folder', () => {
    const run = checkFormatWith('.nx-cache/1234/outputs/made.ts');

    expect(run.status, run.output).toBe(0);
    expect(run.output).not.toContain('.nx-cache');
  });

  it('[FCI-02] [regression] reports no unformatted file of the .nx folder', () => {
    const run = checkFormatWith('.nx/cache/outputs/made.ts');

    expect(run.status, run.output).toBe(0);
  });

  it('[FCI-03] [regression] reports an unformatted source file by name', () => {
    const run = checkFormatWith('src/rough.ts');

    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('src/rough.ts');
  });
});
