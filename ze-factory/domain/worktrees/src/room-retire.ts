import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitError, SerialLock, StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { removeRoomInTime } from './room.ts';
import { slotRoomPathOf } from './room-reuse.ts';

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
  readonly inTime: () => boolean;
  readonly onFound?: (rooms: number) => void;
  readonly onEnd?: (end: RoomEnd) => void;
}

function endOf(
  git: GitPort,
  lock: SerialLock,
  input: RetireInput,
  path: string,
): Op<RoomEnd | undefined, StateError> {
  const { instance, inTime } = input;
  return op<{ errors: StateError }>('retire-one-room')(async (ctx) => {
    if (!inTime()) return { path, kind: 'left' };
    const own = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!own.ok) {
      const reason = `the instance of the room ${path} cannot be read: ${own.detail}`;
      return { path, kind: 'kept', reason };
    }
    if (own.value !== instance) return undefined;
    if (!inTime()) return { path, kind: 'left' };
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    const removed = await ctx.use(
      removeRoomInTime(git, lock, {
        path,
        runID: mark.ok ? (mark.value ?? '') : '',
        instance,
        inTime,
      }),
    );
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
    const own = new Set(
      input.slots.map((slot) => slotRoomPathOf(input.mainClone, input.worktreesFolder, slot)),
    );
    const trees = await ctx.use(git.worktrees());
    const rooms = trees.filter((tree) => own.has(tree.path));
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
