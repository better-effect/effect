import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { fakeGit } from '@better-effect/zf-testkit';
import { saveThenRemoveScratch } from '../src/scratch-save.ts';

const PATH = '/main/.worktrees/scratch/run-1/red-review-7-scratch';
const PATCH = 'diff --git a/a.txt b/a.txt\n+one\n';

function saver(
  saved: string[],
  result: string | undefined,
): (patch: string) => Op<string | undefined> {
  return (patch) => async () => {
    saved.push(patch);
    return Promise.resolve(ok(result));
  };
}

function methods(git: ReturnType<typeof fakeGit>): readonly string[] {
  return git.calls.map((call) => call.method);
}

describe('saveThenRemoveScratch: unit tests generated from this BDD description. Given a detached scratch worktree that holds changes. When the changes are staged, read as one patch, saved and read back. Then the worktree is removed with force, and only then. Given a patch that is empty, not saved or not read back, or a git step that fails. Then the worktree is kept, the reason is told and no removal is tried.', () => {
  it('[ADSS-01] the changes are staged, read as a patch, saved and then the worktree is removed with force (valid)', async () => {
    const git = fakeGit({ diffCached: PATCH });
    const saved: string[] = [];
    const outcome = await run(
      saveThenRemoveScratch(git, {
        path: PATH,
        lock: undefined,
        save: saver(saved, '/runs/a.patch'),
      }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'removed', patch: '/runs/a.patch' },
    });
    expect(saved).toStrictEqual([PATCH]);
    expect(methods(git)).toStrictEqual(['stageAll', 'diffCached', 'removeWorktree']);
    expect(git.calls.at(-1)?.args).toStrictEqual([PATH, true]);
  });

  it('[ADSS-02] the removal runs inside the lock when a lock is given (valid)', async () => {
    const git = fakeGit({ diffCached: PATCH });
    const lock = serialLock();
    const outcome = await run(
      saveThenRemoveScratch(git, { path: PATH, lock, save: saver([], '/runs/a.patch') }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'removed', patch: '/runs/a.patch' },
    });
    expect(methods(git)).toStrictEqual(['stageAll', 'diffCached', 'removeWorktree']);
  });

  it('[ADSS-03] an empty patch keeps the worktree and nothing is saved (invalid)', async () => {
    const git = fakeGit({ diffCached: '  \n' });
    const saved: string[] = [];
    const outcome = await run(
      saveThenRemoveScratch(git, {
        path: PATH,
        lock: undefined,
        save: saver(saved, '/runs/a.patch'),
      }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'kept', reason: `the changes of ${PATH} give an empty patch` },
    });
    expect(saved).toStrictEqual([]);
    expect(methods(git)).toStrictEqual(['stageAll', 'diffCached']);
  });

  it('[ADSS-04] a patch that was not saved or not read back keeps the worktree (invalid)', async () => {
    const git = fakeGit({ diffCached: PATCH });
    const outcome = await run(
      saveThenRemoveScratch(git, { path: PATH, lock: undefined, save: saver([], undefined) }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'kept', reason: `the patch of ${PATH} was not saved or not read back` },
    });
    expect(methods(git)).toStrictEqual(['stageAll', 'diffCached']);
  });

  it('[ADSS-05] a staging that fails keeps the worktree and reads no diff (exceptional)', async () => {
    const git = fakeGit({ diffCached: PATCH });
    git.failNext('stageAll', 'index locked');
    const outcome = await run(
      saveThenRemoveScratch(git, { path: PATH, lock: undefined, save: saver([], '/runs/a.patch') }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'kept',
        reason: `the changes of ${PATH} cannot be staged: index locked`,
      },
    });
    expect(methods(git)).toStrictEqual(['stageAll']);
  });

  it('[ADSS-06] a diff that fails keeps the worktree (exceptional)', async () => {
    const git = fakeGit({ diffCached: PATCH });
    git.failNext('diffCached', 'bad object');
    const outcome = await run(
      saveThenRemoveScratch(git, { path: PATH, lock: undefined, save: saver([], '/runs/a.patch') }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: {
        kind: 'kept',
        reason: `the changes of ${PATH} cannot be read: bad object`,
      },
    });
    expect(methods(git)).toStrictEqual(['stageAll', 'diffCached']);
  });

  it('[ADSS-07] a removal that fails after the patch is saved keeps the worktree and tells why (exceptional)', async () => {
    const git = fakeGit({ diffCached: PATCH });
    git.failNext('removeWorktree', 'locked');
    const outcome = await run(
      saveThenRemoveScratch(git, { path: PATH, lock: undefined, save: saver([], '/runs/a.patch') }),
    );
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'kept', reason: `${PATH} was not removed: locked` },
    });
  });
});
