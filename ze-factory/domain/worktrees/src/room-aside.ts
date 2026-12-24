import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { operationReason } from './operation.ts';
import { changesOfRoom, processesOfRoom } from './room.ts';

export const ASIDE_PREFIX = 'left-room';

export interface AsideAsk {
  readonly path: string;
  readonly runID: string;
  readonly to: string;
}
export type RoomAside =
  | { readonly kind: 'clean' }
  | { readonly kind: 'absent' }
  | { readonly kind: 'not-own'; readonly reason: string }
  | { readonly kind: 'moved'; readonly to: string }
  | { readonly kind: 'kept'; readonly reason: string };

export function asideNameOf(state: string, issue: number): string {
  return `${ASIDE_PREFIX}-${state}-${String(issue)}-scratch`;
}

function kept(reason: string): RoomAside {
  return { kind: 'kept', reason };
}

function ownState(git: GitPort, ask: AsideAsk): Op<RoomAside | undefined> {
  return op('room-aside-own')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    if (!trees.ok) return kept(`the worktrees cannot be listed: ${trees.detail}`);
    const entry = trees.value.find((tree) => tree.path === ask.path);
    if (entry === undefined) return { kind: 'absent' };
    if (entry.branch !== undefined) return kept(`the room ${ask.path} is on a branch`);
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(ask.path)));
    if (!mark.ok || mark.value !== ask.runID) {
      return { kind: 'not-own', reason: `the room ${ask.path} is not marked with ${ask.runID}` };
    }
    return undefined;
  });
}

function busyReason(git: GitPort, path: string): Op<string | undefined> {
  return op('room-aside-busy')(async (ctx) => {
    const processes = await ctx.use(processesOfRoom(git, path));
    if (!processes.ok) return processes.reason;
    return ctx.use(operationReason(git, path));
  });
}

function locked<A>(lock: SerialLock | undefined, work: Op<A>): Op<A> {
  return lock === undefined ? work : lock.run(work);
}

export function setRoomAside(
  git: GitPort,
  lock: SerialLock | undefined,
  ask: AsideAsk,
): Op<RoomAside> {
  return op('room-set-aside')(async (ctx) => {
    const own = await ctx.use(ownState(git, ask));
    if (own !== undefined) return own;
    const changes = await ctx.use(changesOfRoom(git, ask.path));
    if (changes.ok) return { kind: 'clean' };
    const busy = await ctx.use(busyReason(git, ask.path));
    if (busy !== undefined) return kept(busy);
    const moved = await ctx.use(locked(lock, attemptGit(git.moveWorktree(ask.path, ask.to))));
    return moved.ok ? { kind: 'moved', to: ask.to } : kept(moved.detail);
  });
}
