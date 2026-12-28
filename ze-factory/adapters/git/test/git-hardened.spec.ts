import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { listedAdminOf } from '../src/git-admin.ts';
import { withHardenedWords } from '../src/git-hardened.ts';
import { HARDENED_WORDS, gitPort } from '../src/index.ts';
import type { GitPort } from '@better-effect/zf-ports';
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

const KEYS = HARDENED_WORDS.filter((_, at) => at > 0 && HARDENED_WORDS[at - 1] === '-c').map(
  (word) => word.split('=')[0] ?? '',
);

interface World {
  readonly lab: Lab;
  readonly main: string;
  readonly wt: string;
  readonly seen: ExecInput[];
  readonly git: GitPort;
  readonly first: string;
}

function build(lab: Lab): World {
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'one\n', 'first');
  const wt = path.join(lab.root, 'wt');
  sh(lab, main, 'worktree', 'add', '-q', '--detach', wt, 'HEAD');
  const seen: ExecInput[] = [];
  const git = gitPort({
    mainClone: main,
    exec: realExec(lab.env, seen),
    env: lab.env,
    network: { kind: 'url', url: path.join(lab.root, 'remote.git') },
  });
  return { lab, main, wt, seen, git, first };
}

function enableMaintenance({ lab, main }: World): void {
  sh(lab, main, 'config', 'gc.auto', '1');
  sh(lab, main, 'config', 'gc.autoDetach', 'false');
  sh(lab, main, 'config', 'maintenance.autoDetach', 'false');
  sh(lab, main, 'config', 'maintenance.auto', 'true');
  sh(lab, main, 'config', 'maintenance.gc.enabled', 'true');
}

function buildForMerge(lab: Lab): World {
  const world = build(lab);
  sh(lab, world.main, 'config', 'gc.auto', '0');
  sh(lab, world.main, 'config', 'maintenance.auto', 'false');
  return world;
}

function packs(objects: string): readonly string[] {
  return readdirSync(path.join(objects, 'pack')).filter((name) => name.endsWith('.pack'));
}

