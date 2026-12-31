import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { valueOp } from '@better-effect/zf-model';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { WorktreeEntry } from '@better-effect/zf-ports';
import { SCRATCH_SUBFOLDER, SLOT_ROOM_PREFIX, noteTidy } from '@better-effect/zf-worktrees';
import type { TidyNote } from '@better-effect/zf-worktrees';
import { recentWorktrees } from './housekeeping.ts';
import type { PruneCounts, WorktreeAge } from './housekeeping.ts';
import { liveWorktreePaths, pruneAtStart } from './wiring-leftovers.ts';
import type { StartPruneInput } from './wiring-leftovers.ts';

const SLOT_ROOM_MARK = `/${SCRATCH_SUBFOLDER}/${SLOT_ROOM_PREFIX}`;
export const RECENT_WHY = 'it is younger than the time that the runner keeps it';

export interface RecentRule {
  readonly roots: readonly string[];
  readonly scratchMarks: readonly string[];
  readonly scratchKeepDays: number;
  readonly modifiedAt: (path: string) => Op<number | undefined, StateError>;
  readonly now: number;
}

const AGES_PER_TURN = 50;

function ageOf(rule: RecentRule, path: string): Op<WorktreeAge> {
  return op('worktree-tidy-age')(async (task) => {
    const read = await task.use(settle(rule.modifiedAt(path)));
    return { path, changedAt: read.kind === 'ok' ? read.value : undefined };
  });
}

interface TidyKeeps {
  readonly recent: ReadonlySet<string>;
  readonly changes: ReadonlySet<string>;
}

function keepsOf(rule: RecentRule, entries: readonly WorktreeEntry[]): Op<TidyKeeps> {
  return op('worktree-tidy-keeps')(async (task) => {
    const ages: WorktreeAge[] = [];
    for (const entry of entries) ages.push(await task.use(ageOf(rule, entry.path)));
    const recent = recentWorktrees(ages, { ...rule, scratchMarks: [SLOT_ROOM_MARK] });
    return { recent, changes: recentWorktrees(ages, rule) };
  });
}

export function recentPaths(rule: RecentRule, paths: readonly string[]): Op<ReadonlySet<string>> {
  return op('worktree-tidy-recent')(async (task) => {
    const ages: WorktreeAge[] = [];
    for (const [at, path] of paths.entries()) {
      if (at > 0 && at % AGES_PER_TURN === 0) await task.sleep(0);
      ages.push(await task.use(ageOf(rule, path)));
    }
    return recentWorktrees(ages, { ...rule, scratchMarks: [SLOT_ROOM_MARK] });
  });
}

function noteKept(
  base: StartPruneInput,
  entries: readonly WorktreeEntry[],
  recent: ReadonlySet<string>,
): void {
  const live = liveWorktreePaths(base.state);
  for (const { path } of entries) {
    if (live.has(path))
      noteTidy(base, { path, outcome: 'kept-in-use', why: 'its run holds a slot' });
    else if (recent.has(path)) noteTidy(base, { path, outcome: 'kept-recent', why: RECENT_WHY });
  }
}

export function tidyPass(
  base: StartPruneInput,
  input: {
    readonly entries: readonly WorktreeEntry[];
    readonly skip: ReadonlySet<string>;
    readonly recent: RecentRule;
  },
): Op<PruneCounts, StateError | GitError> {
  return op<{ errors: StateError | GitError }>('worktree-tidy-pass')(async (task) => {
    const { recent, changes } = await task.use(keepsOf(input.recent, input.entries));
    noteKept(base, input.entries, recent);
    const scan = await task.use(settle(base.git.workedFolders()));
    return task.use(
      pruneAtStart({
        ...base,
        git: { ...base.git, worktrees: () => valueOp(input.entries) },
        extraKeep: new Set([...(base.extraKeep ?? []), ...input.skip, ...recent]),
        keepChanges: changes,
        ...(scan.kind === 'ok' ? { worked: scan.value } : {}),
      }),
    );
  });
}

export function noteOrUnjudged(notes: ReadonlyMap<string, TidyNote>, path: string): TidyNote {
  return (
    notes.get(path) ?? {
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      outcome: 'not-judged',
      why: 'the pass gave no verdict for it',
    }
  );
}
