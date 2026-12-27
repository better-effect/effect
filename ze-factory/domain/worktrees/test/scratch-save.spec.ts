import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { RAW_NEW_SHA, fakeGit, rawLine } from '@better-effect/zf-testkit';
import { saveThenRemoveScratch } from '../src/scratch-save.ts';
import type { PatchSink } from '../src/scratch-save.ts';

const PATH = '/main/.worktrees/scratch/run-1/red-review-7-scratch';
const NAME = 'red-review-7-scratch';
const FILE = '/runs/scratch-red-review-7-scratch.patch';
const BASE = 'c'.repeat(40);
const STAGE = `/fake-stage${PATH}/index`;
const STAGE_PATCH = `/fake-stage${PATH}/patch`;
const NESTED = rawLine({ path: 'nested', status: 'A', oldMode: '000000', newMode: '160000' });

interface Sealed {
  readonly names: string[];
  readonly sealed: { readonly file: string; readonly base: string }[];
  readonly discarded: string[];
  readonly sink: PatchSink;
}

function sinkWith(file: string | null = FILE, seals = true): Sealed {
  const names: string[] = [];
  const sealed: { file: string; base: string }[] = [];
  const discarded: string[] = [];
  return {
    names,
    sealed,
    discarded,
    sink: {
      fileOf: (name) => async () => {
        names.push(name);
        return Promise.resolve(ok(file ?? undefined));
      },
      seal: (input) => async () => {
        sealed.push(input);
        return Promise.resolve(ok(seals));
      },
      discard: (patch) => async () => {
        discarded.push(patch);
        return Promise.resolve(ok(undefined));
      },
    },
  };
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

function worldOf(patch: Parameters<typeof fakeGit>[0] = {}): ReturnType<typeof fakeGit> {
  return fakeGit({ heads: { [PATH]: BASE }, ...patch });
}

async function saved(git: ReturnType<typeof fakeGit>, sink: PatchSink = sinkWith().sink) {
  const outcome = await run(
    saveThenRemoveScratch(git, { path: PATH, name: NAME, lock: undefined, sink }),
  );
  return outcome.kind === 'ok' ? outcome.value : outcome;
}

function keptWith(reason: string): { kind: 'kept'; reason: string } {
  return { kind: 'kept', reason };
}

describe('saveThenRemoveScratch: unit tests generated from this BDD description. Given a detached scratch worktree that holds changes. When the runner checks that no operation is in progress, that the git folder is the one that the main clone lists, that no file hides an edit through assume-unchanged or skip-worktree, stages all changes into a copy of the index, checks that no nested repository, no path named .git, no staged-only version and no byte that a git attribute changed is there, lets git write the patch file itself, proves with a reverse apply into the staged index that the file on disk gives the tree of the head, and the sink seals the file with the base sha. Then the staged copy is dropped and the worktree is removed with force, and only then. Given an operation in progress, an untrusted git folder, a hidden edit, a nested repository, worktree or .git path, a staged-only version, a changed byte, an empty change, a patch that is not written, does not match or is not sealed, or any git step that fails. Then the worktree is kept, the reason is told, the staged copy is dropped and no removal is tried. Given a staging that fails on a tree with a path named .git. Then the reason names that path.', () => {
  it('[ADSS-01] with no operation, no gitlink and a patch that git wrote and checked, the worktree is removed with force, last of all steps (valid)', async () => {
    const git = worldOf();
    const made = sinkWith();
    expect(await saved(git, made.sink)).toStrictEqual({
      kind: 'removed',
      patch: FILE,
      base: BASE,
    });
    expect(made.names).toStrictEqual([NAME]);
    expect(made.sealed).toStrictEqual([{ file: FILE, base: BASE }]);
    expect(methods(git)).toStrictEqual([
      'operationIn',
      'adminDir',
      'indexTags',
      'stageCopy',
      'diffCachedRaw',
      'indexEntries',
      'nestedGitPaths',
      'diffCachedRaw',
      'hashFiles',
      'configValue',
      'configValue',
      'checkAttributes',
      'checkAttributes',
      'head',
      'writePatch',
      'checkPatchApplied',
      'placePatch',
      'dropStage',
      'removeWorktree',
    ]);
    expect(git.calls.find((call) => call.method === 'writePatch')?.args).toStrictEqual([
      PATH,
      STAGE,
    ]);
    expect(git.calls.find((call) => call.method === 'checkPatchApplied')?.args).toStrictEqual([
      PATH,
      STAGE_PATCH,
      STAGE,
    ]);
    expect(git.calls.find((call) => call.method === 'placePatch')?.args).toStrictEqual([
      STAGE_PATCH,
      FILE,
    ]);
    expect(git.calls.find((call) => call.method === 'nestedGitPaths')?.args).toStrictEqual([PATH]);
    expect(git.calls.at(-1)?.args).toStrictEqual([PATH, true]);
  });

  it('[ADSS-02] the removal runs inside the lock when a lock is given (valid)', async () => {
    const git = worldOf();
    const outcome = await run(
      saveThenRemoveScratch(git, {
        path: PATH,
        name: NAME,
        lock: serialLock(),
        sink: sinkWith().sink,
      }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'removed', patch: FILE, base: BASE },
    });
    expect(methods(git).at(-1)).toBe('removeWorktree');
  });

  it('[ADSS-03] a nested repository or an embedded worktree is staged as a gitlink of mode 160000, so the worktree is kept and nothing is written or removed (invalid)', async () => {
    for (const raw of [
      NESTED,
      rawLine({ path: 'nested', oldMode: '160000', newMode: '160000' }) +
        rawLine({ path: 'x.txt' }),
      rawLine({ path: 'x.txt' }) +
        rawLine({ path: 'deep/inner', status: 'A', oldMode: '000000', newMode: '160000' }),
    ]) {
      const git = worldOf({ rawCached: raw });
      expect(await saved(git)).toStrictEqual(
        keptWith(`${PATH} holds a nested repository or worktree that a patch cannot hold`),
      );
      expect(methods(git)).not.toContain('writePatch');
      expect(methods(git)).not.toContain('removeWorktree');
    }
  });

  it('[ADSS-04] a rebase, merge, am, cherry-pick or bisect in progress keeps the worktree before anything is staged (invalid)', async () => {
    for (const operation of [
      'rebase-merge',
      'rebase-apply',
      'MERGE_HEAD',
      'CHERRY_PICK_HEAD',
      'BISECT_LOG',
      'sequencer',
      'BISECT_START',
    ]) {
      const git = worldOf({ operations: { [PATH]: operation } });
      expect(await saved(git)).toStrictEqual(
        keptWith(`an operation is in progress in it (${operation})`),
      );
      expect(methods(git)).toStrictEqual(['operationIn']);
    }
  });

  it('[ADSS-05] an empty change keeps the worktree and nothing is written (invalid)', async () => {
    const git = worldOf({ rawCached: '  \n' });
    expect(await saved(git)).toStrictEqual(keptWith(`the changes of ${PATH} give an empty patch`));
    expect(methods(git)).not.toContain('writePatch');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADSS-06] a patch that is not sealed, or that has no place, keeps the worktree (invalid)', async () => {
    const unsealed = worldOf();
    const refusing = sinkWith(FILE, false);
    expect(await saved(unsealed, refusing.sink)).toStrictEqual(
      keptWith(`the patch ${FILE} of ${PATH} was not saved or not read back`),
    );
    expect(methods(unsealed)).not.toContain('removeWorktree');
    expect(unsealed.calls.find((call) => call.method === 'dropPatch')?.args).toStrictEqual([
      FILE,
      `token:${FILE}`,
    ]);
    expect(refusing.discarded).toStrictEqual([FILE]);
    const placeless = worldOf();
    expect(await saved(placeless, sinkWith(null).sink)).toStrictEqual(
      keptWith(`no place for the patch of ${PATH} is known`),
    );
    expect(methods(placeless)).not.toContain('writePatch');
  });

  it('[ADSS-07] a patch that git wrote but that does not match the staged changes keeps the worktree and is never sealed (invalid)', async () => {
    const git = worldOf();
    git.failNext('checkPatchApplied', 'error: patch failed');
    const made = sinkWith();
    expect(await saved(git, made.sink)).toStrictEqual(
      keptWith(`the patch of ${PATH} does not match it: error: patch failed`),
    );
    expect(made.sealed).toStrictEqual([]);
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADSS-08] an operation state, a git folder, a flag list, a staging, a raw diff, an entry list, a path search, a hash, a head or a write that fails keeps the worktree, tells why and drops the staged copy (exceptional)', async () => {
    const cases: readonly {
      readonly method: keyof GitPort;
      readonly reason: string;
    }[] = [
      { method: 'operationIn', reason: 'its operation state cannot be read: broken' },
      { method: 'adminDir', reason: `the git folder of ${PATH} cannot be checked: broken` },
      { method: 'indexTags', reason: `the index flags of ${PATH} cannot be read: broken` },
      { method: 'stageCopy', reason: `the changes of ${PATH} cannot be staged: broken` },
      { method: 'diffCachedRaw', reason: `the changes of ${PATH} cannot be read: broken` },
      { method: 'indexEntries', reason: `the index of ${PATH} cannot be listed: broken` },
      {
        method: 'nestedGitPaths',
        reason: `the folders of ${PATH} cannot be searched for a .git: broken`,
      },
      { method: 'hashFiles', reason: `the files of ${PATH} cannot be hashed: broken` },
      { method: 'head', reason: `the head of ${PATH} cannot be read: broken` },
      {
        method: 'configValue',
        reason: `the config of ${PATH} cannot be read: broken`,
      },
      {
        method: 'checkAttributes',
        reason: `the attributes of ${PATH} cannot be read: broken`,
      },
      { method: 'writePatch', reason: `the patch of ${PATH} cannot be written: broken` },
      {
        method: 'placePatch',
        reason: `the patch ${FILE} of ${PATH} cannot be placed: broken`,
      },
    ];
    for (const item of cases) {
      const git = worldOf();
      git.failNext(item.method, 'broken');
      expect(await saved(git), item.method).toStrictEqual(keptWith(item.reason));
      expect(methods(git), item.method).not.toContain('removeWorktree');
      const staged = methods(git).includes('stageCopy') && item.method !== 'stageCopy';
      expect(methods(git).includes('dropStage'), item.method).toBe(staged);
    }
  });

  it('[ADSS-09] a removal that fails after the patch is sealed keeps the worktree, tells why and names the patch, and never drops the patch or its side file, because the removal may have deleted files (exceptional)', async () => {
    const git = worldOf();
    git.failNext('removeWorktree', 'locked');
    const made = sinkWith();
    expect(await saved(git, made.sink)).toStrictEqual(
      keptWith(`${PATH} was not removed: locked (its patch file is ${FILE})`),
    );
    expect(methods(git)).not.toContain('dropPatch');
    expect(made.discarded).toStrictEqual([]);
  });

  it('[ADSS-10] an entry of mode 160000 in the staged index keeps the worktree even when the raw diff shows no gitlink, as with ignored submodules (invalid)', async () => {
    const git = worldOf({
      rawCached: rawLine({ path: 'x.txt' }),
      entries: `160000 ${BASE} 0\tlib\0`,
    });
    expect(await saved(git)).toStrictEqual(
      keptWith(`${PATH} holds a nested repository or worktree that a patch cannot hold`),
    );
    expect(methods(git)).not.toContain('writePatch');
    expect(methods(git)).toContain('dropStage');
  });

  it('[ADSS-11] a git folder that the main clone does not list keeps the worktree before anything is staged (invalid)', async () => {
    const git = worldOf({ admins: { [PATH]: null } });
    expect(await saved(git)).toStrictEqual(
      keptWith(`the git folder of ${PATH} is not the one that the main clone lists for it`),
    );
    expect(methods(git)).toStrictEqual(['operationIn', 'adminDir']);
  });

  it('[ADSS-12] a path named .git below the root keeps the worktree after the staged entries are read and before the patch is written (invalid)', async () => {
    const git = worldOf({ nested: { [PATH]: ['deep/inner/.git'] } });
    expect(await saved(git)).toStrictEqual(
      keptWith(`${PATH} holds a path named .git at deep/inner/.git`),
    );
    expect(methods(git)).not.toContain('writePatch');
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADSS-13] a lowercase flag or the flag S in the index list keeps the worktree, and the flags H, M, R, C, K, U and ? do not (invalid, valid)', async () => {
    for (const tags of [
      'h a.txt\0',
      'H b.txt\0S c.txt\0',
      'H b.txt\0s c.txt\0',
      'M a.txt\0f gone.txt\0',
    ]) {
      const git = worldOf({ tags });
      const outcome = await saved(git);
      expect(outcome.kind, tags).toBe('kept');
      expect(methods(git), tags).not.toContain('stageCopy');
    }
    const git = worldOf({
      tags: 'H a.txt\0M b.txt\0R c.txt\0C d.txt\0K e.txt\0U f.txt\0? g.txt\0',
    });
    expect((await saved(git)).kind).toBe('removed');
  });

  it('[ADSS-14] a staged version in the real index that the staged copy does not hold keeps the worktree, and a version that it holds, a staged deletion or a staged change that equals the head does not (invalid, valid)', async () => {
    const other = rawLine({ path: 'x.txt', newSha: 'd'.repeat(40) });
    const kinds = {
      other: { rawReal: other, kind: 'kept', path: 'x.txt' },
      absent: { rawReal: rawLine({ path: 'y.txt' }), kind: 'kept', path: 'y.txt' },
      unmerged: { rawReal: rawLine({ path: 'x.txt', status: 'U' }), kind: 'kept', path: 'x.txt' },
      same: { rawReal: rawLine({ path: 'x.txt' }), kind: 'removed', path: '' },
      deleted: {
        rawReal: rawLine({ path: 'y.txt', status: 'D', newMode: '000000', newSha: '0'.repeat(40) }),
        kind: 'removed',
        path: '',
      },
    };
    for (const [name, item] of Object.entries(kinds)) {
      const git = worldOf({ rawReal: item.rawReal });
      const outcome = await saved(git);
      expect(outcome.kind, name).toBe(item.kind);
      const part = item.kind === 'kept' ? item.path : '';
      expect(outcome.kind === 'kept' ? outcome.reason : '', name).toContain(part);
    }
  });

  it('[ADSS-15] a changed regular file whose unfiltered bytes hash to another blob keeps the worktree, and a symlink, a mode change of a gitlink-free tree and a deletion are not hashed (invalid, valid)', async () => {
    const changed = worldOf({ hashes: { 'x.txt': 'e'.repeat(40) } });
    expect(await saved(changed)).toStrictEqual(
      keptWith(
        `${PATH} has bytes in x.txt that a git attribute or filter changed when it was staged`,
      ),
    );
    expect(methods(changed)).not.toContain('writePatch');
    const mixed = worldOf({
      rawCached:
        rawLine({ path: 'x.txt' }) +
        rawLine({ path: 'link', oldMode: '120000', newMode: '120000' }) +
        rawLine({ path: 'gone.txt', status: 'D', newMode: '000000', newSha: '0'.repeat(40) }),
    });
    expect((await saved(mixed)).kind).toBe('removed');
    expect(mixed.calls.find((call) => call.method === 'hashFiles')?.args).toStrictEqual([
      PATH,
      ['x.txt'],
    ]);
  });

  it('[ADSS-16] a path with a line break cannot be hashed in a batch and keeps the worktree (exceptional)', async () => {
    const git = worldOf({ rawCached: rawLine({ path: 'odd\nname.txt' }) });
    expect(await saved(git)).toStrictEqual(
      keptWith(`${PATH} has a path with a line break: odd\nname.txt`),
    );
    expect(methods(git)).not.toContain('hashFiles');
  });

  it('[ADSS-17] a broken raw list or a hash count that is wrong keeps the worktree (exceptional)', async () => {
    const broken = worldOf({ rawCached: ':100644 100644 zz' });
    expect(await saved(broken)).toStrictEqual(
      keptWith(`the changes of ${PATH} cannot be read: the list is broken`),
    );
    const withShort = worldOf({ rawCached: rawLine({ path: 'x.txt', newSha: RAW_NEW_SHA }) });
    withShort.failNext('hashFiles', 'the count of hashes is not the count of files');
    expect((await saved(withShort)).kind).toBe('kept');
  });

  it('[ADSS-18] the staged copy is dropped after a kept and after a removed outcome, and never before the patch is written (valid)', async () => {
    const removed = worldOf();
    await saved(removed);
    const order = methods(removed);
    expect(order.indexOf('dropStage')).toBeGreaterThan(order.indexOf('checkPatchApplied'));
    expect(order.indexOf('dropStage')).toBeLessThan(order.indexOf('removeWorktree'));
    expect(removed.calls.find((call) => call.method === 'dropStage')?.args).toStrictEqual([STAGE]);
    const keptGit = worldOf({ rawCached: '' });
    await saved(keptGit);
    expect(methods(keptGit)).toContain('dropStage');
  });

  it('[ADSS-19] a staging that fails on a tree with a path named .git tells the .git path, and one with no such path or with a search that fails tells the staging error, and nothing is removed (invalid, exceptional)', async () => {
    const nested = worldOf({ nested: { [PATH]: ['deep/.GIT'] } });
    nested.failNext('stageCopy', "error: invalid path 'deep/.GIT'");
    expect(await saved(nested)).toStrictEqual(
      keptWith(`${PATH} holds a path named .git at deep/.GIT`),
    );
    expect(methods(nested)).toStrictEqual([
      'operationIn',
      'adminDir',
      'indexTags',
      'stageCopy',
      'nestedGitPaths',
    ]);
    const plain = worldOf();
    plain.failNext('stageCopy', 'broken');
    expect(await saved(plain)).toStrictEqual(
      keptWith(`the changes of ${PATH} cannot be staged: broken`),
    );
    const blind = worldOf({ nested: { [PATH]: ['deep/.GIT'] } });
    blind.failNext('stageCopy', 'broken');
    blind.failNext('nestedGitPaths', 'timed out');
    expect(await saved(blind)).toStrictEqual(
      keptWith(`the changes of ${PATH} cannot be staged: broken`),
    );
    expect(methods(blind)).not.toContain('removeWorktree');
  });
});
