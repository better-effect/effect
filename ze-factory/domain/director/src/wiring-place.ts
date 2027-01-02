import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit, homeOf, jobsRootOf, privateRootOf } from '@better-effect/zf-model';
import type { RunRecord, SlotRecord, StateError } from '@better-effect/zf-model';
import { editableTreeOf } from '@better-effect/zf-sessions';
import { runFilesOf, slotOf } from '@better-effect/zf-state';
import { gitDirGuardOf, unsafePathWhyOf } from '@better-effect/zf-harness-contract';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import {
  acquireRoom,
  asideStampNameOf,
  asideStampOf,
  isCarriedHow,
  isSamePath,
  makeRoom,
  roomPathOf,
  scratchRootOf,
  slotRoomPathOf,
} from '@better-effect/zf-worktrees';
import type { LeftAsideAsk, RoomAcquired } from '@better-effect/zf-worktrees';
import type { WiringContext } from './loop-context.ts';
import { instanceOf, standingOf } from './wiring-leftovers.ts';

export interface PlaceFacts {
  readonly mainClone: string;
  readonly commonDir: string;
  readonly nxCache: string;
  readonly runDir: string;
  readonly scratchRoot: string;
  readonly jobsRoot: string;
  readonly privateRoot: string;
  readonly worktree: string | undefined;
  readonly gitDir: string | undefined;
  readonly guardDir?: string | undefined;
}

export type PlaceVerdict =
  | { readonly kind: 'ok'; readonly place: HarnessPlace }
  | { readonly kind: 'refused'; readonly why: string };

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

function underWorktrees(facts: PlaceFacts, dir: string | undefined): string | undefined {
  if (dir === undefined) return undefined;
  const parent = path.resolve(facts.commonDir, 'worktrees');
  return path.dirname(path.resolve(dir)) === parent
    ? undefined
    : `the git directory ${dir} is not directly under ${parent}`;
}

function gitDirRefusal(facts: PlaceFacts): string | undefined {
  return underWorktrees(facts, facts.gitDir) ?? underWorktrees(facts, facts.guardDir);
}

function sharedPrivately(facts: PlaceFacts, folders: readonly string[]): string | undefined {
  const roots = [
    { root: facts.privateRoot, name: 'private run folders' },
    { root: facts.jobsRoot, name: 'private job folder' },
  ];
  for (const { root, name } of roots) {
    const shared = folders.find((folder) => holds(folder, root) || holds(root, folder));
    if (shared !== undefined) {
      return `the writable folder ${shared} shares files with the ${name} ${root}`;
    }
  }
  return undefined;
}

function refusal(facts: PlaceFacts, root: string, folders: readonly string[]): string | undefined {
  const relative = [root, ...folders].find((folder) => !path.isAbsolute(folder));
  if (relative !== undefined) return `the path ${relative} is not absolute`;
  const clone = folders.find((folder) => isSamePath(folder, facts.mainClone));
  if (clone !== undefined) return `the writable set holds the main clone ${clone}`;
  const common = folders.find((folder) => isSamePath(folder, facts.commonDir));
  if (common !== undefined) return `the writable set holds the git directory ${common}`;
  const above = folders.find((folder) => holds(folder, facts.mainClone));
  if (above !== undefined)
    return `the writable folder ${above} contains the main clone ${facts.mainClone}`;
  const over = folders.find((folder) => holds(folder, facts.commonDir));
  if (over !== undefined) return `${over} contains the git directory ${facts.commonDir}`;
  const shared = sharedPrivately(facts, folders);
  if (shared !== undefined) return shared;
  return isSamePath(root, facts.mainClone)
    ? `the root is the main clone ${root}`
    : gitDirRefusal(facts);
}

