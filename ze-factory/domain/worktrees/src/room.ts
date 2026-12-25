import { map } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { GitError, SerialLock, StateError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { isBuildDaemon } from './daemon.ts';
import { workIgnored } from './ignored.ts';
import { hiddenReason } from './scratch-keep.ts';
import { MAIN_REF, scratchRootOf } from './worktree-plan.ts';

export const ROOM_FOLDER = 'room';

export interface RoomOwner {
  readonly runID: string;
  readonly instance: string;
}
export interface RoomInput extends RoomOwner {
  readonly path: string;
}
export type RoomMade =
  | { readonly kind: 'made' | 'reused'; readonly path: string }
  | { readonly kind: 'failed'; readonly detail: string };
export type RoomRemoved =
  | { readonly kind: 'removed' }
  | { readonly kind: 'kept'; readonly reason: string };

export interface RoomLeft {
  readonly kind: 'left';
}

export type RoomVerdict = { readonly ok: true } | { readonly ok: false; readonly reason: string };
type Verdict = RoomVerdict;

export const ROOM_PASSED: RoomVerdict = Object.freeze({ ok: true });
const PASSED = ROOM_PASSED;

export function roomPathOf(mainClone: string, worktreesFolder: string, runID: string): string {
  return `${scratchRootOf(mainClone, worktreesFolder, runID)}/${ROOM_FOLDER}`;
}

function refused(reason: string): Verdict {
  return { ok: false, reason };
}

function quoted(value: string | undefined): string {
  return value === undefined ? 'missing' : `"${value}"`;
}

function firstRefusal(
  checks: readonly Op<Verdict>[],
  inTime: () => boolean,
): Op<Verdict | undefined> {
  return op('first-room-refusal')(async (ctx) => {
    for (const check of checks) {
      if (!inTime()) return undefined;
      const verdict = await ctx.use(check);
      if (!verdict.ok) return verdict;
    }
    return PASSED;
  });
}

function allPassed(checks: readonly Op<Verdict>[]): Op<Verdict> {
  return map(
    firstRefusal(checks, () => true),
    (verdict) => verdict ?? refused('the room was not checked'),
  );
}

function markOfRoom(git: GitPort, path: string, runID: string): Op<Verdict> {
  return op('check-room-mark')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    if (!mark.ok) return refused(`the mark of the room ${path} cannot be read: ${mark.detail}`);
    return mark.value === runID
      ? PASSED
      : refused(`the mark of the room ${path} is ${quoted(mark.value)}, not this run`);
  });
}

function instanceOfRoom(git: GitPort, path: string, own: string): Op<Verdict> {
  return op('check-room-instance')(async (ctx) => {
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!instance.ok) {
      return refused(`the instance of the room ${path} cannot be read: ${instance.detail}`);
    }
    return instance.value === own
      ? PASSED
      : refused(`the instance of the room ${path} is ${quoted(instance.value)}, not this runner`);
  });
}

function ownerChecks(git: GitPort, path: string, owner: RoomOwner): readonly Op<Verdict>[] {
  return [markOfRoom(git, path, owner.runID), instanceOfRoom(git, path, owner.instance)];
}

export function ownerOfRoom(git: GitPort, path: string, owner: RoomOwner): Op<Verdict> {
  return allPassed(ownerChecks(git, path, owner));
}

function reuseOrRefuse(git: GitPort, input: RoomInput): Op<RoomMade> {
  return op('reuse-room')(async (ctx) => {
    const owned = await ctx.use(ownerOfRoom(git, input.path, input));
    return owned.ok
      ? { kind: 'reused', path: input.path }
      : { kind: 'failed', detail: owned.reason };
  });
}

function addRoom(git: GitPort, lock: SerialLock, input: RoomInput): Op<RoomMade, StateError> {
  return op<{ errors: StateError }>('add-room')(async (ctx) => {
    const { path } = input;
    const added = await ctx.use(
      attemptGit(lock.run(git.addWorktree({ kind: 'detached', path, commitish: MAIN_REF }))),
    );
    if (!added.ok) return { kind: 'failed', detail: added.detail };
    const marked = await ctx.use(attemptGit(git.markWorktree(path, input.runID, input.instance)));
    if (marked.ok) return { kind: 'made', path };
    const undone = await ctx.use(attemptGit(lock.run(git.removeWorktree(path, false))));
    return {
      kind: 'failed',
      detail: undone.ok
        ? marked.detail
        : `${marked.detail}; the fresh room was not removed: ${undone.detail}`,
    };
  });
}

export function makeRoom(
  git: GitPort,
  lock: SerialLock,
  input: RoomInput,
): Op<RoomMade, StateError> {
  return op<{ errors: StateError }>('make-room')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    if (!trees.ok) return { kind: 'failed', detail: trees.detail };
    if (trees.value.some((tree) => tree.path === input.path)) {
      return ctx.use(reuseOrRefuse(git, input));
    }
    return ctx.use(addRoom(git, lock, input));
  });
}

