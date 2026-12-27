import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT_FAILURE, workerReport } from '../src/index.ts';

const REAL_GIT_MS = 60_000;
const NOW = Date.parse('2026-12-16T10:00:00Z');
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

async function valueOf<A>(target: Op<A>): Promise<A | undefined> {
  const result = await run(target);
  return result.kind === 'ok' ? result.value : undefined;
}

function repositoryOf(): { readonly folder: string; readonly git: (...args: string[]) => string } {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'worker-report-tracked-')));
  folders.push(folder);
  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      [
        '-C',
        folder,
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@t',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { encoding: 'utf8' },
    );
  git('init', '--quiet', '-b', 'main');
  writeFileSync(path.join(folder, 'file.txt'), 'one\n');
  git('add', 'file.txt');
  git('commit', '--quiet', '-m', 'first');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { folder, git };
}

function environmentOf(folder: string) {
  return {
    env: {
      T3_STATE_FILE: path.join(folder, 'none.sqlite'),
      AGENT_DIRECTOR_HOME: path.join(folder, 'none-director'),
      BE_OTEL_HOME: path.join(folder, 'none'),
    },
    cwd: folder,
    now: NOW,
  };
}

describe('worker-report --self --tracked-only: unit tests generated from this BDD description. Given a git worktree with real git, When the self check runs with --tracked-only, Then an untracked file does not make the worktree not clean (WRT-01), a changed tracked file does and the report names it (WRT-02), and without the flag an untracked file still makes it not clean (WRT-03), and a commit that is not pushed does (WRT-04), also when only the wip branch of an issue holds it, while a branch of a person such as wip/feat/x counts as pushed (WRT-05)', () => {
  it(
    '[WRT-01] an untracked scratch note does not make the worktree not clean with --tracked-only (valid)',
    async () => {
      const { folder } = repositoryOf();
      writeFileSync(path.join(folder, 'note.md'), 'a scratch note\n');
      const outcome = await valueOf(
        workerReport(['--self', '--tracked-only'], environmentOf(folder)),
      );
      expect(outcome?.code).toBe(0);
      expect(outcome?.text).toBe(`worker-report: clean (${folder})`);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRT-02] a changed tracked file makes the worktree not clean with --tracked-only and the report names it (invalid)',
    async () => {
      const { folder } = repositoryOf();
      writeFileSync(path.join(folder, 'file.txt'), 'two\n');
      writeFileSync(path.join(folder, 'note.md'), 'a scratch note\n');
      const outcome = await valueOf(
        workerReport(['--self', '--tracked-only'], environmentOf(folder)),
      );
      expect(outcome?.code).toBe(EXIT_FAILURE);
      expect(outcome?.text).toBe(
        [`worker-report: not clean (${folder})`, '  files not committed: 1', '    file.txt'].join(
          '\n',
        ),
      );
    },
    REAL_GIT_MS,
  );

  it(
    '[WRT-03] without the flag an untracked file still makes the worktree not clean (invalid)',
    async () => {
      const { folder } = repositoryOf();
      writeFileSync(path.join(folder, 'note.md'), 'a scratch note\n');
      const outcome = await valueOf(workerReport(['--self'], environmentOf(folder)));
      expect(outcome?.code).toBe(EXIT_FAILURE);
      expect(outcome?.text).toContain('files not committed: 1');
    },
    REAL_GIT_MS,
  );

  it(
    '[WRT-04] a commit that origin does not hold makes the worktree not clean with --tracked-only (invalid)',
    async () => {
      const { folder, git } = repositoryOf();
      writeFileSync(path.join(folder, 'file.txt'), 'two\n');
      git('commit', '--quiet', '-am', 'second');
      const outcome = await valueOf(
        workerReport(['--self', '--tracked-only'], environmentOf(folder)),
      );
      expect(outcome?.code).toBe(EXIT_FAILURE);
      expect(outcome?.text).toContain('commits not pushed: 1');
    },
    REAL_GIT_MS,
  );

  it(
    '[WRT-05] a commit that only the wip branch of an issue holds is not pushed, and one on another branch is (valid, invalid)',
    async () => {
      const { folder, git } = repositoryOf();
      writeFileSync(path.join(folder, 'file.txt'), 'two\n');
      git('commit', '--quiet', '-am', 'second');
      git('update-ref', 'refs/remotes/origin/wip/4923', 'HEAD');
      const kept = await valueOf(workerReport(['--self'], environmentOf(folder)));
      expect(kept?.code).toBe(EXIT_FAILURE);
      expect(kept?.text).toContain('commits not pushed: 1');
      git('update-ref', 'refs/remotes/origin/wip/feat/x', 'HEAD');
      const pushed = await valueOf(workerReport(['--self'], environmentOf(folder)));
      expect(pushed?.code).toBe(0);
    },
    REAL_GIT_MS,
  );
});
