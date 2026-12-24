import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { acceptedOrigin, protocolOf, refspecOf, withoutUserinfo } from '../src/git-network.ts';
import { gitPort } from '../src/index.ts';
import type { GitNetwork } from '../src/index.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  markersOf,
  realExec,
  repo,
  script,
  sh,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

interface World {
  readonly main: string;
  readonly remote: string;
  readonly other: string;
  readonly git: (network: GitNetwork, env?: Record<string, string>) => GitPort;
}

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const other = path.join(lab.root, 'other');
  sh(lab, lab.root, 'clone', '-q', remote, other);
  const git = (network: GitNetwork, env: Record<string, string> = {}): GitPort => {
    const base = { ...lab.env, ...env };
    return gitPort({ mainClone: main, exec: realExec(base), env: base, network });
  };
  return { main, remote, other, git };
}

function messageOf(result: {
  readonly kind: string;
  readonly error?: { readonly message: string };
}): string {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('git network calls: unit tests generated from this BDD description: Given a main clone whose origin url and local config a model could have written, When the runner fetches or reads the remote head, Then only the origin url of the repository is used, with one allowed protocol and the pinned ssh command (ZGN-01 to ZGN-04), a fetch updates and prunes the remote branches of the clone (ZGN-05), and a port with no network fails every network call (ZGN-06)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it('[ZGN-01] the three github forms of the repository are accepted case-blind and give the protocol (valid)', () => {
    expect(acceptedOrigin('o/r', 'git@github.com:o/r.git')).toBe(true);
    expect(acceptedOrigin('o/r', 'https://github.com/O/R')).toBe(true);
    expect(acceptedOrigin('o/r', 'ssh://git@github.com/o/r.git')).toBe(true);
    expect(protocolOf('git@github.com:o/r.git')).toBe('ssh');
    expect(protocolOf('https://github.com/o/r')).toBe('https');
    expect(protocolOf('ssh://git@github.com/o/r')).toBe('ssh');
    expect(protocolOf('/tmp/x/remote.git')).toBe('file');
    expect(refspecOf(undefined)).toBe('+refs/heads/*:refs/remotes/origin/*');
    expect(refspecOf('issue-7')).toBe('+refs/heads/issue-7:refs/remotes/origin/issue-7');
    expect(refspecOf('pull/5/head')).toBe('pull/5/head');
  });

  it(
    '[ZGN-02] an origin of another host, another repository or with a password fails fetch and remoteHead with the url without userinfo (invalid)',
    async () => {
      const world = build(lab);
      const urls = [
        'https://example.test/o/r.git',
        'git@github.com:other/r.git',
        'https://user:token@github.com/o/r.git',
      ];
      for (const url of urls) {
        sh(lab, world.main, 'config', 'remote.origin.url', url);
        const port = world.git({ kind: 'repository', repository: 'o/r' });
        const shown = withoutUserinfo(url);
        const calls: readonly Op<unknown, GitError>[] = [port.fetch(), port.remoteHead('issue-1')];
        for (const call of calls) {
          const text = messageOf(await run(call));
          expect(text).toBe(`remote-refused-url: ${shown}`);
          expect(text).not.toContain('token');
        }
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGN-03] a global rewrite of the url to the ext transport runs nothing because only the file protocol is allowed (invalid)',
    async () => {
      const world = build(lab);
      const marker = script(lab, 'ext');
      const url = `file://${world.remote}`;
      writeFileSync(
        path.join(lab.home, '.gitconfig'),
        `[protocol "ext"]\n\tallow = always\n[url "ext::${marker} %S"]\n\tinsteadOf = ${url}\n`,
      );
      const control = spawnSync('git', ['ls-remote', url], {
        cwd: world.main,
        env: { ...lab.env, GIT_CONFIG_GLOBAL: path.join(lab.home, '.gitconfig') },
        encoding: 'utf8',
      });
      expect(control.status).not.toBeNull();
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      const port = world.git({ kind: 'url', url });
      const fetched = await run(port.fetch());
      expect(fetched.kind).toBe('failure');
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGN-04] a local core.sshCommand is not run, the pinned ssh command is (invalid)',
    async () => {
      const world = build(lab);
      const local = script(lab, 'local', 'exit 1');
      const pinned = script(lab, 'pinned', 'exit 1');
      sh(lab, world.main, 'config', 'core.sshCommand', local);
      const control = spawnSync('git', ['ls-remote', 'ssh://git@example.invalid/x.git'], {
        cwd: world.main,
        env: { ...lab.env },
        encoding: 'utf8',
      });
      expect(control.status).not.toBe(0);
      expect([...new Set(markersOf(lab))]).toStrictEqual(['local']);
      writeFileSync(lab.markers, '');
      sh(lab, world.main, 'config', 'remote.origin.url', 'ssh://git@github.com/o/r.git');
      const port = world.git(
        { kind: 'repository', repository: 'o/r' },
        { GIT_SSH_COMMAND: pinned },
      );
      expect((await run(port.remoteHead('issue-1'))).kind).toBe('failure');
      expect([...new Set(markersOf(lab))]).toStrictEqual(['pinned']);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGN-05] a fetch with a url network updates refs/remotes/origin and prunes a deleted branch (valid)',
    async () => {
      const world = build(lab);
      commit(lab, world.other, 'g.txt', 'two\n', 'second');
      sh(lab, world.other, 'push', '-q', 'origin', 'main');
      sh(lab, world.other, 'push', '-q', 'origin', 'main:refs/heads/issue-9');
      const port = world.git({ kind: 'url', url: world.remote });
      expect((await run(port.fetch())).kind).toBe('ok');
      const head = sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/main');
      expect(head).toBe(sh(lab, world.other, 'rev-parse', 'HEAD'));
      expect(sh(lab, world.main, 'rev-parse', '--verify', 'refs/remotes/origin/issue-9')).toBe(
        head,
      );
      sh(lab, world.main, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      sh(lab, world.other, 'push', '-q', 'origin', '--delete', 'issue-9');
      const later = world.git({ kind: 'url', url: world.remote });
      expect((await run(later.fetch())).kind).toBe('ok');
      expect(
        spawnSync('git', ['rev-parse', '--verify', 'refs/remotes/origin/issue-9'], {
          cwd: world.main,
          env: { ...lab.env },
        }).status,
      ).not.toBe(0);
      expect(sh(lab, world.main, 'rev-parse', 'refs/remotes/origin/HEAD')).toBe(head);
      const remoteHead = await run(port.remoteHead('main'));
      expect(remoteHead.kind === 'ok' ? remoteHead.value : remoteHead.kind).toBe(head);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGN-06] a port with no network fails fetch and remoteHead with remote-unknown (exceptional)',
    async () => {
      const world = build(lab);
      const port = gitPort({ mainClone: world.main, exec: realExec(lab.env), env: lab.env });
      const calls: readonly Op<unknown, GitError>[] = [port.fetch(), port.remoteHead('main')];
      for (const call of calls) {
        expect(messageOf(await run(call))).toBe('remote-unknown: the git port has no network');
      }
    },
    LAB_TEST_MS,
  );
});
