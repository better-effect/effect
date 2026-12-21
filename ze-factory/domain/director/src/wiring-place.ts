import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import {
  acquireRoom,
  makeRoom,
  roomPathOf,
  scratchRootOf,
  slotRoomPathOf,
} from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import { instanceOf } from './wiring-leftovers.ts';

export const GITDIR_LINE: Readonly<RegExp> = Object.freeze(/^gitdir:\s*(?<dir>\S.*?)\s*$/mu);

export interface PlaceFacts {
  readonly mainClone: string;
  readonly commonDir: string;
  readonly nxCache: string;
  readonly runDir: string;
  readonly scratchRoot: string;
  readonly worktree: string | undefined;
  readonly gitDir: string | undefined;
}

export type PlaceVerdict =
  | { readonly kind: 'ok'; readonly place: HarnessPlace }
  | { readonly kind: 'refused'; readonly why: string };

function same(left: string, right: string): boolean {
  return path.resolve(left) === path.resolve(right);
}

function writableOf(facts: PlaceFacts, root: string): readonly string[] {
  const { commonDir } = facts;
  const own =
    facts.worktree === undefined || facts.gitDir === undefined
      ? []
      : [
          facts.worktree,
          path.join(commonDir, 'objects'),
          path.join(commonDir, 'refs'),
          path.join(commonDir, 'logs'),
          facts.gitDir,
        ];
  return [...new Set([root, facts.runDir, ...own, facts.nxCache, facts.scratchRoot])];
}

function holds(folder: string, target: string): boolean {
  const relative = path.relative(path.resolve(folder), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function gitDirRefusal(facts: PlaceFacts): string | undefined {
  if (facts.gitDir === undefined) return undefined;
  const parent = path.resolve(facts.commonDir, 'worktrees');
  return path.dirname(path.resolve(facts.gitDir)) === parent
    ? undefined
    : `the git directory ${facts.gitDir} is not directly under ${parent}`;
}

function refusal(facts: PlaceFacts, root: string, folders: readonly string[]): string | undefined {
  const relative = [root, ...folders].find((folder) => !path.isAbsolute(folder));
  if (relative !== undefined) return `the path ${relative} is not absolute`;
  const clone = folders.find((folder) => same(folder, facts.mainClone));
  if (clone !== undefined) return `the writable set holds the main clone ${clone}`;
  const common = folders.find((folder) => same(folder, facts.commonDir));
  if (common !== undefined) return `the writable set holds the git directory ${common}`;
  const above = folders.find((folder) => holds(folder, facts.mainClone));
  if (above !== undefined)
    return `the writable folder ${above} contains the main clone ${facts.mainClone}`;
  const over = folders.find((folder) => holds(folder, facts.commonDir));
  if (over !== undefined) return `${over} contains the git directory ${facts.commonDir}`;
  return same(root, facts.mainClone) ? `the root is the main clone ${root}` : gitDirRefusal(facts);
}

export function placeOfFacts(
  facts: PlaceFacts,
  room: string | undefined,
  confine = true,
): PlaceVerdict {
  const root = facts.worktree ?? room;
  if (root === undefined) return { kind: 'refused', why: 'there is no folder for the order' };
  if (facts.worktree !== undefined && facts.gitDir === undefined) {
    return { kind: 'refused', why: `the git directory of ${facts.worktree} cannot be read` };
  }
  const writable = writableOf(facts, root);
  const why = refusal(facts, root, writable);
  return why === undefined
    ? { kind: 'ok', place: { root, writable, confine } }
    : { kind: 'refused', why };
}

function gitDirOf(c: WiringContext, worktree: string): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('place-git-dir')(async (ctx) => {
    const text = await ctx.use(c.deps.files.readText(`${worktree}/.git`));
    const dir = text === undefined ? undefined : GITDIR_LINE.exec(text)?.groups?.['dir'];
    return dir === undefined ? undefined : path.resolve(worktree, dir);
  });
}

function slotRoomOf(
  c: WiringContext,
  input: { readonly slot: string; readonly runID: string },
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('place-slot-room')(async (ctx) => {
    const { mainClone, config } = c.plan;
    const got = await ctx.use(
      acquireRoom(c.git, c.lock, {
        runID: input.runID,
        instance: instanceOf(c),
        path: slotRoomPathOf(mainClone, config.worktreesFolder, input.slot),
        fallback: roomPathOf(mainClone, config.worktreesFolder, input.runID),
        files: runFilesOf(c.deps.files.runs),
        prepare: undefined,
      }),
    );
    if (got.kind === 'stopped') return undefined;
    for (const kept of got.kept) {
      c.deps.log.event({
        slot: input.slot,
        event: 'room-kept',
        detail: { path: kept.path, reason: kept.reason },
      });
    }
    if (got.kind === 'failed') {
      c.deps.log.event({ event: 'place-refused', detail: { reason: `room: ${got.detail}` } });
      return undefined;
    }
    if (got.kind === 'prepare-failed') return undefined;
    if (got.how !== 'same-run') {
      c.deps.log.event({
        event: 'room-ready',
        detail: {
          path: got.path,
          how: got.how,
          reused: got.how === 'reused',
          prepared: got.prepared,
        },
      });
    }
    return got.path;
  });
}

function runRoomOf(c: WiringContext, runID: string): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('place-room')(async (ctx) => {
    const target = roomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, runID);
    const made = await ctx.use(
      makeRoom(c.git, c.lock, { path: target, runID, instance: instanceOf(c) }),
    );
    if (made.kind === 'failed') {
      c.deps.log.event({ event: 'place-refused', detail: { reason: `room: ${made.detail}` } });
      return undefined;
    }
    c.deps.log.event({
      event: 'room-ready',
      detail: { path: made.path, how: made.kind, reused: false },
    });
    return made.path;
  });
}

function roomOf(
  c: WiringContext,
  input: { readonly slot: string; readonly runID: string; readonly role: string },
): Op<string | undefined, StateError> {
  return input.role === 'worker' ? slotRoomOf(c, input) : runRoomOf(c, input.runID);
}

export function placeFor(
  c: WiringContext,
): (slot: string) => Op<HarnessPlace | undefined, StateError> {
  return (slot) =>
    op<{ errors: StateError }>('wiring-place')(async (ctx) => {
      const record = c.cell.get().slots.find((each) => each.slot === slot);
      const run = record?.run;
      if (record === undefined || run === null || run === undefined) {
        c.deps.log.event({ slot, event: 'place-refused', detail: { reason: 'there is no run' } });
        return undefined;
      }
      const worktree = run.worktree?.path;
      const gitDir = worktree === undefined ? undefined : await ctx.use(gitDirOf(c, worktree));
      const room =
        worktree === undefined
          ? await ctx.use(roomOf(c, { slot, runID: run.runId, role: record.role }))
          : undefined;
      const verdict = placeOfFacts(
        {
          mainClone: c.plan.mainClone,
          commonDir: c.commonDir,
          nxCache: path.join(c.plan.mainClone, c.plan.config.nxCacheFolder),
          runDir: run.runDir,
          scratchRoot: scratchRootOf(c.plan.mainClone, c.plan.config.worktreesFolder, run.runId),
          worktree,
          gitDir,
        },
        room,
        record.role === 'worker' && c.plan.config.sandboxWorkOrders,
      );
      if (verdict.kind === 'ok') return verdict.place;
      c.deps.log.event({ slot, event: 'place-refused', detail: { reason: verdict.why } });
      return undefined;
    });
}
