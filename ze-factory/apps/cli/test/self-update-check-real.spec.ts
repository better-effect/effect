import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { checkNewCode } from '@better-effect/zf-director';
import { gitPort } from '@better-effect/zf-git';
import { execOf } from '@better-effect/zf-host-node';
import { serialLock } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';

const ENVIRONMENT = Object.freeze({
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
});
const CASE_MS = 60_000;

function sh(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: ENVIRONMENT });
}

function withoutPnpm(ran: string[]): Exec {
  const real = execOf(ENVIRONMENT);
  return (input) => {
    if (input.command !== 'pnpm') return real(input);
    ran.push(input.args.join(' '));
    return async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }));
  };
}

const place = { root: '' };

beforeEach(() => {
  place.root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zf-self-update-')));
});

afterEach(() => {
  rmSync(place.root, { recursive: true, force: true });
});

describe('self update check with real git: unit tests generated from this BDD description: Given a real clone and a check folder that a cut removal left with no .git file but still registered, or that git never knew, When the next check runs, Then it removes what is left, checks the new code and leaves neither the folder nor its registration', () => {
  it(
    '[ADSU-50] a half removed check folder never blocks the next check (exceptional)',
    async () => {
      const main = path.join(place.root, 'main');
      const folder = path.join(main, '.worktrees', 'self-update-check');
      sh(place.root, 'init', '-q', '-b', 'main', main);
      const words = ['-c', 'user.name=T', '-c', 'user.email=t@example.test'];
      sh(main, ...words, 'commit', '-q', '--allow-empty', '-m', 'first');
      const sha = sh(main, 'rev-parse', 'HEAD').trim();
      const ran: string[] = [];
      const exec = withoutPnpm(ran);
      const git = gitPort({ mainClone: main, exec });
      const ports = { git, exec, lock: serialLock(), folder, baseRef: 'main' };
      sh(main, 'worktree', 'add', '-q', '--detach', folder, sha);
      writeFileSync(path.join(folder, 'left.txt'), 'left');
      rmSync(path.join(folder, '.git'));
      expect(await run(checkNewCode(ports))).toStrictEqual(ok({ sha, problems: [] }));
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, 'left.txt'), 'left');
      expect(await run(checkNewCode(ports))).toStrictEqual(ok({ sha, problems: [] }));
      expect(ran).toHaveLength(4);
      expect(existsSync(folder)).toBe(false);
      expect(sh(main, 'worktree', 'list').trim().split('\n')).toHaveLength(1);
    },
    CASE_MS,
  );
});
