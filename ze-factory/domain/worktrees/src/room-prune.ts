import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { ownedEnded } from './leftover-owner.ts';
import type { LeftoverScope, PruneInput } from './leftover.ts';
import { ROOM_FOLDER, removeRoom } from './room.ts';
import { boundedTidy } from './tidy-bound.ts';
import { noteTidy } from './tidy-note.ts';
import type { TidyOutcome } from './tidy-note.ts';
import { SCRATCH_SUBFOLDER } from './worktree-plan.ts';
import type { Pruned } from './worktree-plan.ts';

const NO_WORK = 'it holds no commit and no change of its own';
const ROOM_DEPTH = 2;

export function isRoomPath(root: string, path: string): boolean {
  const prefix = `${root}/${SCRATCH_SUBFOLDER}/`;
  if (!path.startsWith(prefix)) return false;
  const parts = path.slice(prefix.length).split('/');
  return parts.length === ROOM_DEPTH && parts[0] !== '' && parts[1] === ROOM_FOLDER;
}

function outcomeOfRoom(reason: string): TidyOutcome {
  if (reason.includes('commits that')) return 'kept-unpushed';
  return reason.includes('changed paths') || reason.includes('ignored work')
    ? 'kept-dirty'
    : 'kept-in-use';
}

function pruneRoom(
  git: GitPort,
  scope: LeftoverScope,
  entry: WorktreeEntry,
): Op<Pruned | undefined> {
  return op('prune-one-room')(async (ctx) => {
    const mark = await ctx.use(ownedEnded(git, scope, entry));
    if (mark === undefined) return undefined;
    const removed = await ctx.use(
      settle(removeRoom(git, scope.lock, entry.path, { runID: mark, instance: scope.instance })),
    );
    if (removed.kind === 'ok' && removed.value.kind === 'removed') {
      return { path: entry.path, name: ROOM_FOLDER, why: NO_WORK };
    }
    const why = removed.kind === 'ok' && removed.value.kind === 'kept' ? removed.value.reason : '';
    noteTidy(scope, { path: entry.path, outcome: outcomeOfRoom(why), why });
    return undefined;
  });
}

export function pruneRooms(
  git: GitPort,
  scope: LeftoverScope,
  input: PruneInput,
): Op<readonly Pruned[]> {
  return op('prune-rooms')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const pruned: Pruned[] = [];
    for (const entry of trees.ok ? trees.value : []) {
      if (!isRoomPath(input.root, entry.path) || input.keep.has(entry.path)) continue;
      const one = pruneRoom(git, scope, entry);
      const gone = await ctx.use(boundedTidy(scope, entry.path, input.bound, one));
      if (gone !== undefined) pruned.push(gone);
    }
    return pruned;
  });
}
