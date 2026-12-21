import { ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { saveThenRemoveScratch } from '../src/scratch-save.ts';
import type { PatchSink } from '../src/scratch-save.ts';

const PATH = '/main/.worktrees/scratch/run-1/red-review-7-scratch';
const NAME = 'red-review-7-scratch';
const FILE = '/runs/scratch-red-review-7-scratch.patch';
const BASE = 'c'.repeat(40);

interface Sealed {
  readonly names: string[];
  readonly sealed: { readonly file: string; readonly base: string }[];
  readonly sink: PatchSink;
}

function sinkWith(file: string | null = FILE, seals = true): Sealed {
  const names: string[] = [];
  const sealed: { file: string; base: string }[] = [];
  return {
    names,
    sealed,
    sink: {
      fileOf: (name) => async () => {
        names.push(name);
        return Promise.resolve(ok(file ?? undefined));
      },
      seal: (input) => async () => {
        sealed.push(input);
        return Promise.resolve(ok(seals));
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

describe('saveThenRemoveScratch: unit tests generated from this BDD description: Given a detached scratch worktree that holds changes. When the runner checks that no operation is in progress, stages the changes, checks that no nested repository is staged, lets git write the patch file itself, proves with git apply that the file on disk matches the staged changes, and the sink seals the file with the base sha. Then the worktree is removed with force, and only then. Given an operation in progress, a nested repository or worktree, an empty change, a patch that is not written, does not match or is not sealed, or any git step that fails. Then the worktree is kept, the reason is told and no removal is tried.', () => {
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
      'stageAll',
      'diffCachedRaw',
      'head',
      'writePatch',
      'checkPatchApplied',
      'removeWorktree',
    ]);
    expect(git.calls.find((call) => call.method === 'writePatch')?.args).toStrictEqual([
      PATH,
      FILE,
    ]);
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
      ':000000 160000 0000000 1111111 A\tnested\n',
      ':160000 160000 1111111 2222222 M\tnested\n:100644 100644 aaaa bbbb M\tx.txt\n',
      ':100644 100644 aaaa bbbb M\tx.txt\n:000000 160000 0000000 1111111 A\tdeep/inner\n',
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
    expect(await saved(unsealed, sinkWith(FILE, false).sink)).toStrictEqual(
      keptWith(`the patch of ${PATH} was not saved or not read back`),
    );
    expect(methods(unsealed)).not.toContain('removeWorktree');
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
      keptWith(`the patch ${FILE} does not match ${PATH}: error: patch failed`),
    );
    expect(made.sealed).toStrictEqual([]);
    expect(methods(git)).not.toContain('removeWorktree');
  });

  it('[ADSS-08] an operation state, a staging, a raw diff, a head or a write that fails keeps the worktree and tells why (exceptional)', async () => {
    const cases: readonly {
      readonly method: 'operationIn' | 'stageAll' | 'diffCachedRaw' | 'head' | 'writePatch';
      readonly reason: string;
    }[] = [
      {
        method: 'operationIn',
        reason: 'its operation state cannot be read: broken',
      },
      { method: 'stageAll', reason: `the changes of ${PATH} cannot be staged: broken` },
      { method: 'diffCachedRaw', reason: `the changes of ${PATH} cannot be read: broken` },
      { method: 'head', reason: `the head of ${PATH} cannot be read: broken` },
      { method: 'writePatch', reason: `the patch of ${PATH} cannot be written: broken` },
    ];
    for (const item of cases) {
      const git = worldOf();
      git.failNext(item.method, 'broken');
      expect(await saved(git), item.method).toStrictEqual(keptWith(item.reason));
      expect(methods(git), item.method).not.toContain('removeWorktree');
    }
  });

  it('[ADSS-09] a removal that fails after the patch is sealed keeps the worktree and tells why (exceptional)', async () => {
    const git = worldOf();
    git.failNext('removeWorktree', 'locked');
    expect(await saved(git)).toStrictEqual(keptWith(`${PATH} was not removed: locked`));
  });
});
