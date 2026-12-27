import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitError, SerialLock, StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { removeRoomInTime } from './room.ts';
import { slotRoomPathOf } from './room-reuse.ts';
import { isSamePath } from './worktrees-root.ts';

export const RETIRE_PARALLEL = 6;

export type RoomEnd =
  | { readonly path: string; readonly kind: 'removed' }
  | { readonly path: string; readonly kind: 'kept'; readonly reason: string }
  | { readonly path: string; readonly kind: 'left' };

export interface RetireInput {
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly slots: readonly string[];
  readonly instance: string;
  readonly runs: ReadonlySet<string>;
  readonly inTime: () => boolean;
  readonly onFound?: (rooms: number) => void;
  readonly onEnd?: (end: RoomEnd) => void;
}

function keptUnread(path: string, what: 'instance' | 'mark', detail: string): RoomEnd {
  return {
    path,
    kind: 'kept',
    reason: `the ${what} of the room ${path} cannot be read: ${detail}`,
  };
}

function endOf(
  git: GitPort,
  lock: SerialLock,
  input: RetireInput,
  path: string,
): Op<RoomEnd | undefined, StateError> {
  const { instance, runs, inTime } = input;
  return op<{ errors: StateError }>('retire-one-room')(async (ctx) => {
    if (!inTime()) return { path, kind: 'left' };
    const own = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!own.ok) return keptUnread(path, 'instance', own.detail);
    if (own.value === undefined) return keptUnread(path, 'instance', 'the room names no instance');
    if (own.value !== instance) return undefined;
    if (!inTime()) return { path, kind: 'left' };
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    if (!mark.ok) return keptUnread(path, 'mark', mark.detail);
    const runID = mark.value ?? '';
    if (!runs.has(runID)) {
      const reason = `the mark of the room ${path} is "${runID}", not an ended run of this director`;
      return { path, kind: 'kept', reason };
    }
    const removed = await ctx.use(removeRoomInTime(git, lock, { path, runID, instance, inTime }));
    return removed.kind === 'kept'
      ? { path, kind: 'kept', reason: removed.reason }
      : { path, kind: removed.kind };
  });
}

function retireOne(
  git: GitPort,
  lock: SerialLock,
  input: RetireInput,
  path: string,
): Op<RoomEnd | undefined, StateError> {
  return op<{ errors: StateError }>('retire-room-and-tell')(async (ctx) => {
    const end = await ctx.use(endOf(git, lock, input, path));
    if (end !== undefined) input.onEnd?.(end);
    return end;
  });
}

export function retireRooms(
  git: GitPort,
  lock: SerialLock,
  input: RetireInput,
): Op<readonly RoomEnd[], GitError | StateError> {
  return op<{ errors: GitError | StateError }>('retire-rooms')(async (ctx) => {
    const own = input.slots.map((slot) =>
      slotRoomPathOf(input.mainClone, input.worktreesFolder, slot),
    );
    const trees = await ctx.use(git.worktrees());
    const rooms = trees.filter((tree) => own.some((path) => isSamePath(tree.path, path)));
    input.onFound?.(rooms.length);
    const ends = await ctx.use(
      all(
        rooms.map((room) => retireOne(git, lock, input, room.path)),
        { concurrency: RETIRE_PARALLEL },
      ),
    );
    return ends.filter((end) => end !== undefined);
  });
}
