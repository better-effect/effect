import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { isOwnedMark, ownedEnded } from './leftover-owner.ts';
import type { OwnerScope } from './leftover-owner.ts';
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

export interface LeftAsideAsk {
  readonly scope: OwnerScope;
  readonly toOf: (runID: string) => string;
}
export interface RoomMovedAside {
  readonly from: string;
  readonly to: string;
}
export type LeftAside =
  | ({ readonly kind: 'moved' } & RoomMovedAside)
  | { readonly kind: 'kept'; readonly reason: string };

const STAMP_DIGITS = 14;

export function asideStampOf(now: number): string {
  return new Date(now).toISOString().replaceAll(/\D/gu, '').slice(0, STAMP_DIGITS);
}

export function asideStampNameOf(stamp: string): string {
  return `${ASIDE_PREFIX}-${stamp}-scratch`;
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

function leftReasonOf(aside: RoomAside, path: string): string {
  if (aside.kind === 'kept' || aside.kind === 'not-own') return aside.reason;
  return aside.kind === 'clean'
    ? `the room ${path} holds no change to set aside`
    : `the room ${path} is not listed`;
}

export interface LeftAsideInput {
  readonly path: string;
  readonly ask: LeftAsideAsk;
  readonly by?: string;
}

function ownMarkOf(git: GitPort, scope: OwnerScope, path: string): Op<string | undefined> {
  return op('room-left-own-mark')(async (ctx) => {
    if (scope.instance === '') return undefined;
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    if (!mark.ok || mark.value === undefined) return undefined;
    if (!isOwnedMark(scope.owner, mark.value)) return undefined;
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    return instance.ok && instance.value === scope.instance ? mark.value : undefined;
  });
}

function slotlessMark(git: GitPort, input: LeftAsideInput): Op<string | undefined> {
  const { path, by } = input;
  const { scope } = input.ask;
  return op('room-left-slotless-mark')(async (ctx) => {
    if (by === undefined) return undefined;
    const mark = await ctx.use(ownMarkOf(git, scope, path));
    if (mark === undefined || mark === by) return undefined;
    if ((await ctx.use(scope.standing(by))) !== 'live') return undefined;
    return (await ctx.use(scope.standing(mark))) === 'unknown' ? mark : undefined;
  });
}

export function setLeftRoomAside(
  git: GitPort,
  lock: SerialLock | undefined,
  input: LeftAsideInput,
): Op<LeftAside> {
  const { path, ask } = input;
  return op('room-set-left-aside')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const entry = trees.ok ? trees.value.find((tree) => tree.path === path) : undefined;
    if (entry === undefined) return { kind: 'kept', reason: `the room ${path} is not listed` };
    const mark =
      (await ctx.use(ownedEnded(git, ask.scope, entry))) ??
      (await ctx.use(slotlessMark(git, input)));
    if (mark === undefined) {
      return { kind: 'kept', reason: `the room ${path} is not of an ended run of this runner` };
    }
    const to = ask.toOf(mark);
    const aside = await ctx.use(setRoomAside(git, lock, { path, runID: mark, to }));
    return aside.kind === 'moved'
      ? { kind: 'moved', from: path, to }
      : { kind: 'kept', reason: leftReasonOf(aside, path) };
  });
}
