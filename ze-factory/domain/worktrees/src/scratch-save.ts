import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';

export type ScratchSaved =
  | { readonly kind: 'removed'; readonly patch: string }
  | { readonly kind: 'kept'; readonly reason: string };

export interface ScratchSaveInput {
  readonly path: string;
  readonly lock: SerialLock | undefined;
  readonly save: (patch: string) => Op<string | undefined>;
}

function locked<A>(lock: SerialLock | undefined, work: Op<A>): Op<A> {
  return lock === undefined ? work : lock.run(work);
}

function kept(reason: string): ScratchSaved {
  return { kind: 'kept', reason };
}

export function saveThenRemoveScratch(git: GitPort, input: ScratchSaveInput): Op<ScratchSaved> {
  const { path } = input;
  return op('save-then-remove-scratch')(async (ctx) => {
    const staged = await ctx.use(attemptGit(git.stageAll(path)));
    if (!staged.ok) return kept(`the changes of ${path} cannot be staged: ${staged.detail}`);
    const diff = await ctx.use(attemptGit(git.diffCached(path)));
    if (!diff.ok) return kept(`the changes of ${path} cannot be read: ${diff.detail}`);
    if (diff.value.trim() === '') return kept(`the changes of ${path} give an empty patch`);
    const saved = await ctx.use(input.save(diff.value));
    if (saved === undefined) return kept(`the patch of ${path} was not saved or not read back`);
    const removed = await ctx.use(locked(input.lock, attemptGit(git.removeWorktree(path, true))));
    return removed.ok
      ? { kind: 'removed', patch: saved }
      : kept(`${path} was not removed: ${removed.detail}`);
  });
}
