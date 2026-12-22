import { spawnSync } from 'node:child_process';
import { statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import { hardenedEnvironment } from '../src/git-hardened.ts';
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

describe('git environment: unit tests generated from this BDD description: Given a runner environment that holds repository variables, tokens and node options, When a git call builds its environment, Then only the named variables are kept and the fixed words are set (ZGE-01), a call with a foreign GIT_DIR and GIT_INDEX_FILE still reads the right worktree (ZGE-02), a status of the runner leaves the index of the worktree untouched (ZGE-03), and a network call keeps the ssh agent and sets the one allowed protocol and the pinned ssh command (ZGE-04)', () => {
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

  it('[ZGE-04] a network call keeps the ssh agent and the proxies, sets the allowed protocol and the ssh command, and for https keeps the tokens (valid)', () => {
    const ssh = hardenedEnvironment(BASE, { protocol: 'ssh', sshCommand: 'ssh -i /k' });
    expect(ssh['SSH_AUTH_SOCK']).toBe('/tmp/agent');
    expect(ssh['HTTPS_PROXY']).toBe('http://proxy');
    expect(ssh['GIT_ALLOW_PROTOCOL']).toBe('ssh');
    expect(ssh['GIT_SSH_COMMAND']).toBe('ssh -i /k');
    expect(ssh['GH_TOKEN']).toBeUndefined();
    const https = hardenedEnvironment(BASE, { protocol: 'https' });
    expect(https['GH_TOKEN']).toBe('secret');
    expect(https['GIT_ALLOW_PROTOCOL']).toBe('https');
    expect(https['GIT_SSH_COMMAND']).toBeUndefined();
    const file = hardenedEnvironment(BASE, { protocol: 'file' });
    expect(file['GIT_ALLOW_PROTOCOL']).toBe('file');
    expect(file['SSH_AUTH_SOCK']).toBe('/tmp/agent');
  });
});
