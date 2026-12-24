import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT_FAILURE, EXIT_PASS, workerReport } from '../src/index.ts';

const REAL_GIT_MS = 120_000;
const NOW = Date.parse('2026-12-16T10:00:00Z');
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

async function valueOf<A>(target: Op<A>): Promise<A | undefined> {
  const result = await run(target);
  return result.kind === 'ok' ? result.value : undefined;
}

interface Lab {
  readonly top: string;
  readonly main: string;
  readonly worktree: string;
  readonly git: (directory: string, ...args: string[]) => string;
}

function labOf(): Lab {
  const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'worker-report-hardened-')));
  folders.push(top);
  const main = path.join(top, 'main');
  const worktree = path.join(top, 'wt');
  mkdirSync(main);
  const git = (directory: string, ...args: string[]): string =>
    execFileSync(
      'git',
      [
        '-C',
        directory,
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
  git(main, 'init', '--quiet', '-b', 'main');
  writeFileSync(path.join(main, 'file.txt'), 'one\n');
  git(main, 'add', 'file.txt');
  git(main, 'commit', '--quiet', '-m', 'first');
  git(main, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(main, 'worktree', 'add', '--quiet', '-b', 'feature', worktree);
  return { top, main, worktree, git };
}

function environmentOf(lab: Lab, cwd: string, extra: Record<string, string> = {}) {
  return {
    env: {
      T3_STATE_FILE: path.join(lab.top, 'none.sqlite'),
      AGENT_DIRECTOR_HOME: path.join(lab.top, 'none-director'),
      BE_OTEL_HOME: path.join(lab.top, 'none'),
      ...extra,
    },
    cwd,
    now: NOW,
  };
}

function markerHook(lab: Lab): string {
  const marker = path.join(lab.top, 'ran-marker');
  const script = path.join(lab.top, 'hook.sh');
  writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\nprintf '\\0'\n`);
  chmodSync(script, 0o755);
  lab.git(lab.main, 'config', 'extensions.worktreeConfig', 'true');
  lab.git(lab.worktree, 'config', '--worktree', 'core.fsmonitor', script);
  return marker;
}

describe('worker-report --self --main-clone: unit tests generated from this BDD description. Given a main clone with a linked worktree made by real git, When the self check runs with --main-clone, Then a core.fsmonitor program in the worktree config does not run and the report is clean (WRH-01), a config key that can run code makes the worktree not clean and the text names scope and key without a value (WRH-02), a .git pointer that the main clone does not list is refused (WRH-03), a clean pushed worktree passes with GIT_DIR and GIT_INDEX_FILE in the runner environment (WRH-04), and without the flag the discovery still runs with the hardened words (WRH-05)', () => {
  it(
    '[WRH-01] a core.fsmonitor program in the worktree config does not run and the report is clean (valid)',
    async () => {
      const lab = labOf();
      const marker = markerHook(lab);
      spawnSync('git', ['-C', lab.worktree, 'status', '--porcelain'], { encoding: 'utf8' });
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);
      const outcome = await valueOf(
        workerReport(['--self', '--main-clone', lab.main], environmentOf(lab, lab.worktree)),
      );
      expect(outcome?.code).toBe(EXIT_PASS);
      expect(outcome?.text).toBe(`worker-report: clean (${lab.worktree})`);
      expect(existsSync(marker)).toBe(false);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-02] a filter clean command in the git config makes the worktree not clean and the text holds scope and key only (invalid)',
    async () => {
      const lab = labOf();
      const secret = 'SECRET-VALUE-4711';
      lab.git(lab.worktree, 'config', 'filter.x.clean', `echo ${secret}`);
      const outcome = await valueOf(
        workerReport(['--self', '--main-clone', lab.main], environmentOf(lab, lab.worktree)),
      );
      expect(outcome?.code).toBe(EXIT_FAILURE);
      expect(outcome?.text).toBe(
        `worker-report: the git config of ${lab.worktree} holds local filter.x.clean, a key that can run code`,
      );
      expect(outcome?.text).not.toContain(secret);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-03] a folder whose .git pointer the main clone does not list is refused (invalid)',
    async () => {
      const lab = labOf();
      const forged = path.join(lab.top, 'forged');
      mkdirSync(forged);
      writeFileSync(
        path.join(forged, '.git'),
        `gitdir: ${path.join(lab.main, '.git', 'worktrees', 'wt')}\n`,
      );
      const outcome = await valueOf(
        workerReport(['--self', '--main-clone', lab.main], environmentOf(lab, forged)),
      );
      expect(outcome?.code).toBe(EXIT_FAILURE);
      expect(outcome?.text).toBe(`worker-report: the main clone lists no git folder for ${forged}`);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-04] a clean pushed worktree passes although the runner environment holds GIT_DIR and GIT_INDEX_FILE (valid)',
    async () => {
      const lab = labOf();
      const other = path.join(lab.top, 'other');
      mkdirSync(other);
      const outcome = await valueOf(
        workerReport(
          ['--self', '--main-clone', lab.main],
          environmentOf(lab, lab.worktree, {
            GIT_DIR: other,
            GIT_INDEX_FILE: path.join(other, 'index'),
            GIT_WORK_TREE: other,
          }),
        ),
      );
      expect(outcome?.code).toBe(EXIT_PASS);
      expect(outcome?.text).toBe(`worker-report: clean (${lab.worktree})`);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-05] without --main-clone the discovery runs with the hardened words and the fsmonitor program does not run (exceptional)',
    async () => {
      const lab = labOf();
      const marker = markerHook(lab);
      const outcome = await valueOf(workerReport(['--self'], environmentOf(lab, lab.worktree)));
      expect(outcome?.code).toBe(EXIT_PASS);
      expect(outcome?.text).toBe(`worker-report: clean (${lab.worktree})`);
      expect(existsSync(marker)).toBe(false);
    },
    REAL_GIT_MS,
  );
});
