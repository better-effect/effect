import type { RunFiles } from '@better-effect/zf-state';
import type { Exec, GitPort } from '@better-effect/zf-ports';
import { attemptGit } from '@better-effect/zf-model';
import type { SerialLock, StateError } from '@better-effect/zf-model';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { aheadProblem } from './ahead-take.ts';
import { issueOfName } from './leftover.ts';
import { prepareWorktree } from './prepare.ts';
import type { PrepareTimes, StopSignal } from './prepare.ts';
import { makeRoom } from './room.ts';
import { cloneRoom, entryAt } from './room-clone.ts';
import type { PoolSeed } from './room-clone.ts';
import { modulesHashOf } from './room-reuse.ts';
import {
  GRAPH_FILE,
  POOL_FILE,
  POOL_FOLDER,
  isPoolMark,
  parsePoolNote,
  poolInputsOf,
  poolNoteText,
  readySteps,
} from './room-pool-text.ts';
import type { PoolNote } from './room-pool-text.ts';
import { issueOfScratch } from './scratch-prune.ts';
import { SCRATCH_SUBFOLDER } from './worktree-plan.ts';

export interface PoolDeps {
  readonly git: GitPort;
  readonly lock: SerialLock;
  readonly files: RunFiles;
  readonly exec: Exec;
}
export interface PoolRoomInput {
  readonly path: string;
  readonly mark: string;
  readonly instance: string;
  readonly mainClone: string;
  readonly nxCacheFolder: string;
  readonly runDir: string;
  readonly signal: StopSignal;
  readonly times: PrepareTimes | undefined;
  readonly at: string;
  readonly seed?: PoolSeed | undefined;
}
export interface PoolRefresh {
  readonly note: PoolNote | undefined;
  readonly main: string;
}
export type PoolRoomMade =
  | {
      readonly kind: 'ready';
      readonly note: PoolNote;
      readonly ran: number;
      readonly cloned?: true;
    }
  | { readonly kind: 'failed'; readonly why: string }
  | { readonly kind: 'stopped' };
export interface PoolFound {
  readonly path: string;
  readonly mark: string;
  readonly inPool: boolean;
  readonly note: PoolNote | undefined;
}
export interface PoolScan {
  readonly root: string;
  readonly owner: string;
  readonly instance: string;
}

export function poolRootOf(worktreesRoot: string): string {
  return `${worktreesRoot}/${SCRATCH_SUBFOLDER}/${POOL_FOLDER}`;
}

export function poolRoomPathOf(worktreesRoot: string, mark: string): string {
  return `${poolRootOf(worktreesRoot)}/room-${mark.slice(mark.lastIndexOf('@') + 1)}`;
}

export function roomStepsReady(git: GitPort, note: PoolNote, head: string): Op<readonly string[]> {
  return op('pool-steps-ready')(async (ctx) => {
    if (head === note.sha) return readySteps(note, []);
    const changed = await ctx.use(attemptGit(git.changedFiles(note.sha, head, [])));
    return changed.ok ? readySteps(note, changed.value) : [];
  });
}

function noteOf(
  deps: PoolDeps,
  input: PoolRoomInput,
): Op<{ readonly note: PoolNote } | { readonly why: string }> {
  const { path, at } = input;
  return op('pool-note-of')(async (ctx) => {
    const entry = await ctx.use(entryAt(deps.git, path));
    if (entry === undefined) return { why: 'the room is not listed' };
    const modules = await ctx.use(modulesHashOf(deps.files, path));
    if (modules === undefined) return { why: 'the installed modules cannot be read' };
    const graph = await ctx.use(
      recover(deps.files.readText(`${path}/${GRAPH_FILE}`), {
        StateError: (): undefined => undefined,
      }),
    );
    const note: PoolNote = { sha: entry.head, at, modules, ...poolInputsOf(graph) };
    const written = await ctx.use(
      attemptGit(deps.git.writeGitFile(path, POOL_FILE, poolNoteText(note))),
    );
    return written.ok ? { note } : { why: written.detail };
  });
}

function clonedSteps(
  deps: PoolDeps,
  input: PoolRoomInput,
  head: string | undefined,
): Op<readonly string[] | undefined> {
  const { seed } = input;
  return op('pool-cloned-steps')(async (ctx) => {
    if (seed === undefined || head === undefined) return undefined;
    const cloned = await ctx.use(cloneRoom(deps, seed, input));
    return cloned ? ctx.use(roomStepsReady(deps.git, seed.note, head)) : undefined;
  });
}

