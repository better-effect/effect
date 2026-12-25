import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError, WorkState } from '@better-effect/zf-model';
import {
  acquireRoom,
  isCarriedHow,
  prepareRoom,
  roomPathOf,
  slotRoomPathOf,
} from '@better-effect/zf-worktrees';
import type { RoomAcquired, RoomHow, RoomPrepare } from '@better-effect/zf-worktrees';
import { MEASURE_BASE } from './measure-kit.ts';
import { ALL_STEPS, scratchStepsOf } from './prepare-steps.ts';
import type { Scratched } from './request-kinds.ts';
import { headOfScratch, listScratch, scratchFailure } from './scratch-request.ts';
import type { ListedScratch, ScratchContext, ScratchTarget } from './scratch-request.ts';

function howOf(how: RoomHow): 'made' | 'moved' | 'reused' {
  if (how === 'made' || how === 'moved') return how;
  return 'reused';
}

function logRoom(
  context: ScratchContext,
  target: ScratchTarget & { readonly slot: string },
  got: Exclude<RoomAcquired, { kind: 'stopped' }>,
): void {
  for (const kept of got.kept) {
    context.log?.event({
      slot: target.slot,
      runId: target.runId,
      event: 'room-kept',
      detail: { path: kept.path, reason: kept.reason },
    });
  }
  if (got.kind !== 'ready') return;
  context.log?.event({
    slot: target.slot,
    runId: target.runId,
    event: 'room-ready',
    detail: {
      path: got.path,
      how: howOf(got.how),
      reused: isCarriedHow(got.how),
      prepared: got.prepared,
    },
  });
}

export function wantsPrepare(context: ScratchContext, state: WorkState): boolean {
  return context.roomPrepareStages?.includes(state) !== false;
}

function prepareOf(context: ScratchContext, target: ScratchTarget): RoomPrepare | undefined {
  return wantsPrepare(context, target.state) ? forcedPrepareOf(context, target) : undefined;
}

function forcedPrepareOf(
  context: ScratchContext,
  target: ScratchTarget,
  steps?: readonly string[],
): RoomPrepare {
  return {
    exec: context.exec,
    input: {
      mainClone: context.mainClone,
      nxCacheFolder: context.nxCacheFolder,
      runDir: target.runDir,
      signal: context.signal,
      times: context.prepare,
      steps: steps ?? scratchStepsOf(context.orderSpeed, target.state),
    },
  };
}

function scratchOfRoom(
  got: Extract<RoomAcquired, { kind: 'ready' }>,
  head: { readonly sha?: string },
): ListedScratch {
  return { path: got.path, base: MEASURE_BASE, conflicts: [], prepared: got.prepared, ...head };
}

export function roomScratchOf(
  context: ScratchContext,
  target: ScratchTarget & { readonly slot: string },
): Op<Scratched, StateError> {
  return op<{ errors: StateError }>('room-scratch')(async (ctx) => {
    const got = await ctx.use(
      acquireRoom(context.git, context.lock, {
        runID: target.runId,
        instance: context.instance,
        path: slotRoomPathOf(context.mainClone, context.worktreesFolder, target.slot),
        fallback: roomPathOf(context.mainClone, context.worktreesFolder, target.runId),
        built: context.builtFiles,
        files: context.files,
        prepare: prepareOf(context, target),
      }),
    );
    if (got.kind === 'stopped') return { info: undefined, failed: [], stopped: true };
    logRoom(context, target, got);
    if (got.kind === 'failed') return scratchFailure(got.detail);
    if (got.kind === 'prepare-failed') return scratchFailure(`${got.cause}; see ${got.log}`);
    const info = scratchOfRoom(got, await ctx.use(headOfScratch(context, got.path)));
    await ctx.use(listScratch(context, target.runDir, info));
    return { info, failed: [], stopped: false };
  });
}

export const UNINSTALLED_FAULT =
  'an environment fault of the agent-director, not a failing test: the agent-director could not install and build the scratch worktree before the run';

function doneSteps(listed: ListedScratch): readonly string[] {
  return listed.steps ?? (listed.prepared ? ALL_STEPS : []);
}

export function installedScratchOf(
  context: ScratchContext,
  target: ScratchTarget,
  listed: ListedScratch,
  wanted?: readonly string[],
): Op<Scratched, StateError> {
  return op<{ errors: StateError }>('scratch-installed')(async (ctx) => {
    const done = doneSteps(listed);
    const missing = wanted?.filter((key) => !done.includes(key));
    const complete = listed.prepared && (missing ?? []).length === 0;
    if (complete || listed.conflicts.length > 0) {
      return { info: listed, failed: [], stopped: false };
    }
    const steps = wanted === undefined ? {} : { steps: [...new Set([...done, ...wanted])] };
    const prepare = forcedPrepareOf(context, target, missing);
    const mark = steps.steps === undefined || ALL_STEPS.every((key) => steps.steps.includes(key));
    const ran = await ctx.use(
      prepareRoom(context.git, context.files, { path: listed.path, prepare, mark }),
    );
    if (ran.kind === 'stopped') return { info: undefined, failed: [], stopped: true };
    if (ran.kind === 'prepare-failed') {
      return scratchFailure(`${UNINSTALLED_FAULT}: ${ran.cause}; see ${ran.log}`);
    }
    const info: ListedScratch = { ...listed, prepared: true, ...steps };
    await ctx.use(listScratch(context, target.runDir, info));
    return { info, failed: [], stopped: false };
  });
}
