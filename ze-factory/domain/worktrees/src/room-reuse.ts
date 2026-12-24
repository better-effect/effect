import { createHash } from 'node:crypto';
import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock, StateError } from '@better-effect/zf-model';
import type { Exec, GitPort } from '@better-effect/zf-ports';
import type { RunFiles } from '@better-effect/zf-state';
import { prepareWorktree } from './prepare.ts';
import type { PrepareInput } from './prepare.ts';
import { ROOM_FOLDER, makeRoom, ownerOfRoom, removeRoom } from './room.ts';
import { setLeftRoomAside } from './room-aside.ts';
import type { LeftAsideAsk, RoomMovedAside } from './room-aside.ts';
import { carriedState, movedToMain } from './room-move.ts';
import { MAIN_REF, SCRATCH_SUBFOLDER, scratchRootOf } from './worktree-plan.ts';

export const SLOT_ROOM_PREFIX = 'slot-';
export const ROOM_PREPARED_FILE = 'room-prepared';
export const MODULES_FILE = 'node_modules/.modules.yaml';
const SLOT_ROOM_DEPTH = 2;

export interface RoomPrepare {
  readonly exec: Exec;
  readonly input: Omit<PrepareInput, 'worktree'>;
}
export interface RoomAsk {
  readonly runID: string;
  readonly instance: string;
  readonly path: string;
  readonly fallback: string;
  readonly built: readonly string[];
  readonly files: RunFiles;
  readonly prepare: RoomPrepare | undefined;
  readonly aside?: LeftAsideAsk;
}
export interface RoomKept {
  readonly path: string;
  readonly reason: string;
}
export type RoomHow = 'made' | 'reused' | 'moved' | 'same-run';
export type RoomAcquired =
  | {
      readonly kind: 'ready';
      readonly path: string;
      readonly how: RoomHow;
      readonly prepared: boolean;
      readonly kept: readonly RoomKept[];
      readonly aside?: RoomMovedAside;
    }
  | {
      readonly kind: 'prepare-failed';
      readonly path: string;
      readonly cause: string;
      readonly log: string;
      readonly kept: readonly RoomKept[];
      readonly aside?: RoomMovedAside;
    }
  | { readonly kind: 'stopped'; readonly path: string }
  | {
      readonly kind: 'failed';
      readonly detail: string;
      readonly kept: readonly RoomKept[];
      readonly aside?: RoomMovedAside;
    };
export type RoomEnd =
  | { readonly path: string; readonly kind: 'removed' }
  | { readonly path: string; readonly kind: 'kept'; readonly reason: string };

type Placed =
  | {
      readonly kind: 'placed';
      readonly path: string;
      readonly how: RoomHow;
      readonly kept: readonly RoomKept[];
      readonly aside?: RoomMovedAside;
    }
  | {
      readonly kind: 'failed';
      readonly detail: string;
      readonly kept: readonly RoomKept[];
      readonly aside?: RoomMovedAside;
    };

export function isCarriedHow(how: RoomHow): boolean {
  return how === 'reused' || how === 'moved';
}

export function slotRoomPathOf(mainClone: string, worktreesFolder: string, slot: string): string {
  return `${scratchRootOf(mainClone, worktreesFolder, `${SLOT_ROOM_PREFIX}${slot}`)}/${ROOM_FOLDER}`;
}

export function isSlotRoomPath(root: string, path: string): boolean {
  const prefix = `${root}/${SCRATCH_SUBFOLDER}/${SLOT_ROOM_PREFIX}`;
  if (!path.startsWith(prefix)) return false;
  const parts = path.slice(`${root}/${SCRATCH_SUBFOLDER}/`.length).split('/');
  return parts.length === SLOT_ROOM_DEPTH && parts[1] === ROOM_FOLDER;
}

function madeAt(
  git: GitPort,
  lock: SerialLock,
  input: { readonly ask: RoomAsk; readonly path: string; readonly kept: readonly RoomKept[] },
): Op<Placed, StateError> {
  const { ask, path, kept } = input;
  return op<{ errors: StateError }>('room-made-at')(async (ctx) => {
    const made = await ctx.use(
      makeRoom(git, lock, { path, runID: ask.runID, instance: ask.instance }),
    );
    if (made.kind === 'failed') return { kind: 'failed', detail: made.detail, kept };
    return {
      kind: 'placed',
      path: made.path,
      how: made.kind === 'made' ? 'made' : 'same-run',
      kept,
    };
  });
}

function afterAside(
  git: GitPort,
  lock: SerialLock,
  input: { readonly ask: RoomAsk; readonly aside: RoomMovedAside },
): Op<Placed, StateError> {
  const { ask, aside } = input;
  return op<{ errors: StateError }>('room-after-aside')(async (ctx) => {
    const made = await ctx.use(madeAt(git, lock, { ask, path: ask.path, kept: [] }));
    if (made.kind === 'placed') return { ...made, aside };
    const kept = [{ path: ask.path, reason: made.detail }];
    const fallback = await ctx.use(madeAt(git, lock, { ask, path: ask.fallback, kept }));
    return { ...fallback, aside };
  });
}