function preparedRoom(
  deps: PoolDeps,
  input: PoolRoomInput,
  from: { readonly skip?: readonly string[]; readonly head?: string | undefined },
): Op<PoolRoomMade> {
  const { path } = input;
  return op('pool-prepare-room')(async (ctx) => {
    const cleared = await ctx.use(attemptGit(deps.git.writeGitFile(path, POOL_FILE, '')));
    if (!cleared.ok) return { kind: 'failed', why: cleared.detail };
    const cloned = await ctx.use(clonedSteps(deps, input, from.head));
    const skip = cloned ?? from.skip ?? [];
    let ran = 0;
    const done = await ctx.use(
      prepareWorktree(
        (asked) => {
          ran += 1;
          return deps.exec(asked);
        },
        deps.files,
        {
          git: deps.git,
          worktree: path,
          mainClone: input.mainClone,
          nxCacheFolder: input.nxCacheFolder,
          runDir: input.runDir,
          signal: input.signal,
          times: input.times,
          skip,
        },
      ),
    );
    if (done.kind === 'stopped') return { kind: 'stopped' };
    if (done.kind === 'failed') return { kind: 'failed', why: done.cause };
    const written = await ctx.use(noteOf(deps, input));
    return 'why' in written
      ? { kind: 'failed', why: written.why }
      : {
          kind: 'ready',
          note: written.note,
          ran,
          ...(cloned === undefined ? {} : { cloned: true }),
        };
  });
}

export function makePoolRoom(deps: PoolDeps, input: PoolRoomInput): Op<PoolRoomMade, StateError> {
  return op<{ errors: StateError }>('make-pool-room')(async (ctx) => {
    const { path, mark, instance } = input;
    const made = await ctx.use(makeRoom(deps.git, deps.lock, { path, runID: mark, instance }));
    if (made.kind === 'failed') return { kind: 'failed', why: made.detail };
    const entry = await ctx.use(entryAt(deps.git, path));
    return ctx.use(preparedRoom(deps, input, { head: entry?.head }));
  });
}

export function refreshPoolRoom(
  deps: PoolDeps,
  input: PoolRoomInput,
  from: PoolRefresh,
): Op<PoolRoomMade, StateError> {
  const { git, lock } = deps;
  const { path, mark, instance } = input;
  return op<{ errors: StateError }>('refresh-pool-room')(async (ctx) => {
    const problem = await ctx.use(aheadProblem(git, { path, mark, instance }));
    if (problem !== undefined) return { kind: 'failed', why: problem };
    const moved = await ctx.use(attemptGit(lock.run(git.checkoutDetached(path, from.main))));
    if (!moved.ok) return { kind: 'failed', why: moved.detail };
    if (from.note === undefined) return ctx.use(preparedRoom(deps, input, { head: from.main }));
    const skip = await ctx.use(roomStepsReady(git, from.note, from.main));
    return ctx.use(preparedRoom(deps, input, { skip }));
  });
}

function nameOfPath(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function mayBePooled(root: string, path: string): boolean {
  if (path.startsWith(`${poolRootOf(root)}/`)) return true;
  const name = nameOfPath(path);
  return (
    path.startsWith(`${root}/`) &&
    (issueOfName(name) !== undefined || issueOfScratch(name) !== undefined)
  );
}

function foundOf(git: GitPort, scan: PoolScan, path: string): Op<PoolFound | undefined> {
  return op('scan-pool-one')(async (ctx) => {
    const mark = await ctx.use(attemptGit(git.readWorktreeMark(path)));
    if (!mark.ok || mark.value === undefined) return undefined;
    if (!isPoolMark(mark.value) || !mark.value.startsWith(scan.owner)) return undefined;
    const instance = await ctx.use(attemptGit(git.readWorktreeInstance(path)));
    if (!instance.ok || instance.value !== scan.instance) return undefined;
    const text = await ctx.use(attemptGit(git.readGitFile(path, POOL_FILE)));
    return {
      path,
      mark: mark.value,
      inPool: path.startsWith(`${poolRootOf(scan.root)}/`),
      note: parsePoolNote(text.ok ? text.value : undefined),
    };
  });
}

export function scanPool(git: GitPort, scan: PoolScan): Op<readonly PoolFound[]> {
  return op('scan-pool')(async (ctx) => {
    const trees = await ctx.use(attemptGit(git.worktrees()));
    const found: PoolFound[] = [];
    for (const { path } of trees.ok ? trees.value : []) {
      if (!mayBePooled(scan.root, path)) continue;
      const one = await ctx.use(foundOf(git, scan, path));
      if (one !== undefined) found.push(one);
    }
    return found;
  });
}
