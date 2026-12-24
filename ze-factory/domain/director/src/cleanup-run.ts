import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError, valueOp } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { isTidyCandidate } from '@better-effect/zf-worktrees';
import type { TidyNote } from '@better-effect/zf-worktrees';
import type { StartPruneInput } from './wiring-leftovers.ts';
import { tidyPass } from './worktree-tidy.ts';
import type { RecentRule } from './worktree-tidy.ts';

export const DRY_RUN_REASON =
  'a scratch worktree with changes is saved as a patch and removed only with --apply';

export interface CleanupRunInput {
  readonly base: StartPruneInput;
  readonly recent: RecentRule;
  readonly apply: boolean;
}

function failing(): Op<string, GitError> {
  return op<{ errors: GitError }>('cleanup-dry-stage')(async (task) =>
    Promise.resolve(
      task.fail(new GitError({ message: DRY_RUN_REASON, args: ['dry-run'], stderr: '' })),
    ),
  );
}

export function dryGitOf(git: GitPort): GitPort {
  return { ...git, removeWorktree: () => valueOp(undefined), stageCopy: failing };
}

export function cleanupRun(input: CleanupRunInput): Op<readonly TidyNote[], StateError | GitError> {
  return op<{ errors: StateError | GitError }>('cleanup-run')(async (task) => {
    const found = new Map<string, TidyNote>();
    const git = input.apply ? input.base.git : dryGitOf(input.base.git);
    const entries = await task.use(git.worktrees());
    const shape = { root: input.base.root, legacyRoot: input.base.legacyRoot };
    const slice = entries.filter((entry) => isTidyCandidate(shape, entry)).map((each) => each.path);
    await task.use(
      tidyPass(
        { ...input.base, git, note: (note) => found.set(note.path, note) },
        { slice, skip: new Set(), recent: input.recent },
      ),
    );
    return slice.map(
      (path): TidyNote =>
        found.get(path) ?? {
          path,
          name: path.slice(path.lastIndexOf('/') + 1),
          outcome: 'kept-in-use',
          why: 'a live run or a recent worktree',
        },
    );
  });
}
