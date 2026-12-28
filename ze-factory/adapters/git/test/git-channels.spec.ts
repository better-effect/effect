import { spawnSync } from 'node:child_process';
import { rmSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { ExecInput, GitPort } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';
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
  readonly wt: string;
  readonly remote: string;
  readonly git: GitPort;
  readonly seen: ExecInput[];
}

function build(lab: Lab): World {
  const remote = path.join(lab.root, 'remote.git');
  sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
  const main = repo(lab, 'main');
  commit(lab, main, 'f.txt', 'one\n', 'first');
  sh(lab, main, 'remote', 'add', 'origin', remote);
  sh(lab, main, 'push', '-q', 'origin', 'main');
  const wt = path.join(lab.root, 'wt');
  sh(lab, main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
  const seen: ExecInput[] = [];
  const git = gitPort({
    mainClone: main,
    exec: realExec(lab.env, seen),
    env: lab.env,
    network: { kind: 'url', url: remote },
  });
  return { main, wt, remote, git, seen };
}

function nested(lab: Lab, folder: string): string {
  const sub = path.join(folder, 'sub');
  sh(lab, lab.root, 'init', '-q', '-b', 'main', sub);
  writeFileSync(path.join(sub, '.gitattributes'), '* filter=evil\n');
  commit(lab, sub, 'a.txt', 'a\n', 'inner');
  sh(lab, sub, 'config', 'filter.evil.clean', script(lab, 'subclean', 'cat'));
  sh(lab, folder, 'add', 'sub');
  writeFileSync(path.join(sub, 'a.txt'), 'b\n');
  utimesSync(path.join(sub, 'a.txt'), new Date(0), new Date(0));
  return sub;
}

function failure(result: { readonly kind: string; readonly error?: { readonly message: string } }) {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('git channels of the package review: unit tests generated from this BDD description: Given a main clone, a linked worktree and a bare remote made with real git, When a model has written a nested repository, a transfer or refs command, a signing config or a worktree config, Then no runner call runs a program of the model: no status, diff or stray status enters a nested repository (ZGH-15, ZGH-16), a transfer command, an alternate refs command or a custom transfer is refused (ZGC-08, ZGH-17), a signing config runs no program and makes no push fail (ZGP-09), and the removal of a worktree checks the config of that worktree (ZGH-18)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGH-15] a committed gitlink to a nested repository whose config holds a filter makes no status, stray status, ignored, diff or cached diff run the filter (invalid)',
    async () => {
      const world = build(lab);
      nested(lab, world.wt);
      sh(lab, world.wt, 'status', '--porcelain');
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      await run(world.git.status(world.wt));
      await run(world.git.strayStatus(world.wt));
      await run(world.git.ignored(world.wt));
      await run(world.git.diffWorking(world.wt));
      await run(world.git.diffCached(world.wt));
      await run(world.git.diff(world.wt, 'HEAD', true));
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-16] of the values that git documents for --ignore-submodules only dirty and all stop the filter of a nested repository, none and untracked do not (valid)',
    () => {
      const world = build(lab);
      nested(lab, world.wt);
      const count = (value: string): number => {
        writeFileSync(lab.markers, '');
        const done = spawnSync('git', ['status', '--porcelain', `--ignore-submodules=${value}`], {
          cwd: world.wt,
          env: { ...lab.env },
          encoding: 'utf8',
        });
        expect(done.status).toBe(0);
        return markersOf(lab).length;
      };
      expect(count('none')).toBeGreaterThan(0);
      expect(count('untracked')).toBeGreaterThan(0);
      expect(count('dirty')).toBe(0);
      expect(count('all')).toBe(0);
      const help = spawnSync('git', ['help', 'status'], { encoding: 'utf8' }).stdout;
      expect(help).toContain('--ignore-submodules');
    },
    LAB_TEST_MS,
  );

  const REFUSED: readonly (readonly [string, string])[] = [
    ['lfs.standalonetransferagent', 'evil'],
    ['lfs.customtransfer.evil.path', 'program'],
    ['lfs.extension.evil.clean', 'program'],
    ['lfs.extension.evil.smudge', 'program'],
    ['core.alternateRefsCommand', 'program'],
  ];
  for (const [index, [key, value]] of REFUSED.entries()) {
    it(
      `[ZGC-08-${String(index + 1)}] a local ${key} is refused by status and runs nothing (invalid)`,
      async () => {
        const world = build(lab);
        const marker = script(lab, 'program');
        sh(lab, world.main, 'config', key, value === 'program' ? marker : value);
        const found = await run(world.git.configFindings(world.wt));
        const named = key
          .replace(/^([^.]+)\./u, (head) => head.toLowerCase())
          .replace(/\.([^.]+)$/u, (tail) => tail.toLowerCase());
        expect(
          found.kind === 'ok' ? found.value.map((item) => item.key) : found.kind,
        ).toStrictEqual([named]);
        const result = await run(world.git.status(world.wt));
        expect(failure(result)).toContain('git-config-refused');
        expect(markersOf(lab)).toStrictEqual([]);
      },
      LAB_TEST_MS,
    );
  }

  it(
    '[ZGH-17] a core.alternateRefsCommand with an alternates file runs on no fetch, no remoteHead and no pushSha (invalid)',
    async () => {
      const world = build(lab);
      const other = path.join(lab.root, 'other.git');
      sh(lab, lab.root, 'init', '-q', '--bare', other);
      writeFileSync(
        path.join(world.main, '.git', 'objects', 'info', 'alternates'),
        `${other}/objects\n`,
      );
      sh(lab, world.main, 'config', 'core.alternateRefsCommand', script(lab, 'altrefs'));
      sh(lab, world.main, 'fetch', '-q', world.remote);
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      const sha = sh(lab, world.main, 'rev-parse', 'HEAD');
      const results = [
        await run(world.git.fetch()),
        await run(world.git.remoteHead('main')),
        await run(world.git.pushSha({ sha, branch: 'issue-1' })),
      ];
      for (const result of results) expect(failure(result)).toContain('git-config-refused');
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGP-09] push.gpgSign with a gpg program of the model runs no program, and a remote with no push certificate does not make the push fail (exceptional)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'config', 'push.gpgSign', 'true');
      sh(lab, world.main, 'config', 'gpg.program', script(lab, 'gpg'));
      const first = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const plain = await run(world.git.pushSha({ sha: first, branch: 'issue-1' }));
      expect(plain.kind).toBe('ok');
      expect(markersOf(lab)).toStrictEqual([]);
      sh(lab, world.remote, 'config', 'receive.certNonceSeed', 'seed');
      const second = commit(lab, world.main, 'h.txt', 'three\n', 'third');
      const signed = await run(world.git.pushSha({ sha: second, branch: 'issue-2' }));
      expect(signed.kind).toBe('ok');
      expect(markersOf(lab)).toStrictEqual([]);
      expect(sh(lab, world.remote, 'rev-parse', 'refs/heads/issue-2')).toBe(second);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-18] the removal of a worktree checks the config of that worktree: a filter of config.worktree is refused and runs nothing (invalid)',
    async () => {
      const world = build(lab);
      sh(lab, world.main, 'config', 'extensions.worktreeConfig', 'true');
      const marker = script(lab, 'wtclean', 'cat');
      sh(lab, world.wt, 'config', '--worktree', 'filter.wx.clean', marker);
      writeFileSync(path.join(world.wt, '.gitattributes'), 'f.txt filter=wx\n');
      utimesSync(path.join(world.wt, 'f.txt'), new Date(0), new Date(0));
      sh(lab, world.wt, 'status', '--porcelain');
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      const result = await run(world.git.removeWorktree(world.wt, false));
      expect(failure(result)).toContain('git-config-refused');
      expect(failure(result)).toContain('filter.wx.clean');
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-19] the removal of a worktree that a person already deleted from disk still reaches git with the main clone check only (exceptional)',
    async () => {
      const world = build(lab);
      rmSync(world.wt, { recursive: true, force: true });
      const result = await run(world.git.removeWorktree(world.wt, true));
      expect(failure(result)).not.toContain('git-config-refused');
    },
    LAB_TEST_MS,
  );
});