function asideOrFallback(
  git: GitPort,
  lock: SerialLock,
  input: { readonly ask: RoomAsk; readonly reason: string },
): Op<Placed, StateError> {
  const { ask } = input;
  return op<{ errors: StateError }>('room-aside-or-fallback')(async (ctx) => {
    const left =
      ask.aside === undefined
        ? undefined
        : await ctx.use(
            setLeftRoomAside(git, lock, { path: ask.path, ask: ask.aside, by: ask.runID }),
          );
    if (left?.kind === 'moved') {
      return ctx.use(afterAside(git, lock, { ask, aside: { from: left.from, to: left.to } }));
    }
    const reason = left === undefined ? input.reason : `${input.reason}; ${left.reason}`;
    const kept = [{ path: ask.path, reason }];
    return ctx.use(madeAt(git, lock, { ask, path: ask.fallback, kept }));
  });
}

function retired(git: GitPort, lock: SerialLock, ask: RoomAsk): Op<Placed, StateError> {
  return op<{ errors: StateError }>('room-retire-old')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(ask.path)));
    const removed = await ctx.use(
      removeRoom(git, lock, ask.path, {
        runID: mark.ok ? (mark.value ?? '') : '',
        instance: ask.instance,
      }),
    );
    if (removed.kind === 'removed') {
      return ctx.use(madeAt(git, lock, { ask, path: ask.path, kept: [] }));
    }
    return ctx.use(asideOrFallback(git, lock, { ask, reason: removed.reason }));
  });
}

interface Reuse {
  readonly name: string;
  readonly how: 'reused' | 'moved';
  readonly worked: () => Op<boolean, StateError>;
}

function placedOrRetired(
  git: GitPort,
  lock: SerialLock,
  ask: RoomAsk,
  reuse: Reuse,
): Op<Placed, StateError> {
  return op<{ errors: StateError }>(reuse.name)(async (ctx) => {
    const worked = await ctx.use(reuse.worked());
    return worked
      ? { kind: 'placed', path: ask.path, how: reuse.how, kept: [] }
      : ctx.use(retired(git, lock, ask));
  });
}

function remarked(git: GitPort, lock: SerialLock, ask: RoomAsk): Op<Placed, StateError> {
  return placedOrRetired(git, lock, ask, {
    name: 'room-remark',
    how: 'reused',
    worked: () =>
      map(
        attemptGit(lock.run(git.markWorktree(ask.path, ask.runID, ask.instance))),
        (marked) => marked.ok,
      ),
  });
}

function movedOrRetired(
  git: GitPort,
  lock: SerialLock,
  input: { readonly ask: RoomAsk; readonly main: string },
): Op<Placed, StateError> {
  const { ask, main } = input;
  return placedOrRetired(git, lock, ask, {
    name: 'room-moved-or-retired',
    how: 'moved',
    worked: () =>
      movedToMain(git, lock, { path: ask.path, main, runID: ask.runID, instance: ask.instance }),
  });
}

function placeRoom(
  git: GitPort,
  lock: SerialLock,
  input: { readonly ask: RoomAsk; readonly main: string },
): Op<Placed, StateError> {
  const { ask, main } = input;
  return op<{ errors: StateError }>('room-place')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    if (!trees.ok) return { kind: 'failed', detail: trees.detail, kept: [] };
    const entry = trees.value.find((tree) => tree.path === ask.path);
    if (entry === undefined) return ctx.use(madeAt(git, lock, { ask, path: ask.path, kept: [] }));
    const own = await ctx.use(ownerOfRoom(git, ask.path, ask));
    if (own.ok) return { kind: 'placed', path: ask.path, how: 'same-run', kept: [] };
    const carried = await ctx.use(carriedState(git, { entry, main, instance: ask.instance }));
    if (carried.kind === 'refused') return ctx.use(retired(git, lock, ask));
    return ctx.use(
      carried.kind === 'at-main' ? remarked(git, lock, ask) : movedOrRetired(git, lock, input),
    );
  });
}

function modulesHashOf(files: RunFiles, path: string): Op<string | undefined> {
  return op('room-modules-hash')(async (ctx) => {
    const text = await ctx.use(
      recover(files.readText(`${path}/${MODULES_FILE}`), {
        StateError: (): undefined => undefined,
      }),
    );
    return text === undefined ? undefined : createHash('sha256').update(text).digest('hex');
  });
}

function builtThere(files: RunFiles, path: string, built: readonly string[]): Op<boolean> {
  return op('room-built-there')(async (ctx) => {
    for (const entry of built) {
      const there = await ctx.use(
        recover(files.exists(`${path}/${entry}`), { StateError: (): boolean => false }),
      );
      if (!there) return false;
    }
    return true;
  });
}

function listedHead(git: GitPort, path: string): Op<string | undefined> {
  return op('room-listed-head')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    return trees.ok ? trees.value.find((tree) => tree.path === path)?.head : undefined;
  });
}