export function processesOfRoom(git: GitPort, path: string): Op<Verdict> {
  return op('check-room-processes')(async (ctx) => {
    const listed = await ctx.use(attemptGit(git.processesIn(path)));
    if (!listed.ok) {
      return refused(`the processes of the room ${path} cannot be listed: ${listed.detail}`);
    }
    const first = listed.value.find((entry) => !isBuildDaemon(entry.command, path));
    return first === undefined
      ? PASSED
      : refused(`process ${String(first.pid)} ${first.command} still works in the room ${path}`);
  });
}

function statusOfRoom(git: GitPort, path: string): Op<Verdict> {
  return op('check-room-status')(async (ctx) => {
    const dirty = await ctx.use(attemptGit(git.status(path)));
    if (!dirty.ok) return refused(`the status of the room ${path} cannot be read: ${dirty.detail}`);
    return dirty.value.length === 0
      ? PASSED
      : refused(`the room ${path} holds ${String(dirty.value.length)} changed paths`);
  });
}

function hiddenOfRoom(git: GitPort, path: string): Op<Verdict> {
  return map(hiddenReason(git, path), (hidden) =>
    hidden === undefined ? PASSED : refused(hidden),
  );
}

function ignoredOfRoom(git: GitPort, path: string): Op<Verdict> {
  return op('check-room-ignored')(async (ctx) => {
    const ignored = await ctx.use(attemptGit(git.ignored(path)));
    if (!ignored.ok) {
      return refused(`the ignored files of the room ${path} cannot be read: ${ignored.detail}`);
    }
    const work = workIgnored(ignored.value);
    return work.length === 0
      ? PASSED
      : refused(`the room ${path} holds ${String(work.length)} ignored work paths`);
  });
}

function changeChecks(git: GitPort, path: string): readonly Op<Verdict>[] {
  return [statusOfRoom(git, path), hiddenOfRoom(git, path), ignoredOfRoom(git, path)];
}

export function changesOfRoom(git: GitPort, path: string): Op<Verdict> {
  return allPassed(changeChecks(git, path));
}

function commitsOfRoom(git: GitPort, path: string): Op<Verdict> {
  return op('check-room-commits')(async (ctx) => {
    const own = await ctx.use(attemptGit(git.countCommits(path, `${MAIN_REF}..HEAD`)));
    if (!own.ok) return refused(`the commits of the room ${path} cannot be counted: ${own.detail}`);
    return own.value === 0
      ? PASSED
      : refused(`the room ${path} holds ${String(own.value)} commits that ${MAIN_REF} lacks`);
  });
}

function verdictOfRoom(
  git: GitPort,
  path: string,
  owner: RoomOwner,
  inTime: () => boolean,
): Op<Verdict | undefined> {
  return firstRefusal(
    [
      ...ownerChecks(git, path, owner),
      commitsOfRoom(git, path),
      ...changeChecks(git, path),
      processesOfRoom(git, path),
    ],
    inTime,
  );
}

function removedInTime(
  git: GitPort,
  input: RoomInput & { readonly inTime: () => boolean },
): Op<RoomRemoved | RoomLeft, GitError> {
  const { path, inTime } = input;
  return op<{ errors: GitError }>('remove-room-in-time')(async (ctx) => {
    const owned = await ctx.use(firstRefusal(ownerChecks(git, path, input), inTime));
    if (owned === undefined) return { kind: 'left' };
    if (!owned.ok) return { kind: 'kept', reason: owned.reason };
    if (!inTime()) return { kind: 'left' };
    await ctx.use(git.removeWorktree(path, false));
    return { kind: 'removed' };
  });
}

export function removeRoomInTime(
  git: GitPort,
  lock: SerialLock,
  input: RoomInput & { readonly inTime: () => boolean },
): Op<RoomRemoved | RoomLeft, StateError> {
  const { path, inTime } = input;
  return op<{ errors: StateError }>('remove-room')(async (ctx) => {
    const verdict = await ctx.use(verdictOfRoom(git, path, input, inTime));
    if (verdict === undefined) return { kind: 'left' };
    if (!verdict.ok) return { kind: 'kept', reason: verdict.reason };
    const removed = await ctx.use(attemptGit(lock.run(removedInTime(git, input))));
    return removed.ok
      ? removed.value
      : { kind: 'kept', reason: `the room ${path} was not removed: ${removed.detail}` };
  });
}

export function removeRoom(
  git: GitPort,
  lock: SerialLock,
  path: string,
  owner: RoomOwner,
): Op<RoomRemoved, StateError> {
  return map(
    removeRoomInTime(git, lock, { ...owner, path, inTime: () => true }),
    (end): RoomRemoved =>
      end.kind === 'left' ? { kind: 'kept', reason: `the room ${path} was not checked` } : end,
  );
}
