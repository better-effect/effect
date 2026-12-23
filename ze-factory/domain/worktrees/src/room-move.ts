import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock, StateError } from '@better-effect/zf-model';
import type { GitPort, WorktreeEntry } from '@better-effect/zf-ports';
import { ROOM_PASSED, changesOfRoom, processesOfRoom } from './room.ts';
import type { RoomVerdict } from './room.ts';

export type CarriedState =
  | { readonly kind: 'at-main' }
  | { readonly kind: 'behind-main' }
  | { readonly kind: 'refused'; readonly reason: string };

function refused(reason: string): RoomVerdict {
  return { ok: false, reason };
}

function instanceOfRoom(git: GitPort, path: string, instance: string): Op<RoomVerdict> {
  return op('check-room-instance')(async (ctx) => {
    const read = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!read.ok) return refused(`the instance of the room ${path} cannot be read: ${read.detail}`);
    return read.value === instance
      ? ROOM_PASSED
      : refused(`the room ${path} belongs to another runner`);
  });
}

export function carriedState(
  git: GitPort,
  input: { readonly entry: WorktreeEntry; readonly main: string; readonly instance: string },
): Op<CarriedState> {
  const { entry } = input;
  return op('check-room-carried')(async (ctx) => {
    if (entry.branch !== undefined) {
      return {
        kind: 'refused',
        reason: `the room ${entry.path} is on the branch ${entry.branch}, not detached`,
      };
    }
    for (const check of [
      instanceOfRoom(git, entry.path, input.instance),
      processesOfRoom(git, entry.path),
      changesOfRoom(git, entry.path),
    ]) {
      const verdict = await ctx.use(check);
      if (!verdict.ok) return { kind: 'refused', reason: verdict.reason };
    }
    return { kind: entry.head === input.main ? 'at-main' : 'behind-main' };
  });
}

export function movedToMain(
  git: GitPort,
  lock: SerialLock,
  input: {
    readonly path: string;
    readonly main: string;
    readonly runID: string;
    readonly instance: string;
  },
): Op<boolean, StateError> {
  const { path, main } = input;
  return op<{ errors: StateError }>('room-move-to-main')(async (ctx) => {
    const moved = await ctx.use(attemptGit(lock.run(git.checkoutDetached(path, main))));
    if (!moved.ok) return false;
    const marked = await ctx.use(
      attemptGit(lock.run(git.markWorktree(path, input.runID, input.instance))),
    );
    return marked.ok;
  });
}