function isPrepared(git: GitPort, ask: RoomAsk, path: string): Op<boolean> {
  return op('room-is-prepared')(async (ctx) => {
    const marker = await ctx.use(attemptGit(git.readGitFile(path, ROOM_PREPARED_FILE)));
    if (!marker.ok || marker.value === undefined) return false;
    const [sha = '', hash = ''] = marker.value.split('\n');
    const head = await ctx.use(listedHead(git, path));
    if (head === undefined || sha.trim() !== head) return false;
    const current = await ctx.use(modulesHashOf(ask.files, path));
    if (current === undefined || current !== hash.trim()) return false;
    return ctx.use(builtThere(ask.files, path, ask.built));
  });
}

function markPrepared(git: GitPort, files: RunFiles, path: string): Op<boolean> {
  return op('room-mark-prepared')(async (ctx) => {
    const head = await ctx.use(listedHead(git, path));
    const hash = await ctx.use(modulesHashOf(files, path));
    if (head === undefined || hash === undefined) return false;
    const written = await ctx.use(
      attemptGit(git.writeGitFile(path, ROOM_PREPARED_FILE, `${head}\n${hash}\n`)),
    );
    return written.ok;
  });
}

export type RoomPrepared =
  | { readonly kind: 'ready'; readonly marked: boolean }
  | { readonly kind: 'prepare-failed'; readonly cause: string; readonly log: string }
  | { readonly kind: 'stopped' };

export function prepareRoom(
  git: GitPort,
  files: RunFiles,
  input: { readonly path: string; readonly prepare: RoomPrepare },
): Op<RoomPrepared> {
  const { path, prepare } = input;
  return op('room-prepare')(async (ctx) => {
    const done = await ctx.use(
      prepareWorktree(prepare.exec, files, { ...prepare.input, worktree: path, git }),
    );
    if (done.kind === 'stopped') return { kind: 'stopped' };
    if (done.kind === 'failed') return { kind: 'prepare-failed', cause: done.cause, log: done.log };
    return { kind: 'ready', marked: await ctx.use(markPrepared(git, files, path)) };
  });
}

function asideField(placed: Placed): { readonly aside?: RoomMovedAside } {
  return placed.aside === undefined ? {} : { aside: placed.aside };
}

function prepareInPlace(
  git: GitPort,
  ask: RoomAsk,
  input: { readonly prepare: RoomPrepare; readonly placed: Extract<Placed, { kind: 'placed' }> },
): Op<RoomAcquired> {
  const { placed, prepare } = input;
  const { path } = placed;
  return op('room-prepare-in-place')(async (ctx) => {
    const done = await ctx.use(prepareRoom(git, ask.files, { path, prepare }));
    if (done.kind === 'stopped') return { kind: 'stopped', path };
    const aside = asideField(placed);
    if (done.kind === 'prepare-failed') return { ...done, path, kept: placed.kept, ...aside };
    const { how, kept } = placed;
    return { kind: 'ready', path, how, prepared: done.marked, kept, ...aside };
  });
}

export function acquireRoom(
  git: GitPort,
  lock: SerialLock,
  ask: RoomAsk,
): Op<RoomAcquired, StateError> {
  return op<{ errors: StateError }>('acquire-room')(async (ctx) => {
    const main = await ctx.use(attemptGit(git.revParse(MAIN_REF)));
    if (!main.ok) return { kind: 'failed', detail: main.detail, kept: [] };
    if (main.value === undefined) {
      return { kind: 'failed', detail: `${MAIN_REF} cannot be resolved`, kept: [] };
    }
    const placed = await ctx.use(placeRoom(git, lock, { ask, main: main.value }));
    if (placed.kind === 'failed') return placed;
    const prepared = await ctx.use(isPrepared(git, ask, placed.path));
    if (prepared || ask.prepare === undefined) {
      const { path, how, kept } = placed;
      return { kind: 'ready', path, how, prepared, kept, ...asideField(placed) };
    }
    return ctx.use(prepareInPlace(git, ask, { prepare: ask.prepare, placed }));
  });
}

function retireOne(
  git: GitPort,
  lock: SerialLock,
  input: { readonly path: string; readonly instance: string },
): Op<RoomEnd | undefined, StateError> {
  const { path, instance } = input;
  return op<{ errors: StateError }>('retire-one-room')(async (ctx) => {
    const own = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!own.ok || own.value !== instance) return undefined;
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    const removed = await ctx.use(
      removeRoom(git, lock, path, { runID: mark.ok ? (mark.value ?? '') : '', instance }),
    );
    return removed.kind === 'removed'
      ? { path, kind: 'removed' }
      : { path, kind: 'kept', reason: removed.reason };
  });
}

export function retireRooms(
  git: GitPort,
  lock: SerialLock,
  input: { readonly root: string; readonly instance: string },
): Op<readonly RoomEnd[], StateError> {
  return op<{ errors: StateError }>('retire-rooms')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const ends: RoomEnd[] = [];
    for (const tree of trees.ok ? trees.value : []) {
      if (!isSlotRoomPath(input.root, tree.path)) continue;
      const end = await ctx.use(
        retireOne(git, lock, { path: tree.path, instance: input.instance }),
      );
      if (end !== undefined) ends.push(end);
    }
    return ends;
  });
}
