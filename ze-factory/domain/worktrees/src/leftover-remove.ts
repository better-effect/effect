import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { candidateOf } from './leftover-candidate.ts';
import type { Candidate } from './leftover-candidate.ts';
import { ownedEnded } from './leftover-owner.ts';
import type { OwnerScope } from './leftover-owner.ts';
import { holdsWork } from './leftover-work.ts';
import { operationReason } from './operation.ts';
import { hiddenReason, nestedGitReason } from './scratch-keep.ts';
import type { SerialLock } from '@better-effect/zf-model';
import type { Pruned } from './worktree-plan.ts';

export interface RemoveScope extends OwnerScope {
  readonly lock: SerialLock;
  readonly remoteBranches?: ReadonlySet<string>;
  readonly lockLight?: boolean;
}

const NO_WORK = 'it holds no commit and no change of its own';

function stillEmpty(
  git: GitPort,
  scope: RemoveScope,
  found: Candidate,
): Op<Candidate | string | undefined, GitError> {
  return op<{ errors: GitError }>('still-empty-checks')(async (ctx) => {
    const busy = await ctx.use(operationReason(git, found.entry.path));
    if (busy !== undefined) return busy;
    const again = await ctx.use(
      candidateOf(git, scope, {
        entry: found.entry,
        branch: found.branch,
        remote: found.remote,
      }),
    );
    if (again === undefined || holdsWork(again.work)) return undefined;
    const nested = await ctx.use(nestedGitReason(git, found.entry.path));
    if (nested !== undefined) return nested;
    const hidden = await ctx.use(hiddenReason(git, found.entry.path));
    return hidden ?? again;
  });
}

function removeIfStillEmpty(
  git: GitPort,
  scope: RemoveScope,
  found: Candidate,
): Op<true | string | undefined, GitError> {
  return op<{ errors: GitError }>('remove-if-still-empty')(async (ctx) => {
    const fresh = await ctx.use(stillEmpty(git, scope, found));
    if (fresh === undefined || typeof fresh === 'string') return fresh;
    await ctx.use(git.removeWorktree(found.entry.path, false));
    return true;
  });
}

export function removeIfUnchanged(
  git: GitPort,
  scope: RemoveScope,
  fresh: Candidate,
): Op<true | string | undefined, GitError> {
  return op<{ errors: GitError }>('remove-if-unchanged')(async (ctx) => {
    const { path } = fresh.entry;
    const busy = await ctx.use(operationReason(git, path));
    if (busy !== undefined) return busy;
    if ((await ctx.use(ownedEnded(git, scope, fresh.entry))) === undefined) return undefined;
    if ((await ctx.use(git.head(path))) !== fresh.work.head) return 'its head moved';
    await ctx.use(git.removeWorktree(path, false));
    return true;
  });
}

function removeAfterFreshChecks(
  git: GitPort,
  scope: RemoveScope,
  found: Candidate,
): Op<true | string | undefined, GitError> {
  return op<{ errors: GitError }>('remove-after-fresh-checks')(async (ctx) => {
    const fresh = await ctx.use(stillEmpty(git, scope, found));
    if (fresh === undefined || typeof fresh === 'string') return fresh;
    return ctx.use(scope.lock.run(removeIfUnchanged(git, scope, fresh)));
  });
}

export function removeEmpty(
  git: GitPort,
  scope: RemoveScope,
  found: Candidate,
  kept?: Pruned[],
): Op<Pruned | undefined> {
  return op('remove-empty-leftover')(async (ctx) => {
    const { path } = found.entry;
    const removal =
      scope.lockLight === true
        ? removeAfterFreshChecks(git, scope, found)
        : scope.lock.run(removeIfStillEmpty(git, scope, found));
    const removed = await ctx.use(attemptGit(removal));
    if (!removed.ok || removed.value === undefined) return undefined;
    if (removed.value === true) {
      const { merged } = found.work;
      return merged === undefined
        ? { path, name: found.name, why: NO_WORK }
        : { path, name: found.name, why: merged, merged: true };
    }
    kept?.push({ path, name: found.name, why: removed.value });
    return undefined;
  });
}