function placeWith(input: {
  readonly root: string;
  readonly writable: readonly string[];
  readonly confine: boolean;
  readonly guard: string | undefined;
}): PlaceVerdict {
  const { root, writable, confine, guard } = input;
  const place: HarnessPlace =
    confine && guard !== undefined
      ? { root, writable, confine, readOnly: gitDirGuardOf(guard) }
      : { root, writable, confine };
  const unsafe = unsafePathWhyOf(place);
  return unsafe === undefined ? { kind: 'ok', place } : { kind: 'refused', why: unsafe };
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
  const guard = facts.guardDir ?? facts.gitDir;
  if (confine && guard === undefined) {
    return { kind: 'refused', why: `the git directory to guard for ${root} is not known` };
  }
  const writable = writableOf(facts, root);
  const why = refusal(facts, root, writable);
  return why === undefined
    ? placeWith({ root, writable, confine, guard })
    : { kind: 'refused', why };
}

export interface ReplyFacts {
  readonly mainClone: string;
  readonly commonDir: string;
  readonly runDir: string;
  readonly root: string;
  readonly editable: string | undefined;
}

export function replyPlaceOf(facts: ReplyFacts): HarnessPlace {
  const { runDir, editable } = facts;
  return {
    root: runDir,
    writable: editable === undefined ? [runDir] : [runDir, editable],
    readOnly:
      editable === undefined
        ? [facts.mainClone, facts.commonDir, facts.root]
        : [facts.mainClone, facts.commonDir, path.join(editable, '.git')],
    confine: true,
    textReply: true,
  };
}

export function gitDirOf(c: WiringContext, folder: string): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('place-git-dir')(async (ctx) => {
    const admin = await ctx.use(attemptGit(c.git.adminDir(folder)));
    return admin.ok ? admin.value : undefined;
  });
}

interface SlotRoomAsk {
  readonly slot: string;
  readonly runID: string;
  readonly reported: Set<string>;
}

function leftAsideOf(c: WiringContext): LeftAsideAsk {
  const { mainClone, config } = c.plan;
  const state = c.cell.get();
  const name = asideStampNameOf(asideStampOf(c.deps.clock.now()));
  return {
    scope: {
      owner: `${state.login}/${state.machine}/`,
      instance: instanceOf(c),
      standing: standingOf(c, runFilesOf(c.deps.files.runs)),
    },
    toOf: (runID) => `${scratchRootOf(mainClone, config.worktreesFolder, runID)}/${name}`,
  };
}

function logAside(c: WiringContext, input: SlotRoomAsk, got: RoomAcquired): void {
  if (got.kind === 'stopped' || got.aside === undefined) return;
  c.deps.log.event({
    slot: input.slot,
    runId: input.runID,
    event: 'room-set-aside',
    detail: { path: got.aside.from, to: got.aside.to, at: 'acquire' },
  });
}