describe('hardened git words: unit tests generated from this BDD description: Given a main clone and a linked worktree whose local git config and .git file a model could have written, When the runner runs a git call, Then every call carries the hardened words once after the pins, also in the main clone (ZGH-01, ZGH-08), no hook, fsmonitor, replace ref, signature program, background gc or submodule update of the model runs (ZGH-02 to ZGH-07), a forged .git file or a core.worktree changes no read (ZGH-09, ZGH-10), a folder that the main clone does not list runs no verb (ZGH-11), the listed admin folder is exact (ZGH-12), and each word is a name that the installed git documents (ZGH-14)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGH-01] a call in a linked worktree and a call in the main clone both carry the hardened words once (valid)',
    async () => {
      const world = build(lab);
      await run(world.git.countCommits(world.wt, 'HEAD'));
      await run(world.git.countCommits(world.main, 'HEAD'));
      const verbs = world.seen.filter((call) => call.args.includes('rev-list'));
      expect(verbs).toHaveLength(2);
      for (const call of verbs) {
        const at = call.args.findIndex(
          (word) => !word.startsWith('--git-dir=') && !word.startsWith('--work-tree='),
        );
        expect(call.args.slice(at, at + HARDENED_WORDS.length)).toStrictEqual([...HARDENED_WORDS]);
        expect(call.args.filter((word) => word === 'core.hooksPath=/dev/null')).toHaveLength(1);
      }
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-02] a local hooksPath with post-checkout and reference-transaction hooks runs no hook on worktree add and on fetch (invalid)',
    async () => {
      const world = build(lab);
      const hooks = path.join(lab.root, 'hooks');
      mkdirSync(hooks);
      for (const name of ['post-checkout', 'reference-transaction']) {
        const file = script(lab, name);
        writeFileSync(path.join(hooks, name), `#!/bin/sh\n. '${file}'\n`, { mode: 0o755 });
      }
      sh(lab, world.main, 'config', 'core.hooksPath', hooks);
      const remote = path.join(lab.root, 'remote.git');
      sh(lab, lab.root, 'init', '-q', '--bare', '-b', 'main', remote);
      sh(lab, world.main, 'push', '-q', remote, 'main');
      sh(lab, world.main, 'remote', 'add', 'origin', remote);
      sh(lab, world.main, 'fetch', '-q', 'origin');
      const control = markersOf(lab).length;
      expect(control).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      const other = path.join(lab.root, 'other');
      sh(lab, lab.root, 'clone', '-q', remote, other);
      commit(lab, other, 'g.txt', 'two\n', 'second');
      sh(lab, other, 'push', '-q', 'origin', 'main');
      await run(
        world.git.addWorktree({
          kind: 'detached',
          path: path.join(lab.root, 'wt2'),
          commitish: 'HEAD',
        }),
      );
      await run(world.git.fetch());
      expect(existsSync(path.join(lab.root, 'wt2'))).toBe(true);
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-03] a local fsmonitor program runs on no status of the worktree and no stray status of the main clone (invalid)',
    async () => {
      const world = build(lab);
      const program = script(lab, 'fsmonitor');
      sh(lab, world.main, 'config', 'core.fsmonitor', program);
      writeFileSync(path.join(world.wt, 'f.txt'), 'changed\n');
      sh(lab, world.main, 'status', '--porcelain');
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      await run(world.git.status(world.wt));
      await run(world.git.strayStatus(world.main));
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-04] a replace ref of a commit does not change what log reads (invalid)',
    async () => {
      const world = build(lab);
      const fake = sh(lab, world.main, 'commit-tree', '-m', 'fake', `${world.first}^{tree}`);
      sh(lab, world.main, 'replace', world.first, fake);
      expect(sh(lab, world.main, 'log', '-1', '--format=%s', world.first)).toBe('fake');
      const read = await run(world.git.log(world.wt, `${world.first}^!`));
      expect(read.kind === 'ok' ? read.value.join('') : read.kind).toBe(
        `${world.first.slice(0, 7)} first`,
      );
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-05] a local signature setting and gpg program run on no log and no fast-forward merge (invalid)',
    async () => {
      const world = build(lab);
      const tree = sh(lab, world.main, 'rev-parse', `${world.first}^{tree}`);
      const body = [
        `tree ${tree}`,
        `parent ${world.first}`,
        'author A <a@a> 1700000000 +0000',
        'committer A <a@a> 1700000000 +0000',
        'gpgsig -----BEGIN PGP SIGNATURE-----',
        ' ',
        ' abc',
        ' -----END PGP SIGNATURE-----',
        '',
        'signed',
        '',
      ].join('\n');
      const signed = spawnSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], {
        cwd: world.main,
        input: body,
        encoding: 'utf8',
        env: { ...lab.env },
      }).stdout.trim();
      sh(lab, world.main, 'update-ref', 'refs/heads/signed', signed);
      const program = script(lab, 'gpg', 'exit 1');
      sh(lab, world.main, 'config', 'gpg.program', program);
      sh(lab, world.main, 'config', 'log.showSignature', 'true');
      sh(lab, world.main, 'config', 'merge.verifySignatures', 'true');
      sh(lab, world.main, 'log', '-1', 'signed');
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      await run(world.git.log(world.wt, 'signed'));
      const merged = await run(world.git.merge(world.wt, 'signed', 'ff-only'));
      expect(merged.kind === 'ok' ? merged.value : merged.kind).toBe('merged');
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-5257-1] the second setup commit leaves both sampled objects loose before any merge (exceptional)',
    () => {
      const dated = (date: string): Lab => ({
        ...lab,
        env: { ...lab.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
      const world = buildForMerge(dated('1700000047 +0000'));
      commit(dated('1700000187 +0000'), world.main, 'g.txt', 'two\n', 'second');
      const objects = path.join(world.main, '.git', 'objects');
      expect(packs(objects)).toStrictEqual([]);
      expect(readdirSync(path.join(objects, '17')).length).toBeGreaterThan(1);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-06] a local gc.auto with many loose objects starts no background gc after a merge (exceptional)',
    async () => {
      const world = buildForMerge(lab);
      const objects = path.join(world.main, '.git', 'objects');
      const files = Array.from({ length: 3000 }, (_, count) => {
        const file = path.join(lab.root, `blob-${String(count)}`);
        writeFileSync(file, `blob ${String(count)}\n`);
        return file;
      });
      const hashed = spawnSync('git', ['hash-object', '-w', '--stdin-paths'], {
        cwd: world.main,
        input: files.join('\n'),
        env: { ...lab.env },
      });
      expect(hashed.status).toBe(0);
      expect(readdirSync(path.join(objects, '17')).length).toBeGreaterThan(1);
      const second = commit(lab, world.main, 'g.txt', 'two\n', 'second');
      const third = commit(lab, world.main, 'h.txt', 'three\n', 'third');
      sh(lab, world.main, 'reset', '-q', '--hard', world.first);
      sh(lab, world.main, 'branch', '-f', 'pending', second);
      enableMaintenance(world);
      expect(packs(objects)).toStrictEqual([]);
      const merged = await run(world.git.merge(world.main, 'pending', 'ff-only'));
      expect(merged.kind === 'ok' ? merged.value : merged.kind).toBe('merged');
      expect(packs(objects)).toStrictEqual([]);
      sh(lab, world.main, 'merge', '-q', '--ff-only', third);
      expect(packs(objects).length).toBeGreaterThan(0);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-07] a local submodule.recurse updates no submodule on a checkout of the main clone (invalid)',
    async () => {
      const world = build(lab);
      const sub = repo(lab, 'subrepo');
      commit(lab, sub, 'a', 'a\n', 's1');
      sh(lab, world.main, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'sub');
      sh(lab, world.main, 'commit', '-q', '-m', 'with sub');
      sh(lab, world.main, 'branch', 'other');
      sh(lab, world.main, 'checkout', '-q', 'other');
      commit(lab, path.join(world.main, 'sub'), 'b', 'b\n', 's2');
      const moved = sh(lab, path.join(world.main, 'sub'), 'rev-parse', 'HEAD');
      sh(lab, world.main, 'add', 'sub');
      sh(lab, world.main, 'commit', '-q', '-m', 'move sub');
      sh(lab, world.main, 'checkout', '-q', 'main');
      sh(lab, world.main, 'config', 'submodule.recurse', 'true');
      const subHead = (): string => sh(lab, path.join(world.main, 'sub'), 'rev-parse', 'HEAD');
      sh(lab, path.join(world.main, 'sub'), 'checkout', '-q', '--detach', 'HEAD~1');
      const before = subHead();
      expect(before).not.toBe(moved);
      const stood = await run(world.git.standOn('other'));
      expect(stood.kind).toBe('ok');
      expect(subHead()).toBe(before);
      sh(lab, world.main, 'checkout', '-q', 'main');
      sh(lab, world.main, 'checkout', '-q', '--detach', 'other');
      expect(subHead()).toBe(moved);
    },
    LAB_TEST_MS,
  );

  it('[ZGH-08] a call that has one word gets the others and a call that has all of them is not changed (valid)', () => {
    const one = withHardenedWords(['-c', 'core.hooksPath=/dev/null', 'merge', '--ff-only', 'x']);
    expect(one.filter((word) => word === 'core.hooksPath=/dev/null')).toHaveLength(1);
    expect(one.filter((word) => word === 'core.fsmonitor=false')).toHaveLength(1);
    expect(one.slice(-3)).toStrictEqual(['merge', '--ff-only', 'x']);
    const all = withHardenedWords([...HARDENED_WORDS, 'status']);
    expect(all).toStrictEqual([...HARDENED_WORDS, 'status']);
    const pinned = withHardenedWords(['--git-dir=/a', '--work-tree=/b', 'status']);
    expect(pinned).toStrictEqual(['--git-dir=/a', '--work-tree=/b', ...HARDENED_WORDS, 'status']);
  });

  it(
    '[ZGH-09] a forged .git file in a worktree that points to another repository fails every call of the runner and reads nothing of that repository (invalid)',
    async () => {
      const world = build(lab);
      const other = repo(lab, 'other');
      const foreign = commit(lab, other, 'o.txt', 'o\n', 'foreign');
      writeFileSync(path.join(world.wt, '.git'), `gitdir: ${path.join(other, '.git')}\n`);
      const calls: readonly Op<unknown, GitError>[] = [
        world.git.head(world.wt),
        world.git.countCommits(world.wt, 'HEAD'),
        world.git.log(world.wt, 'HEAD'),
        world.git.status(world.wt),
      ];
      for (const call of calls) {
        const result = await run(call);
        const text = result.kind === 'failure' ? result.error.message : JSON.stringify(result);
        expect(text).toContain('is not one that the main clone lists for it');
        expect(text).not.toContain(foreign);
      }
      const asked = world.seen.filter((call) => call.args.includes('rev-list'));
      expect(asked).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-10] a local core.worktree that names another folder moves no read and no checkout of the main clone (invalid)',
    async () => {
      const world = build(lab);
      const elsewhere = path.join(lab.root, 'elsewhere');
      mkdirSync(elsewhere);
      sh(lab, world.main, 'config', 'core.worktree', elsewhere);
      expect(sh(lab, world.main, 'status', '--porcelain')).toContain('f.txt');
      const status = await run(world.git.strayStatus(world.main));
      expect(status.kind === 'ok' ? status.value : status.kind).toBe('');
      const stood = await run(world.git.standOn('HEAD'));
      expect(stood.kind === 'ok' ? stood.value : stood.kind).toBe(world.first);
      expect(readdirSync(elsewhere)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-11] a folder that the main clone does not list fails every folder call and runs no verb (exceptional)',
    async () => {
      const world = build(lab);
      const stranger = repo(lab, 'stranger');
      commit(lab, stranger, 's.txt', 's\n', 'stranger');
      const before = world.seen.length;
      const calls: readonly Op<unknown, GitError>[] = [
        world.git.status(stranger),
        world.git.countCommits(stranger, 'HEAD'),
        world.git.log(stranger, 'HEAD'),
        world.git.diff(stranger, 'HEAD', true),
        world.git.strayStatus(stranger),
      ];
      for (const call of calls) {
        const result = await run(call);
        expect(result.kind === 'failure' ? result.error.message : result.kind).toContain(
          'is not one that the main clone lists for it',
        );
      }
      const verbs = world.seen
        .slice(before)
        .filter((call) => !call.args.includes('--git-common-dir'));
      expect(verbs).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-12] listedAdminOf gives the one admin folder of a worktree and undefined for two pointers or none (valid, invalid)',
    () => {
      const world = build(lab);
      const common = path.join(world.main, '.git');
      const admins = readdirSync(path.join(common, 'worktrees'));
      expect(admins).toHaveLength(1);
      const admin = path.join(common, 'worktrees', admins[0] ?? '');
      expect(listedAdminOf(common, world.wt)).toBe(admin);
      expect(listedAdminOf(common, path.join(lab.root, 'nowhere'))).toBeUndefined();
      const twin = path.join(common, 'worktrees', 'twin');
      mkdirSync(twin);
      writeFileSync(path.join(twin, 'gitdir'), `${path.join(world.wt, '.git')}\n`);
      expect(listedAdminOf(common, world.wt)).toBeUndefined();
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGH-13] a local external diff and a textconv driver run on no diff, changedFiles, diffCached and diffWorking (invalid)',
    async () => {
      const world = build(lab);
      const external = script(lab, 'external');
      const textconv = script(lab, 'textconv', 'cat "$1"');
      writeFileSync(path.join(world.main, '.gitattributes'), '*.txt diff=conv\n');
      sh(lab, world.main, 'add', '.gitattributes');
      sh(lab, world.main, 'commit', '-q', '-m', 'attributes');
      const second = commit(lab, world.main, 'f.txt', 'two\n', 'second');
      sh(lab, world.main, 'config', 'diff.external', external);
      sh(lab, world.main, 'config', 'diff.conv.textconv', textconv);
      sh(lab, world.main, 'diff', `${world.first}..${second}`);
      expect(markersOf(lab).length).toBeGreaterThan(0);
      writeFileSync(lab.markers, '');
      writeFileSync(path.join(world.wt, 'f.txt'), 'three\n');
      await run(world.git.diff(world.main, `${world.first}..${second}`, false));
      await run(world.git.changedFiles(world.first, second, []));
      await run(world.git.diffWorking(world.wt));
      await run(world.git.diffCached(world.wt));
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it('[ZGH-14] every hardened key is a variable that the installed git documents (valid)', () => {
    const listed = spawnSync('git', ['help', '--config'], { encoding: 'utf8' }).stdout.split('\n');
    expect(KEYS).toHaveLength(8);
    for (const key of KEYS) expect(listed).toContain(key);
    const help = spawnSync('git', ['--no-replace-objects', 'version'], { encoding: 'utf8' });
    expect(help.status).toBe(0);
  });
});
