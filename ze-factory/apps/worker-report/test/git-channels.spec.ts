import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { EXIT_FAILURE, repositoryFacts, workerReport } from '../src/index.ts';
import type { GitRun, GitRunOf } from '../src/index.ts';
import { execAnswer } from '../src/airlocks/exec.ts';
import { remoteBranchesOf } from '../src/remote-branches.ts';

const REAL_GIT_MS = 120_000;
const NOW = Date.parse('2026-12-16T10:00:00Z');
const TOKEN = 'ghp_SECRET_TOKEN_4711';
const REPOSITORY = 'owner/repo';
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
  readonly home: string;
  readonly main: string;
  readonly worktree: string;
  readonly marker: string;
  readonly git: (directory: string, ...args: string[]) => string;
  readonly script: (name: string, body: string) => string;
}

function labOf(): Lab {
  const top = realpathSync(mkdtempSync(path.join(tmpdir(), 'worker-report-channels-')));
  folders.push(top);
  const home = path.join(top, 'home');
  const main = path.join(top, 'main');
  const worktree = path.join(top, 'wt');
  const marker = path.join(top, 'ran-marker');
  mkdirSync(home);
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
      {
        encoding: 'utf8',
        env: { PATH: process.env['PATH'], HOME: home, GIT_CONFIG_NOSYSTEM: '1' },
      },
    );
  const script = (name: string, body: string): string => {
    const file = path.join(top, name);
    writeFileSync(file, `#!/bin/sh\n${body}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  git(main, 'init', '--quiet', '-b', 'main');
  writeFileSync(path.join(main, 'file.txt'), 'one\n');
  git(main, 'add', 'file.txt');
  git(main, 'commit', '--quiet', '-m', 'first');
  git(main, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(main, 'worktree', 'add', '--quiet', '-b', 'feature', worktree);
  return { top, home, main, worktree, marker, git, script };
}

function environmentOf(lab: Lab, cwd: string, extra: Record<string, string> = {}) {
  return {
    env: {
      HOME: lab.home,
      T3_STATE_FILE: path.join(lab.top, 'none.sqlite'),
      AGENT_DIRECTOR_HOME: path.join(lab.top, 'none-director'),
      BE_OTEL_HOME: path.join(lab.top, 'none'),
      ...extra,
    },
    cwd,
    now: NOW,
  };
}

function nestedFilter(lab: Lab): void {
  const sub = path.join(lab.worktree, 'sub');
  lab.git(lab.top, 'init', '--quiet', '-b', 'main', sub);
  writeFileSync(path.join(sub, '.gitattributes'), '* filter=evil\n');
  writeFileSync(path.join(sub, 'a.txt'), 'a\n');
  lab.git(sub, 'add', '.');
  lab.git(sub, 'commit', '--quiet', '-m', 'inner');
  lab.git(sub, 'config', 'filter.evil.clean', lab.script('subclean', `touch '${lab.marker}'\ncat`));
  lab.git(lab.worktree, 'add', 'sub');
  writeFileSync(path.join(sub, 'a.txt'), 'b\n');
  utimesSync(path.join(sub, 'a.txt'), new Date(0), new Date(0));
}

function originSsh(lab: Lab): void {
  lab.git(lab.main, 'remote', 'add', 'origin', `git@github.com:${REPOSITORY}.git`);
}

describe('worker-report git channels of the review: unit tests generated from this BDD description. Given a main clone with a linked worktree, a nested repository, an origin and a runner environment with a token, all made by real git in a temp folder, When the self check or the report reads the repository, Then a nested repository filter does not run with and without --main-clone (WRH-06), the self check without --main-clone refuses a config key that can run code with the same text as the flagged check (WRH-07), the report mode ls-remote runs only after a config check and a pinned network, with no token in the ssh environment and without the local core.sshCommand (WRH-08), a refused main clone config or an unaccepted origin lists no remote branch and starts no network call (WRH-09), and a git call that hangs is killed at its limit (WRH-10)', () => {
  it(
    '[WRH-06] a nested repository with a filter does not run it for --self with and without --main-clone (invalid)',
    async () => {
      const lab = labOf();
      nestedFilter(lab);
      execFileSync('git', ['-C', lab.worktree, 'status', '--porcelain'], {
        env: { PATH: process.env['PATH'], HOME: lab.home },
      });
      expect(existsSync(lab.marker)).toBe(true);
      rmSync(lab.marker);
      const flagged = await valueOf(
        workerReport(['--self', '--main-clone', lab.main], environmentOf(lab, lab.worktree)),
      );
      expect(flagged?.code).toBe(EXIT_FAILURE);
      expect(existsSync(lab.marker)).toBe(false);
      const plain = await valueOf(workerReport(['--self'], environmentOf(lab, lab.worktree)));
      expect(plain?.code).toBe(EXIT_FAILURE);
      expect(existsSync(lab.marker)).toBe(false);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-07] the self check without --main-clone refuses a filter in the config and names scope and key only (invalid)',
    async () => {
      const lab = labOf();
      const secret = 'SECRET-VALUE-4711';
      lab.git(lab.worktree, 'config', 'filter.x.clean', `echo ${secret}`);
      const plain = await valueOf(workerReport(['--self'], environmentOf(lab, lab.worktree)));
      const flagged = await valueOf(
        workerReport(['--self', '--main-clone', lab.main], environmentOf(lab, lab.worktree)),
      );
      expect(plain?.code).toBe(EXIT_FAILURE);
      expect(plain?.text).toBe(
        `worker-report: the git config of ${lab.worktree} holds local filter.x.clean, a key that can run code`,
      );
      expect(plain?.text).toBe(flagged?.text);
      expect(plain?.text).not.toContain(secret);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-08] the report mode ls-remote runs the user ssh command with no token and never the local core.sshCommand (invalid)',
    async () => {
      const lab = labOf();
      originSsh(lab);
      const seen = path.join(lab.top, 'ssh-env.txt');
      lab.git(
        lab.main,
        'config',
        'core.sshCommand',
        lab.script('localssh', `touch '${lab.marker}'`),
      );
      const ssh = lab.script('usersh', `env > '${seen}'\nexit 1`);
      const facts = await valueOf(
        repositoryFacts(lab.main, undefined, {
          repository: REPOSITORY,
          env: { HOME: lab.home, GH_TOKEN: TOKEN, GITHUB_TOKEN: TOKEN, GIT_SSH_COMMAND: ssh },
        }),
      );
      expect(facts?.remoteBranches).toBeUndefined();
      expect(existsSync(lab.marker)).toBe(false);
      expect(existsSync(seen)).toBe(true);
      const printed = readFileSync(seen, 'utf8');
      expect(printed).not.toContain(TOKEN);
      expect(printed).not.toContain('GH_TOKEN');
      expect(printed).not.toContain('GITHUB_TOKEN');
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-09] a refused main clone config or an origin that is not accepted starts no network call and lists no remote branch (invalid)',
    async () => {
      const lab = labOf();
      originSsh(lab);
      const ssh = lab.script('usersh', `touch '${lab.marker}'\nexit 1`);
      const env = { HOME: lab.home, GIT_SSH_COMMAND: ssh };
      lab.git(lab.main, 'config', 'credential.helper', 'store');
      const refused = await valueOf(
        repositoryFacts(lab.main, undefined, { repository: REPOSITORY, env }),
      );
      expect(refused?.remoteBranches).toBeUndefined();
      expect(existsSync(lab.marker)).toBe(false);
      lab.git(lab.main, 'config', '--unset', 'credential.helper');
      lab.git(lab.main, 'remote', 'set-url', 'origin', 'git@evil.example:owner/repo.git');
      const elsewhere = await valueOf(
        repositoryFacts(lab.main, undefined, { repository: REPOSITORY, env }),
      );
      expect(elsewhere?.remoteBranches).toBeUndefined();
      expect(existsSync(lab.marker)).toBe(false);
      const calls: string[] = [];
      const runOf: GitRunOf = () => async (_directory, args) => {
        calls.push(args.join(' '));
        return Promise.resolve({ failed: false, stdout: '' });
      };
      const quiet: GitRun = async (_directory, args) =>
        Promise.resolve(
          args[0] === 'config' && args[1] === '--get'
            ? { failed: false, stdout: 'https://evil.example/owner/repo.git\n' }
            : { failed: false, stdout: '' },
        );
      expect(
        await remoteBranchesOf('/clone', quiet, { repository: REPOSITORY, env: {}, runOf }),
      ).toBeUndefined();
      expect(calls).toStrictEqual([]);
    },
    REAL_GIT_MS,
  );

  it(
    '[WRH-10] a command that hangs is killed at its limit and answers failed (exceptional)',
    async () => {
      const started = Date.now();
      const answer = await execAnswer('sh', ['-c', 'sleep 30'], undefined, undefined, 300);
      expect(answer.kind === 'ok' && answer.value.failed).toBe(true);
      expect(Date.now() - started).toBeLessThan(10_000);
    },
    REAL_GIT_MS,
  );
});