function slotRoomOf(c: WiringContext, input: SlotRoomAsk): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('place-slot-room')(async (ctx) => {
    const { mainClone, config } = c.plan;
    const got = await ctx.use(
      acquireRoom(c.git, c.lock, {
        runID: input.runID,
        instance: instanceOf(c),
        path: slotRoomPathOf(mainClone, config.worktreesFolder, input.slot),
        fallback: roomPathOf(mainClone, config.worktreesFolder, input.runID),
        built: c.plan.config.builtFiles,
        files: runFilesOf(c.deps.files.runs),
        prepare: undefined,
        aside: leftAsideOf(c),
      }),
    );
    logAside(c, input, got);
    if (got.kind === 'stopped') return undefined;
    for (const kept of got.kept) {
      const key = `${kept.path}\n${kept.reason}`;
      if (input.reported.has(key)) continue;
      input.reported.add(key);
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
          reused: isCarriedHow(got.how),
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
  input: SlotRoomAsk & { readonly role: string },
): Op<string | undefined, StateError> {
  return input.role === 'worker' ? slotRoomOf(c, input) : runRoomOf(c, input.runID);
}

export function factsOf(
  c: WiringContext,
  run: RunRecord,
  dirs: {
    readonly worktree: string | undefined;
    readonly gitDir: string | undefined;
    readonly guardDir: string | undefined;
  },
): PlaceFacts {
  const { mainClone, config } = c.plan;
  return {
    mainClone,
    commonDir: c.commonDir,
    nxCache: path.join(mainClone, config.nxCacheFolder),
    runDir: run.runDir,
    scratchRoot: scratchRootOf(mainClone, config.worktreesFolder, run.runId),
    jobsRoot: jobsRootOf(homeOf(c.deps.env, c.deps.host.userHome)),
    privateRoot: privateRootOf(homeOf(c.deps.env, c.deps.host.userHome)),
    ...dirs,
  };
}

interface ReplyAsk {
  readonly slot: string;
  readonly record: SlotRecord;
  readonly run: RunRecord;
  readonly place: HarnessPlace;
  readonly planned?: true;
}

export function replyOrVerdict(c: WiringContext, input: ReplyAsk): HarnessPlace | undefined {
  const { slot, record, run, place } = input;
  if (record.role !== 'worker') return place;
  if (run.orderDigest === undefined && input.planned !== true) return place;
  const reply = replyPlaceOf({
    mainClone: c.plan.mainClone,
    commonDir: c.commonDir,
    runDir: run.runDir,
    root: place.root,
    editable: editableTreeOf(run),
  });
  if (unsafePathWhyOf(reply) === undefined) return reply;
  c.deps.log.event({ slot, event: 'place-refused', detail: { reason: 'Unsafe reply folder' } });
  return undefined;
}

function needsNoRoom(c: WiringContext, record: SlotRecord, run: RunRecord): boolean {
  const { orderSpeed, sandboxWorkOrders } = c.plan.config;
  if (sandboxWorkOrders || record.role !== 'worker' || run.orderDigest === undefined) return false;
  return orderSpeed?.lazyRoomHarnesses?.includes(record.harness) === true;
}

interface RootRoom {
  readonly room: string | undefined;
  readonly guardDir: string | undefined;
}

const NO_ROOM: RootRoom = Object.freeze({ room: undefined, guardDir: undefined });

function rootRoomOf(
  c: WiringContext,
  input: { readonly record: SlotRecord; readonly run: RunRecord; readonly reported: Set<string> },
): Op<RootRoom, StateError> {
  const { record, run, reported } = input;
  const { slot, role } = record;
  return op<{ errors: StateError }>('place-root-room')(async (ctx) => {
    if (needsNoRoom(c, record, run)) {
      const { mainClone, config } = c.plan;
      const room = slotRoomPathOf(mainClone, config.worktreesFolder, slot);
      return { room, guardDir: undefined };
    }
    const room = await ctx.use(roomOf(c, { slot, runID: run.runId, role, reported }));
    const guardDir = room === undefined ? undefined : await ctx.use(gitDirOf(c, room));
    return { room, guardDir };
  });
}

export function runRecordOf(
  c: WiringContext,
  slot: string,
): { readonly record: SlotRecord; readonly run: RunRecord } | undefined {
  const record = slotOf(c.cell.get(), slot);
  const run = record?.run;
  if (record === undefined || run === null || run === undefined) return undefined;
  return { record, run };
}

export function placeFor(
  c: WiringContext,
): (slot: string) => Op<HarnessPlace | undefined, StateError> {
  const reported = new Set<string>();
  return (slot) =>
    op<{ errors: StateError }>('wiring-place')(async (ctx) => {
      const found = runRecordOf(c, slot);
      if (found === undefined) {
        c.deps.log.event({ slot, event: 'place-refused', detail: { reason: 'there is no run' } });
        return undefined;
      }
      const { record, run } = found;
      c.memory.heldRuns.add(run.runId);
      const worktree = run.worktree?.path;
      const gitDir = worktree === undefined ? undefined : await ctx.use(gitDirOf(c, worktree));
      const { room, guardDir } =
        worktree === undefined ? await ctx.use(rootRoomOf(c, { record, run, reported })) : NO_ROOM;
      const verdict = placeOfFacts(
        factsOf(c, run, { worktree, gitDir, guardDir }),
        room,
        record.role === 'worker' && c.plan.config.sandboxWorkOrders,
      );
      if (verdict.kind === 'ok') {
        return replyOrVerdict(c, { slot, record, run, place: verdict.place });
      }
      c.deps.log.event({ slot, event: 'place-refused', detail: { reason: verdict.why } });
      return undefined;
    });
}
