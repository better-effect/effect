import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GitError, StateError } from '@better-effect/zf-model';
import { recentWorktrees } from './housekeeping.ts';
import type { PruneCounts, WorktreeAge } from './housekeeping.ts';
import { pruneAtStart } from './wiring-leftovers.ts';
import type { StartPruneInput } from './wiring-leftovers.ts';

export interface RecentRule {
  readonly roots: readonly string[];
  readonly scratchMarks: readonly string[];
  readonly scratchKeepDays: number;
  readonly modifiedAt: (path: string) => Op<number | undefined, StateError>;
  readonly now: number;
}

function ageOf(rule: RecentRule, path: string): Op<WorktreeAge> {
  return op('worktree-tidy-age')(async (task) => {
    const read = await task.use(settle(rule.modifiedAt(path)));
    return { path, changedAt: read.kind === 'ok' ? read.value : undefined };
  });
}

export function tidyPass(
  base: StartPruneInput,
  input: {
    readonly slice: readonly string[];
    readonly skip: ReadonlySet<string>;
    readonly recent: RecentRule;
  },
): Op<PruneCounts, StateError | GitError> {
  return op<{ errors: StateError | GitError }>('worktree-tidy-pass')(async (task) => {
    const ages: WorktreeAge[] = [];
    for (const path of input.slice) ages.push(await task.use(ageOf(input.recent, path)));
    const recent = recentWorktrees(ages, {
      roots: input.recent.roots,
      scratchMarks: input.recent.scratchMarks,
      now: input.recent.now,
      scratchKeepDays: input.recent.scratchKeepDays,
    });
    const extraKeep = new Set([...(base.extraKeep ?? []), ...input.skip, ...recent]);
    return task.use(pruneAtStart({ ...base, extraKeep }));
  });
}
