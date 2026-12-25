import { spawnSync } from 'node:child_process';
import { statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { hardenedEnvironment } from '../src/git-hardened.ts';
import type { ExecInput } from '@better-effect/zf-ports';
import { LAB_TEST_MS, commit, dropLab, makeLab, realExec, repo, sh } from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

const BASE = Object.freeze({
  PATH: '/usr/bin',
  HOME: '/home/x',
  GIT_DIR: '/other',
  GIT_CONFIG_COUNT: '1',
  GIT_EXTERNAL_DIFF: '/bin/evil',
  GH_TOKEN: 'secret',
  NODE_OPTIONS: '--require /x.js',
  SSH_AUTH_SOCK: '/tmp/agent',
  HTTPS_PROXY: 'http://proxy',
});

describe('git environment: unit tests generated from this BDD description: Given a runner environment that holds repository variables, tokens and node options, When a git call builds its environment, Then only the named variables are kept and the fixed words are set (ZGE-01), a call with a foreign GIT_DIR and GIT_INDEX_FILE still reads the right worktree (ZGE-02), a status of the runner leaves the index of the worktree untouched (ZGE-03), and a network call keeps the ssh agent and sets the one allowed protocol and the pinned ssh command (ZGE-04), and a caller env can add only the named variables and never changes a hardened one (ZGE-05), and the git identity of the base reaches a commit and an empty one is dropped (ZGE-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it('[ZGE-01] a local call keeps PATH and HOME, drops every other key of the base and sets the fixed words (valid)', () => {
    const env = hardenedEnvironment(BASE);
    const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
    expect(set).toStrictEqual({
      PATH: '/usr/bin',
      HOME: '/home/x',
      LC_ALL: 'C',
      GIT_TERMINAL_PROMPT: '0',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_NO_LAZY_FETCH: '1',
    });
    const dropped = [
      'GIT_DIR',
      'GIT_CONFIG_COUNT',
      'GIT_EXTERNAL_DIFF',
      'GH_TOKEN',
      'NODE_OPTIONS',
    ];
    for (const key of [...dropped, 'SSH_AUTH_SOCK', 'HTTPS_PROXY', 'GIT_INDEX_FILE']) {
      expect(Object.hasOwn(env, key) && env[key] === undefined).toBe(true);
    }
  });

  it(
    '[ZGE-02] a runner environment with a foreign GIT_DIR and GIT_INDEX_FILE reads the right worktree (invalid)',
    async () => {
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const wt = path.join(lab.root, 'wt');
      sh(lab, main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
      const other = repo(lab, 'other');
      commit(lab, other, 'o.txt', 'o\n', 'foreign');
      const env = {
        ...lab.env,
        GIT_DIR: path.join(other, '.git'),
        GIT_INDEX_FILE: path.join(other, '.git', 'index'),
      };
      const git = gitPort({ mainClone: main, exec: realExec(env), env });
      writeFileSync(path.join(wt, 'new.txt'), 'x\n');
      const status = await run(git.status(wt));
      expect(status.kind === 'ok' ? status.value : status.kind).toStrictEqual(['?? new.txt']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGE-03] a stat-dirty file leaves the index of the worktree untouched after a status of the runner (exceptional)',
    async () => {
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const wt = path.join(lab.root, 'wt');
      sh(lab, main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
      const index = path.join(sh(lab, wt, 'rev-parse', '--absolute-git-dir'), 'index');
      const later = new Date(Date.now() + 5000);
      utimesSync(path.join(wt, 'f.txt'), later, later);
      const before = statSync(index).mtimeMs;
      const git = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
      await run(git.status(wt));
      expect(statSync(index).mtimeMs).toBe(before);
      const control = spawnSync('git', ['status', '--porcelain'], {
        cwd: wt,
        env: { ...lab.env },
      });
      expect(control.status).toBe(0);
      expect(statSync(index).mtimeMs).toBeGreaterThan(before);
    },
    LAB_TEST_MS,
  );

  it('[ZGE-04] a network call keeps the ssh agent and the proxies, sets the allowed protocol and the ssh command, and keeps no token for any protocol (valid)', () => {
    const ssh = hardenedEnvironment(BASE, { protocol: 'ssh', sshCommand: 'ssh -i /k' });
    expect(ssh['SSH_AUTH_SOCK']).toBe('/tmp/agent');
    expect(ssh['HTTPS_PROXY']).toBe('http://proxy');
    expect(ssh['GIT_ALLOW_PROTOCOL']).toBe('ssh');
    expect(ssh['GIT_SSH_COMMAND']).toBe('ssh -i /k');
    expect(ssh['GH_TOKEN']).toBeUndefined();
    const https = hardenedEnvironment(BASE, { protocol: 'https' });
    expect(https['GH_TOKEN']).toBeUndefined();
    expect(https['GITHUB_TOKEN']).toBeUndefined();
    expect(https['GIT_ALLOW_PROTOCOL']).toBe('https');
    expect(https['GIT_SSH_COMMAND']).toBeUndefined();
    const file = hardenedEnvironment(BASE, { protocol: 'file' });
    expect(file['GIT_ALLOW_PROTOCOL']).toBe('file');
    expect(file['SSH_AUTH_SOCK']).toBe('/tmp/agent');
  });

  it(
    '[ZGE-05] the env of the port never changes a hardened variable, a token or a ssh command in a push by sha, and a push by sha carries no per-call variable (invalid)',
    async () => {
      const seen: ExecInput[] = [];
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const git = gitPort({
        mainClone: main,
        exec: realExec(lab.env, seen),
        env: {
          ...lab.env,
          LC_ALL: 'de',
          GIT_TERMINAL_PROMPT: '1',
          GIT_SSH_COMMAND: '/bin/evil',
          GIT_ALLOW_PROTOCOL: 'ext',
          GH_TOKEN: 'secret',
          GITHUB_TOKEN: 'secret',
        },
        network: { kind: 'url', url: path.join(lab.root, 'nowhere.git') },
      });
      const sha = sh(lab, main, 'rev-parse', 'HEAD');
      const url = path.join(lab.root, 'nowhere.git');
      sh(lab, main, 'remote', 'add', 'origin', url);
      await run(git.pushSha({ sha, branch: 'issue-1' }));
      const call = seen.find((input) => input.args.includes('push'));
      const env = call?.env ?? {};
      expect(env['LC_ALL']).toBe('C');
      expect(env['GIT_TERMINAL_PROMPT']).toBe('0');
      expect(env['GIT_SSH_COMMAND']).not.toBe('/bin/evil');
      expect(env['GIT_ALLOW_PROTOCOL']).not.toBe('ext');
      expect(env['GH_TOKEN']).toBeUndefined();
      expect(env['GITHUB_TOKEN']).toBeUndefined();
      expect(env['NX_CACHE_DIRECTORY']).toBeUndefined();
      expect(env['GIT_INDEX_FILE']).toBeUndefined();
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGE-06] the author and committer of the base env are kept and made the commit of the port, and an empty or missing identity variable is not set (valid, invalid)',
    async () => {
      const env = hardenedEnvironment({
        ...BASE,
        GIT_AUTHOR_NAME: 'Ann',
        GIT_AUTHOR_EMAIL: 'ann@example.test',
        GIT_COMMITTER_NAME: '',
      });
      expect(env['GIT_AUTHOR_NAME']).toBe('Ann');
      expect(env['GIT_AUTHOR_EMAIL']).toBe('ann@example.test');
      expect(env['GIT_COMMITTER_NAME']).toBeUndefined();
      expect(env['GIT_COMMITTER_EMAIL']).toBeUndefined();
      const main = repo(lab, 'main');
      commit(lab, main, 'f.txt', 'one\n', 'first');
      const own = {
        ...lab.env,
        GIT_AUTHOR_NAME: 'Robot',
        GIT_AUTHOR_EMAIL: 'robot@example.test',
        GIT_COMMITTER_NAME: 'Runner',
        GIT_COMMITTER_EMAIL: 'runner@example.test',
      };
      const git = gitPort({ mainClone: main, exec: realExec(own), env: own });
      writeFileSync(path.join(main, 'f.txt'), 'two\n');
      sh(lab, main, 'add', 'f.txt');
      const made = await run(git.commitStaged(main, 'by the port'));
      expect(made.kind).toBe('ok');
      expect(sh(lab, main, 'log', '-1', '--format=%an <%ae> %cn <%ce>')).toBe(
        'Robot <robot@example.test> Runner <runner@example.test>',
      );
    },
    LAB_TEST_MS,
  );
});
